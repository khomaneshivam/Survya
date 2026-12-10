import EventEmitter from "node:events";
import fs from "node:fs";
import path from "node:path";
import { db, getSetting, PROJECT_ROOT, jobQueueService } from "../../../shared/index.js";
import { billingService } from "../../auth-tenants/index.js";
import { flowService } from "../../workflows/index.js";
import metaWhatsAppService from "./metaWhatsAppService.js";

/**
 * Checks if current time is within Indian Standard Time (IST) Quiet Hours: 21:00 - 09:00 IST.
 */
function isIstQuietHours() {
  const quietEnabled = getSetting("BROADCAST_QUIET_HOURS_ENABLED");
  if (quietEnabled === "false" || quietEnabled === false) return false;

  const now = new Date();
  const istFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    hour12: false
  });
  const hour = parseInt(istFormatter.format(now), 10);
  return hour >= 21 || hour < 9;
}

/**
 * Computes next 09:00 AM IST in UTC format (YYYY-MM-DD HH:mm:ss).
 * 09:00 AM IST = 03:30 AM UTC.
 */
function getNextIstMorning9AmUtc(refDate = null) {
  const now = refDate || new Date();
  const istFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false
  });
  const parts = istFormatter.formatToParts(now);
  const partMap = {};
  parts.forEach(p => { partMap[p.type] = p.value; });
  const year = parseInt(partMap.year, 10);
  const month = parseInt(partMap.month, 10);
  const day = parseInt(partMap.day, 10);
  const hour = parseInt(partMap.hour, 10);

  if (hour >= 21) {
    const d = new Date(Date.UTC(year, month - 1, day + 1, 3, 30, 0));
    return d.toISOString().replace("T", " ").substring(0, 19);
  } else {
    const d = new Date(Date.UTC(year, month - 1, day, 3, 30, 0));
    return d.toISOString().replace("T", " ").substring(0, 19);
  }
}

class BroadcastEngine extends EventEmitter {
  constructor() {
    super();
    // Maps campaignId to state: { paused: boolean, cancelled: boolean, running: boolean }
    this.activeJobs = new Map();
  }

  /**
   * Helper to sleep between message dispatches
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Renders direct text with {Variable} or {{Variable}} placeholders
   */
  interpolateText(templateText, rowData) {
    if (!templateText) return "";
    return templateText.replace(/\{\{?([^{}]+)\}?\}/g, (match, key) => {
      const trimmedKey = key.trim();
      return rowData[trimmedKey] !== undefined ? String(rowData[trimmedKey]) : match;
    });
  }

  /**
   * Builds template components array from mapping configuration
   */
  buildTemplateComponents(mappingConfig = {}, rowData = {}, templateName = "", recipient = null, campaignId = null) {
    const cleanTplName = String(templateName || "").trim().toLowerCase();
    const components = [];

    // 1. Fetch template details from SQLite to inspect components (header, body, buttons)
    let tplRow = null;
    try {
      tplRow = db.prepare("SELECT * FROM templates WHERE name = ? OR meta_id = ? OR id = ? LIMIT 1").get(templateName, templateName, templateName);
    } catch (e) {}

    let tplComponents = [];
    if (tplRow && tplRow.components) {
      try {
        tplComponents = JSON.parse(tplRow.components);
      } catch (e) {}
    }

    // 2. Process HEADER component if required by template or provided by user
    const headerComp = tplComponents.find(c => String(c.type || "").toUpperCase() === "HEADER");
    let headerMediaUrl = (mappingConfig?.headerMediaUrl || "").trim();
    let headerMediaId = (mappingConfig?.headerMediaId || "").trim();
    let headerFormat = "IMAGE";

    if (headerComp) {
      headerFormat = (headerComp.format || "IMAGE").toUpperCase();
      if (!headerMediaUrl && !headerMediaId) {
        headerMediaUrl = headerComp.example?.header_handle?.[0] || "";
      }
    }

    // If headerMediaUrl is actually a numeric Meta Media ID, treat as ID
    if (!headerMediaId && /^\d{10,}$/.test(headerMediaUrl)) {
      headerMediaId = headerMediaUrl;
      headerMediaUrl = "";
    }

    // Auto-detect and resolve Google Drive share links
    if (headerMediaUrl && headerMediaUrl.includes("drive.google.com/file/d/")) {
      const match = headerMediaUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
      if (match && match[1]) {
        headerMediaUrl = `https://drive.google.com/uc?export=download&id=${match[1]}`;
      }
    }

    if ((headerMediaId || headerMediaUrl) && (headerComp || mappingConfig?.headerMediaUrl || mappingConfig?.headerMediaId)) {
      const mediaType = headerFormat.toLowerCase(); // "image", "document", "video"
      if (["image", "document", "video"].includes(mediaType)) {
        const paramItem = { type: mediaType };
        if (headerMediaId) {
          paramItem[mediaType] = { id: headerMediaId };
        } else {
          paramItem[mediaType] = { link: headerMediaUrl };
        }
        components.push({
          type: "header",
          parameters: [paramItem]
        });
      }
    }

    // 3. Process BODY parameters
    const bodyParams = mappingConfig?.bodyParams;

    // Specific smart handling for kt_invitation_ (1059862786867912)
    if (cleanTplName === "kt_invitation_" || cleanTplName === "1059862786867912" || cleanTplName.includes("invitation")) {
      const getParamCol = (idx) => {
        if (Array.isArray(bodyParams) && bodyParams[idx]) {
          const p = bodyParams[idx];
          return typeof p === "object" ? p.col : p;
        }
        return null;
      };

      const col1 = getParamCol(0);
      const col2 = getParamCol(1);
      const col3 = getParamCol(2);

      let p1 = col1 ? rowData[col1] : (rowData.Name || rowData.name || rowData["Full Name"]);
      let p2 = col2 ? rowData[col2] : (rowData.Restaurant || rowData.restaurant || rowData["Business Name"]);
      let p3 = col3 ? rowData[col3] : (rowData.Link || rowData.link || rowData.URL || rowData.Website);

      if (!p1 || !String(p1).trim()) p1 = "Valued Partner";
      if (!p2 || !String(p2).trim()) p2 = "your restaurant";
      if (!p3 || !String(p3).trim()) p3 = "https://konkantrip.com";

      // If kt_restaurant_invitation (NAMED format: name, restaurant, link)
      if (cleanTplName === "kt_restaurant_invitation" || cleanTplName === "1757343188867100") {
        components.push({
          type: "body",
          parameters: [
            { type: "text", parameter_name: "name", text: String(p1).trim() },
            { type: "text", parameter_name: "restaurant", text: String(p2).trim() },
            { type: "text", parameter_name: "link", text: String(p3).trim() }
          ]
        });
      } else {
        // Default positional for kt_invitation_
        components.push({
          type: "body",
          parameters: [
            { type: "text", text: String(p1).trim() },
            { type: "text", text: String(p2).trim() },
            { type: "text", text: String(p3).trim() }
          ]
        });
      }
    } else if (Array.isArray(bodyParams) && bodyParams.length > 0) {
      // Generic dynamic parameter builder for ANY template
      const isNamed = mappingConfig.parameterFormat === "NAMED";
      const paramKeys = mappingConfig.paramKeys || [];

      const parameters = bodyParams.map((param, index) => {
        let col = typeof param === "object" ? param.col : param;
        let key = typeof param === "object" ? param.key : (paramKeys[index] || String(index + 1));
        let val = "";

        if (col && rowData[col] !== undefined) {
          val = String(rowData[col]).trim();
        } else if (col) {
          const foundKey = Object.keys(rowData).find(k => k.trim().toLowerCase() === String(col).trim().toLowerCase());
          if (foundKey && rowData[foundKey] !== undefined) {
            val = String(rowData[foundKey]).trim();
          }
        }

        // Smart fallback if variable column was unmapped or empty
        if (!val) {
          const cleanKey = String(key).toLowerCase();
          if (cleanKey === "1" || /name|guest|customer/i.test(cleanKey)) {
            val = rowData.Name || rowData.name || rowData["Full Name"] || rowData.guest || "";
          } else if (cleanKey === "2" || /restaurant|property|resort/i.test(cleanKey)) {
            val = rowData.Restaurant || rowData.restaurant || rowData.Property || rowData.property || "";
          }
        }

        if (!val) {
          val = "—";
        }

        const paramObj = {
          type: "text",
          text: val
        };

        // If template requires NAMED parameters, attach parameter_name
        if (isNamed || (key && !/^\d+$/.test(key))) {
          paramObj.parameter_name = String(key);
        }

        return paramObj;
      });

      components.push({
        type: "body",
        parameters: parameters
      });

      // Special button support for OTP/auth templates if required
      if (cleanTplName === "konkantrip_auth" && parameters.length > 0) {
        components.push({
          type: "button",
          sub_type: "url",
          index: "0",
          parameters: [
            { type: "text", text: parameters[0].text }
          ]
        });
      }
    } else if (tplRow && tplRow.variables) {
      // Auto-fallback: if template has variables in DB, auto-populate them from rowData
      try {
        const vars = JSON.parse(tplRow.variables);
        if (Array.isArray(vars) && vars.length > 0) {
          const parameters = vars.map((v, idx) => {
            const varKey = String(v.key || idx + 1);
            let val = "";
            if (varKey === "1" || /name/i.test(v.name || "")) {
              val = rowData.Name || rowData.name || rowData["Full Name"] || "";
            } else if (varKey === "2" || /property|resort|restaurant/i.test(v.name || "")) {
              val = rowData.Property || rowData.property || rowData.Restaurant || rowData.restaurant || "";
            } else if (varKey === "3" || /link|url/i.test(v.name || "")) {
              val = rowData.Link || rowData.link || rowData.URL || "";
            }
            if (!val && v.example) val = String(v.example);
            if (!val) val = "—";

            const pObj = { type: "text", text: val };
            if (!/^\d+$/.test(varKey)) pObj.parameter_name = varKey;
            return pObj;
          });

          components.push({
            type: "body",
            parameters: parameters
          });
        }
      } catch (e) {}
    }

    // 4. Process BUTTONS component (FLOW buttons, dynamic actions)
    let buttons = [];
    if (tplRow && tplRow.buttons) {
      try {
        buttons = JSON.parse(tplRow.buttons);
      } catch (e) {
        buttons = [];
      }
    }
    if (buttons.length === 0 && Array.isArray(tplComponents)) {
      const btnComp = tplComponents.find(c => String(c.type || "").toUpperCase() === "BUTTONS");
      if (btnComp && Array.isArray(btnComp.buttons)) {
        buttons = btnComp.buttons;
      }
    }

    if (Array.isArray(buttons) && buttons.length > 0) {
      buttons.forEach((btn, btnIdx) => {
        const btnType = String(btn.type || "").toUpperCase();
        if (btnType === "FLOW") {
          const existingFlow = components.some(c => c.type === "button" && c.sub_type === "flow" && String(c.index) === String(btnIdx));
          if (!existingFlow) {
            let flowToken = null;
            const targetPhone = recipient?.clean_phone || recipient?.phone_number || rowData.phone || rowData.Phone;
            if (targetPhone) {
              try {
                // flowService imported at module top
                flowToken = flowService.createFlowToken({
                  flowId: btn.flow_id || tplRow?.meta_id || tplRow?.id,
                  metaFlowId: btn.flow_id || null,
                  recipientPhone: targetPhone,
                  campaignId: campaignId || null,
                  userId: "system"
                });
              } catch (tokenErr) {
                console.warn("[BroadcastEngine] Token creation note:", tokenErr.message);
              }
            }

            const actionPayload = {
              flow_token: flowToken || `flwtk_${Date.now()}`
            };

            let flowActionData = mappingConfig?.flowActionData;
            if (!flowActionData && mappingConfig?.flowDataMappings && typeof mappingConfig.flowDataMappings === "object") {
              flowActionData = {};
              for (const [flowField, colName] of Object.entries(mappingConfig.flowDataMappings)) {
                if (rowData[colName] !== undefined) {
                  flowActionData[flowField] = rowData[colName];
                }
              }
            }
            if (flowActionData && Object.keys(flowActionData).length > 0) {
              actionPayload.flow_action_data = flowActionData;
            }

            components.push({
              type: "button",
              sub_type: "flow",
              index: String(btnIdx),
              parameters: [
                {
                  type: "action",
                  action: actionPayload
                }
              ]
            });
          }
        }
      });
    }

    return components;
  }

  /**
   * Interpolates template body_text into human-readable text for recipient audit and inbox logs
   */
  renderReadableTemplate(templateName, components, rowData = {}, contactName = "") {
    try {
      let tplRow = db.prepare("SELECT * FROM templates WHERE name = ? OR meta_id = ? OR id = ? LIMIT 1").get(templateName, templateName, templateName);
      if (!tplRow && templateName && templateName.includes("restaurant")) {
        tplRow = db.prepare("SELECT * FROM templates WHERE name = 'kt_restaurant_invitation' LIMIT 1").get();
      }
      if (!tplRow || !tplRow.body_text) return null;

      let text = tplRow.body_text;

      // Extract parameter values from components
      if (Array.isArray(components)) {
        const bodyComp = components.find(c => c.type === "body");
        if (bodyComp && Array.isArray(bodyComp.parameters)) {
          bodyComp.parameters.forEach((p, idx) => {
            const val = p.text !== undefined && p.text !== null ? String(p.text) : "";
            const paramName = p.parameter_name;
            if (paramName) {
              text = text.replace(new RegExp(`\\{\\{${paramName}\\}\\}`, "gi"), val);
            }
            text = text.replace(new RegExp(`\\{\\{${idx + 1}\\}\\}`, "g"), val);
          });
        }
      }

      // Also replace named variables from rowData
      if (rowData && typeof rowData === "object") {
        for (const [k, v] of Object.entries(rowData)) {
          if (v !== undefined && v !== null && String(v).trim()) {
            text = text.replace(new RegExp(`\\{\\{${k}\\}\\}`, "gi"), String(v));
          }
        }
      }

      // Replace common fallback variables
      if (contactName) {
        text = text.replace(/\{\{1\}\}/g, contactName);
        text = text.replace(/\{\{name\}\}/gi, contactName);
      }

      text = text.replace(/\{\{restaurant\}\}/gi, "our partner restaurant");
      text = text.replace(/\{\{link\}\}/gi, "https://konkantrip.com/");
      text = text.replace(/\{\{\d+\}\}/g, "");

      return text.trim();
    } catch (e) {
      return null;
    }
  }

  /**
   * Starts or resumes a broadcast campaign
   */
  async startCampaign(campaignId, overrideDelayMs = null, options = {}) {
    const campaign = db.prepare("SELECT * FROM campaigns WHERE id = ?").get(campaignId);
    if (!campaign) {
      throw new Error(`Campaign '${campaignId}' not found.`);
    }

    if (this.activeJobs.has(campaignId) && this.activeJobs.get(campaignId).running) {
      throw new Error(`Campaign '${campaign.name}' is already currently running.`);
    }

    // Enforce tenant SaaS trial validity & monthly message quota before dispatching
    // billingService imported at module top
    const pendingRow = db.prepare("SELECT COUNT(*) as c FROM campaign_recipients WHERE campaign_id = ? AND status = 'PENDING'").get(campaignId);
    const pendingCount = Number(pendingRow?.c || campaign.valid_contacts || 1);
    billingService.assertCanSendMessages(Number(campaign.tenant_id || 1), Math.max(1, pendingCount));

    // Check IST Quiet Hours policy (21:00 - 09:00 IST) for MARKETING campaigns
    let isMarketing = true;
    if (campaign.message_type === "TEMPLATE") {
      const tpl = db.prepare("SELECT category FROM templates WHERE name = ? OR meta_id = ? OR id = ? LIMIT 1").get(campaign.template_name, campaign.template_name, campaign.template_name);
      const cat = String(tpl?.category || campaign.template_category || "MARKETING").toUpperCase();
      if (cat === "UTILITY" || cat === "AUTHENTICATION" || cat === "AUTH") {
        isMarketing = false;
      }
    }

    if (isMarketing && isIstQuietHours() && !options?.overrideQuietHours) {
      const next9AmUtc = getNextIstMorning9AmUtc();
      db.prepare(`
        UPDATE campaigns 
        SET status = 'SCHEDULED', scheduled_at = ? 
        WHERE id = ?
      `).run(next9AmUtc, campaignId);

      try {
        // jobQueueService imported at module top
        jobQueueService.enqueueJob({
          tenantId: campaign.tenant_id || 1,
          queueName: "broadcasts",
          jobType: "BROADCAST_DISPATCH",
          payload: { campaignId, overrideDelayMs, overrideQuietHours: true },
          runAt: next9AmUtc,
          idempotencyKey: `broadcast_${campaignId}_${next9AmUtc}`
        });
      } catch (qErr) {
        console.warn("[Broadcast] Failed to enqueue quiet hours broadcast job:", qErr.message);
      }

      this.emit("campaign:status", {
        campaignId,
        status: "SCHEDULED",
        scheduledAt: next9AmUtc,
        quietHours: true,
        message: `IST Quiet Hours active (21:00-09:00 IST). Campaign scheduled for next 09:00 AM IST (${next9AmUtc} UTC).`
      });

      return {
        success: true,
        scheduled: true,
        quietHours: true,
        scheduledFor: next9AmUtc,
        message: `Campaign scheduled for next 09:00 AM IST (${next9AmUtc} UTC) due to quiet hours policy.`
      };
    }

    // Database-backed atomic claim to prevent double-launch races
    const claim = db.prepare(`
      UPDATE campaigns 
      SET status = 'RUNNING', started_at = COALESCE(started_at, CURRENT_TIMESTAMP) 
      WHERE id = ? AND status IN ('DRAFT', 'SCHEDULED', 'PAUSED')
    `).run(campaignId);

    if (claim.changes === 0) {
      throw new Error(`Campaign '${campaign.name}' cannot be launched; current status is '${campaign.status}'.`);
    }

    if (overrideDelayMs !== null && overrideDelayMs !== undefined) {
      const parsedDelay = parseInt(overrideDelayMs, 10);
      if (!isNaN(parsedDelay)) {
        const safeDelay = Math.min(Math.max(parsedDelay, 50), 10000);
        db.prepare("UPDATE campaigns SET delay_ms = ? WHERE id = ?").run(safeDelay, campaignId);
        campaign.delay_ms = safeDelay;
      }
    }

    const rawDelay = (campaign.delay_ms !== undefined && campaign.delay_ms !== null) ? campaign.delay_ms : 250;
    const resolvedDelay = Math.min(Math.max(rawDelay, 50), 10000);

    const jobState = {
      paused: false,
      cancelled: false,
      running: true,
      delayMs: resolvedDelay
    };
    this.activeJobs.set(campaignId, jobState);

    this.emit("campaign:status", {
      campaignId,
      status: "RUNNING",
      delayMs: resolvedDelay,
      message: `Campaign '${campaign.name}' started with ${resolvedDelay}ms dispatch throttle delay.`
    });

    // Run queue in background (async worker)
    this.runQueue(campaign, jobState).catch(err => {
      console.error(`Error in broadcast queue for campaign ${campaignId}:`, err);
    });

    return { success: true, message: `Campaign '${campaign.name}' is now running.`, delayMs: resolvedDelay };
  }

  /**
   * Internal queue runner
   */
  async runQueue(campaign, jobState) {
    const campaignId = campaign.id;
    let mappingConfig = {};
    try {
      mappingConfig = campaign.mapping_config ? JSON.parse(campaign.mapping_config) : {};
    } catch {
      mappingConfig = {};
    }

    // Pre-resolve and upload header media to Meta CDN once for the campaign
    // This avoids Meta webhook failures ("Media upload error") when using external URLs or sample handles
    if (campaign.message_type === "TEMPLATE" && !mappingConfig.headerMediaId) {
      try {
        const tplName = (campaign.template_name || "").trim();
        let tplRow = db.prepare("SELECT * FROM templates WHERE name = ? OR meta_id = ? OR id = ? LIMIT 1").get(tplName, tplName, tplName);
        let tplComponents = [];
        if (tplRow && tplRow.components) {
          try { tplComponents = JSON.parse(tplRow.components); } catch (e) {}
        }
        const headerComp = tplComponents.find(c => String(c.type || "").toUpperCase() === "HEADER");
        if (headerComp) {
          let mediaUrl = (mappingConfig.headerMediaUrl || "").trim() || headerComp.example?.header_handle?.[0] || "";
          if (/^\d{10,}$/.test(mediaUrl)) {
            mappingConfig.headerMediaId = mediaUrl;
          } else if (mediaUrl) {
            let fileBuffer = null;
            let mimeType = headerComp.format?.toLowerCase() === "document" ? "application/pdf" : "image/jpeg";
            let fileName = "header_media.jpg";

            // 1. Check if it points to a local file in public/uploads/
            if (mediaUrl.includes("/uploads/")) {
              const filename = mediaUrl.split("/uploads/")[1]?.split("?")[0];
              if (filename) {
                const localPath = path.join(PROJECT_ROOT, "public", "uploads", filename);
                if (fs.existsSync(localPath)) {
                  fileBuffer = fs.readFileSync(localPath);
                  fileName = filename;
                }
              }
            }

            // 2. Otherwise fetch from remote URL
            if (!fileBuffer) {
              if (mediaUrl.includes("drive.google.com/file/d/")) {
                const match = mediaUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
                if (match && match[1]) {
                  mediaUrl = `https://drive.google.com/uc?export=download&id=${match[1]}`;
                }
              }
              const fetchRes = await fetch(mediaUrl, { headers: { "User-Agent": "Mozilla/5.0" } });
              if (fetchRes.ok) {
                fileBuffer = Buffer.from(await fetchRes.arrayBuffer());
                const ct = fetchRes.headers.get("content-type");
                if (ct && !ct.includes("text/html")) mimeType = ct;
              }
            }

            if (fileBuffer) {
              const uploadRes = await metaWhatsAppService.uploadMedia({
                fileBuffer,
                fileName,
                mimeType,
                customCredentials: campaign.phone_number_id ? { phoneNumberId: campaign.phone_number_id } : null
              });
              if (uploadRes && uploadRes.mediaId) {
                mappingConfig.headerMediaId = uploadRes.mediaId;
                db.prepare("UPDATE campaigns SET mapping_config = ? WHERE id = ?").run(
                  JSON.stringify(mappingConfig),
                  campaignId
                );
                console.log(`[Broadcast] Pre-uploaded header media to Meta CDN. Media ID: ${uploadRes.mediaId} for campaign ${campaignId}`);
              }
            }
          }
        }
      } catch (mediaErr) {
        console.warn(`[Broadcast] Note: Header media pre-upload failed:`, mediaErr.message);
      }
    }

    const delayMs = campaign.delay_ms || 250;

    // Prepared statements for updates
    const updateRecipientSuccess = db.prepare(`
      UPDATE campaign_recipients 
      SET status = 'SENT', meta_message_id = ?, rendered_message = ?, sent_at = CURRENT_TIMESTAMP 
      WHERE id = ?
    `);

    const updateRecipientFail = db.prepare(`
      UPDATE campaign_recipients 
      SET status = 'FAILED', error_message = ?, error_code = ?, rendered_message = ?, failed_at = CURRENT_TIMESTAMP, sent_at = CURRENT_TIMESTAMP 
      WHERE id = ?
    `);

    const updateRecipientUnknown = db.prepare(`
      UPDATE campaign_recipients 
      SET status = 'UNKNOWN', error_message = ?, error_code = ?, rendered_message = ?, sent_at = CURRENT_TIMESTAMP 
      WHERE id = ?
    `);

    const incrementSent = db.prepare(`
      UPDATE campaigns SET sent_count = sent_count + 1 WHERE id = ?
    `);

    const incrementFailed = db.prepare(`
      UPDATE campaigns SET failed_count = failed_count + 1 WHERE id = ?
    `);

    const incrementUnknown = db.prepare(`
      UPDATE campaigns SET unknown_count = COALESCE(unknown_count, 0) + 1 WHERE id = ?
    `);

    const campaignTenantId = Number(campaign.tenant_id || 1);

    const checkSuppressed = db.prepare(`
      SELECT id FROM contact_suppressions WHERE clean_phone = ? LIMIT 1
    `);

    const checkRevokedConsent = db.prepare(`
      SELECT cc.id, cc.purpose, cc.status
      FROM contact_consents cc
      JOIN contacts c ON cc.contact_id = c.id
      WHERE COALESCE(cc.tenant_id, 1) = ?
        AND REPLACE(REPLACE(REPLACE(c.phone_e164, '+', ''), '-', ''), ' ', '') = ?
        AND UPPER(cc.status) IN ('REVOKED', 'OPTED_OUT', 'UNSUBSCRIBED', 'DENIED')
      LIMIT 1
    `);

    const checkMarketingCooldown = db.prepare(`
      SELECT id, cooldown_until FROM contact_marketing_cooldowns 
      WHERE phone_e164 = ? AND cooldown_until > UTC_TIMESTAMP() 
      LIMIT 1
    `);

    let isMarketingCampaign = true;
    if (campaign.message_type === "TEMPLATE") {
      const tpl = db.prepare("SELECT category FROM templates WHERE name = ? OR meta_id = ? OR id = ? LIMIT 1").get(campaign.template_name, campaign.template_name, campaign.template_name);
      const cat = String(tpl?.category || campaign.template_category || "MARKETING").toUpperCase();
      if (cat === "UTILITY" || cat === "AUTHENTICATION" || cat === "AUTH") {
        isMarketingCampaign = false;
      }
    }

    const fetchPendingBatch = db.prepare(`
      SELECT * FROM campaign_recipients 
      WHERE campaign_id = ? AND status = 'PENDING' 
      ORDER BY id ASC LIMIT 50
    `);

    let attemptedInRun = 0;
    let nonCapFailuresInRun = 0;

    try {
      while (jobState.running) {
        if (jobState.cancelled) {
          db.prepare("UPDATE campaigns SET status = 'CANCELLED', completed_at = CURRENT_TIMESTAMP WHERE id = ?").run(campaignId);
          this.emit("campaign:status", { campaignId, status: "CANCELLED", message: "Campaign was stopped by user." });
          break;
        }

        while (jobState.paused && jobState.running && !jobState.cancelled) {
          await this.sleep(500);
        }

        if (jobState.cancelled || !jobState.running) break;

        // Fetch bounded batch of 50 pending recipients (O(1) memory, 98% reduced DB lock overhead)
        const batch = fetchPendingBatch.all(campaignId);

        if (!batch || batch.length === 0) {
          // All recipients processed! Mark FAILED when zero messages succeeded and at least one failed.
          const finalCamp = db.prepare("SELECT sent_count, failed_count, valid_contacts, unknown_count FROM campaigns WHERE id = ?").get(campaignId);
          const sentNum = Number(finalCamp?.sent_count || 0);
          const failedNum = Number(finalCamp?.failed_count || 0);
          const finalStatus = sentNum === 0 && failedNum > 0 ? "FAILED" : "COMPLETED";
          db.prepare("UPDATE campaigns SET status = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?").run(finalStatus, campaignId);
          this.emit("campaign:status", {
            campaignId,
            status: finalStatus,
            sent: sentNum,
            failed: failedNum,
            unknown: finalCamp?.unknown_count || 0,
            total: finalCamp?.valid_contacts || campaign.valid_contacts,
            message: finalStatus === "FAILED"
              ? `Campaign '${campaign.name}' failed to deliver to any recipient (${failedNum} failed).`
              : `Campaign '${campaign.name}' finished broadcasting.`
          });
          break;
        }

        for (const recipient of batch) {
          if (jobState.cancelled || !jobState.running) break;
          while (jobState.paused && jobState.running && !jobState.cancelled) {
            await this.sleep(500);
          }
          if (jobState.cancelled || !jobState.running) break;

          // Suppression check (opted-out numbers are skipped)
          if (checkSuppressed.get(recipient.clean_phone)) {
            updateRecipientFail.run("Skipped: recipient opted out of broadcast messaging", "SUPPRESSED_OPT_OUT", "", recipient.id);
            incrementFailed.run(campaignId);
            continue;
          }

          // Tenant-scoped DPDP / consent revocation check
          const revokedConsent = checkRevokedConsent.get(campaignTenantId, recipient.clean_phone);
          const revokedPurpose = String(revokedConsent?.purpose || "").toUpperCase();
          if (revokedConsent && (isMarketingCampaign || !revokedPurpose || revokedPurpose === "ALL" || revokedPurpose === "WHATSAPP")) {
            updateRecipientFail.run("Skipped: recipient revoked WhatsApp consent", "CONSENT_REVOKED", "", recipient.id);
            incrementFailed.run(campaignId);
            continue;
          }

          // Marketing cooldown check (Meta 131049) - only for MARKETING campaigns
          if (isMarketingCampaign && checkMarketingCooldown.get(recipient.clean_phone)) {
            updateRecipientFail.run("Skipped: 24h Meta 131049 marketing cooldown active", "131049_COOLDOWN", "", recipient.id);
            incrementFailed.run(campaignId);
            const curStats = db.prepare("SELECT sent_count, failed_count, valid_contacts, unknown_count FROM campaigns WHERE id = ?").get(campaignId);
            this.emit("broadcast:progress", {
              campaignId,
              recipientId: recipient.id,
              phone: recipient.clean_phone,
              name: recipient.contact_name,
              status: "FAILED",
              error: "Skipped: 24h Meta 131049 marketing cooldown active",
              errorCode: "131049_COOLDOWN",
              sent: curStats?.sent_count || 0,
              failed: curStats?.failed_count || 1,
              unknown: curStats?.unknown_count || 0,
              total: curStats?.valid_contacts || campaign.valid_contacts,
              lastRecipient: recipient.contact_name || recipient.clean_phone
            });
            continue;
          }

          let rowData = {};
          try {
            rowData = recipient.raw_data ? JSON.parse(recipient.raw_data) : {};
          } catch {
            rowData = {};
          }

          // Dispatch via Meta Cloud API with transient retry & ambiguous outcome guard
          let sendResult = null;
          let renderedContent = "";
          let lastErr = null;
          let isSuccess = false;
          attemptedInRun++;
          const dispatchCredentials = {
            ...(campaign.phone_number_id ? { phoneNumberId: campaign.phone_number_id } : {}),
            tenantId: campaignTenantId
          };

          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              if (campaign.message_type === "TEMPLATE") {
                let tplName = (campaign.template_name || "kt_restaurant_invitation").trim();
                let tplLang = campaign.template_language;

                if (tplName === "1757343188867100" || tplName.toLowerCase().includes("restaurant")) {
                  tplName = "kt_restaurant_invitation";
                  tplLang = "en";
                }

                const components = this.buildTemplateComponents(mappingConfig, rowData, tplName, recipient, campaign.id);
                const readableText = this.renderReadableTemplate(tplName, components, rowData, recipient.contact_name);
                renderedContent = readableText || JSON.stringify(components);

                sendResult = await metaWhatsAppService.sendTemplateMessage({
                  to: recipient.clean_phone,
                  templateName: tplName,
                  languageCode: tplLang || "en",
                  components: components,
                  customCredentials: dispatchCredentials,
                  campaignId: campaign.id,
                  userId: campaign.user_id || "system"
                });

                // Link Meta Message ID to the Flow Token for webhook submission tracking
                if (sendResult?.messageId) {
                  const flowComp = components.find(c => c.type === "button" && c.sub_type === "flow");
                  const activeToken = flowComp?.parameters?.[0]?.action?.flow_token;
                  if (activeToken) {
                    try {
                      db.prepare("UPDATE flow_tokens SET meta_message_id = ? WHERE token = ?").run(sendResult.messageId, activeToken);
                    } catch (e) {}
                  }
                }
              } else if (campaign.message_type === "FLOW" || campaign.message_type === "INTERACTIVE_FLOW") {
                // Direct WhatsApp Interactive Flow Message dispatch
                const flowIdentifier = campaign.template_name || mappingConfig?.flowId;
                let flowRecord = null;
                if (flowIdentifier) {
                  flowRecord = db.prepare("SELECT * FROM whatsapp_flows WHERE id = ? OR meta_flow_id = ? LIMIT 1").get(flowIdentifier, flowIdentifier);
                }
                const effectiveMetaFlowId = flowRecord?.meta_flow_id || flowIdentifier;
                // flowService imported at module top
                const flowToken = flowService.createFlowToken({
                  flowId: flowRecord?.id || flowIdentifier || "flow",
                  metaFlowId: effectiveMetaFlowId,
                  recipientPhone: recipient.clean_phone,
                  campaignId: campaign.id,
                  userId: campaign.user_id || "system"
                });

                const rawBody = campaign.message_body || mappingConfig?.bodyText || `Please complete the ${flowRecord?.name || "form"} below:`;
                const interpolatedBody = this.interpolateText(rawBody, rowData);
                renderedContent = `[Flow: ${flowRecord?.name || "Interactive Form"}] ${interpolatedBody}`;

                sendResult = await metaWhatsAppService.sendFlowMessage({
                  to: recipient.clean_phone,
                  metaFlowId: effectiveMetaFlowId,
                  flowToken: flowToken,
                  headerText: mappingConfig?.headerText || flowRecord?.name || "",
                  bodyText: interpolatedBody,
                  footerText: mappingConfig?.footerText || "",
                  ctaText: mappingConfig?.ctaText || "Open Form",
                  customCredentials: dispatchCredentials
                });

                if (sendResult?.messageId) {
                  try {
                    db.prepare("UPDATE flow_tokens SET meta_message_id = ? WHERE token = ?").run(sendResult.messageId, flowToken);
                  } catch (e) {}
                }
              } else {
                // Direct Text Message
                renderedContent = this.interpolateText(campaign.message_body, rowData);

                sendResult = await metaWhatsAppService.sendTextMessage({
                  to: recipient.clean_phone,
                  body: renderedContent,
                  customCredentials: dispatchCredentials
                });
              }
              isSuccess = true;
              break;
            } catch (err) {
              lastErr = err;
              if (err.isAmbiguous) {
                // Never blindly retry when outcome is ambiguous (socket closed after send)
                break;
              }
              if (err.isTransient && attempt === 0) {
                // Bounded exponential backoff + jitter for transient errors (429/503)
                const jitter = Math.floor(Math.random() * 200);
                await this.sleep(1000 + jitter);
                continue;
              }
              break;
            }
          }

          if (isSuccess && sendResult) {
            // Mark recipient as SENT
            updateRecipientSuccess.run(sendResult.messageId || null, renderedContent, recipient.id);
            incrementSent.run(campaignId);

            const curStats = db.prepare("SELECT sent_count, failed_count, valid_contacts, unknown_count FROM campaigns WHERE id = ?").get(campaignId);
            this.emit("broadcast:progress", {
              campaignId,
              recipientId: recipient.id,
              phone: recipient.clean_phone,
              name: recipient.contact_name,
              status: "SENT",
              messageId: sendResult.messageId,
              sent: curStats?.sent_count || 1,
              failed: curStats?.failed_count || 0,
              unknown: curStats?.unknown_count || 0,
              total: curStats?.valid_contacts || campaign.valid_contacts,
              lastRecipient: recipient.contact_name || recipient.clean_phone,
              metaMessageId: sendResult.messageId
            });
          } else if (lastErr?.isAmbiguous) {
            // Mark recipient as UNKNOWN without incrementing failed count blindly
            console.warn(`[Broadcast] Ambiguous outcome for ${recipient.clean_phone}:`, lastErr.message);
            updateRecipientUnknown.run(lastErr.message || "Meta response dropped; outcome ambiguous", "AMBIGUOUS_TIMEOUT", renderedContent, recipient.id);
            incrementUnknown.run(campaignId);

            const curStats = db.prepare("SELECT sent_count, failed_count, valid_contacts, unknown_count FROM campaigns WHERE id = ?").get(campaignId);
            this.emit("broadcast:progress", {
              campaignId,
              recipientId: recipient.id,
              phone: recipient.clean_phone,
              name: recipient.contact_name,
              status: "UNKNOWN",
              error: lastErr.message,
              errorCode: "AMBIGUOUS_TIMEOUT",
              sent: curStats?.sent_count || 0,
              failed: curStats?.failed_count || 0,
              unknown: curStats?.unknown_count || 1,
              total: curStats?.valid_contacts || campaign.valid_contacts,
              lastRecipient: recipient.contact_name || recipient.clean_phone
            });
          } else {
            const errCode = String(lastErr?.metaCode || lastErr?.code || lastErr?.statusCode || "");
            const isCapError = errCode === "131049" || errCode === "131049_COOLDOWN";
            if (!isCapError) {
              nonCapFailuresInRun++;
            }
            console.warn(`[Broadcast] Message failed to ${recipient.clean_phone} (${errCode}):`, lastErr?.message);
            updateRecipientFail.run(lastErr?.message || "Failed to send", errCode || null, renderedContent, recipient.id);
            incrementFailed.run(campaignId);

            const curStats = db.prepare("SELECT sent_count, failed_count, valid_contacts, unknown_count FROM campaigns WHERE id = ?").get(campaignId);
            this.emit("broadcast:progress", {
              campaignId,
              recipientId: recipient.id,
              phone: recipient.clean_phone,
              name: recipient.contact_name,
              status: "FAILED",
              error: lastErr?.message || "Send failed",
              errorCode: errCode,
              sent: curStats?.sent_count || 0,
              failed: curStats?.failed_count || 1,
              unknown: curStats?.unknown_count || 0,
              total: curStats?.valid_contacts || campaign.valid_contacts,
              lastRecipient: recipient.contact_name || recipient.clean_phone
            });
          }

          // Error-Spike Auto-Pause: >= 10 attempted and > 25% non-cap failures
          if (attemptedInRun >= 10 && (nonCapFailuresInRun / attemptedInRun) > 0.25) {
            console.warn(`[Broadcast] Error spike: ${nonCapFailuresInRun}/${attemptedInRun} non-cap failures (>25%). Auto-pausing campaign ${campaignId}.`);
            jobState.paused = true;
            db.prepare("UPDATE campaigns SET status = 'PAUSED' WHERE id = ?").run(campaignId);
            try {
              db.prepare(`
                INSERT INTO audit_logs (tenant_id, user_id, action, target_id, details, created_at)
                VALUES (?, ?, 'CAMPAIGN_AUTO_PAUSED', ?, ?, CURRENT_TIMESTAMP)
              `).run(
                campaign.tenant_id || 1,
                campaign.user_id ? String(campaign.user_id) : null,
                String(campaignId),
                JSON.stringify({
                  reason: "High failure rate spike (>25% non-cap errors after 10+ attempts)",
                  attempted: attemptedInRun,
                  nonCapFailures: nonCapFailuresInRun,
                  failureRate: `${((nonCapFailuresInRun / attemptedInRun) * 100).toFixed(1)}%`
                })
              );
            } catch (auditErr) {}

            this.emit("campaign:status", {
              campaignId,
              status: "PAUSED",
              errorSpike: true,
              message: `Campaign auto-paused due to error spike: ${nonCapFailuresInRun}/${attemptedInRun} failed (${((nonCapFailuresInRun / attemptedInRun) * 100).toFixed(1)}%).`
            });
            break;
          }

          // Throttle pacing to respect Meta Cloud API rate limits
          const currentDelay = (jobState && jobState.delayMs !== undefined) ? jobState.delayMs : (campaign.delay_ms || 250);
          if (currentDelay > 0) {
            await this.sleep(currentDelay);
          }
        }
      }
    } catch (err) {
      console.error(`Fatal queue error for campaign ${campaignId}:`, err);
      db.prepare("UPDATE campaigns SET status = 'FAILED' WHERE id = ?").run(campaignId);
      this.emit("campaign:status", { campaignId, status: "FAILED", message: err.message });
    } finally {
      jobState.running = false;
      this.activeJobs.delete(campaignId);
    }
  }

  /**
   * Updates dispatch throttle delay dynamically for a campaign with safety bounds
   */
  setCampaignDelay(campaignId, delayMs) {
    const parsed = parseInt(delayMs, 10);
    if (isNaN(parsed) || parsed < 0) {
      throw new Error("Invalid throttle delay in milliseconds. Must be a positive integer.");
    }

    const safeDelay = Math.min(Math.max(parsed, 50), 10000);

    db.prepare("UPDATE campaigns SET delay_ms = ? WHERE id = ?").run(safeDelay, campaignId);
    const job = this.activeJobs.get(campaignId);
    if (job) {
      job.delayMs = safeDelay;
    }

    this.emit("campaign:throttle", {
      campaignId,
      delayMs: safeDelay,
      message: `Dispatch throttle delay updated to ${safeDelay}ms.`
    });

    return { success: true, delayMs: safeDelay };
  }

  /**
   * Pauses an ongoing campaign
   */
  pauseCampaign(campaignId) {
    const job = this.activeJobs.get(campaignId);
    if (!job || !job.running) {
      throw new Error(`Campaign '${campaignId}' is not currently running.`);
    }
    job.paused = true;
    db.prepare("UPDATE campaigns SET status = 'PAUSED' WHERE id = ?").run(campaignId);
    this.emit("campaign:status", { campaignId, status: "PAUSED", message: "Campaign paused." });
    return { success: true, message: "Campaign paused successfully." };
  }

  /**
   * Resumes a paused campaign
   */
  resumeCampaign(campaignId, overrideDelayMs = null) {
    if (overrideDelayMs !== null && overrideDelayMs !== undefined) {
      this.setCampaignDelay(campaignId, overrideDelayMs);
    }
    const job = this.activeJobs.get(campaignId);
    if (job && job.running) {
      job.paused = false;
      db.prepare("UPDATE campaigns SET status = 'RUNNING' WHERE id = ?").run(campaignId);
      this.emit("campaign:status", {
        campaignId,
        status: "RUNNING",
        delayMs: job.delayMs,
        message: `Campaign resumed with ${job.delayMs}ms dispatch throttle delay.`
      });
      return { success: true, message: "Campaign resumed successfully.", delayMs: job.delayMs };
    }
    // If not in memory active job, start it afresh
    return this.startCampaign(campaignId, overrideDelayMs);
  }

  /**
   * Cancels/Stops a campaign
   */
  cancelCampaign(campaignId) {
    const job = this.activeJobs.get(campaignId);
    if (job) {
      job.cancelled = true;
      job.running = false;
    }
    db.prepare("UPDATE campaigns SET status = 'CANCELLED', completed_at = CURRENT_TIMESTAMP WHERE id = ?").run(campaignId);
    this.emit("campaign:status", { campaignId, status: "CANCELLED", message: "Campaign cancelled." });
    return { success: true, message: "Campaign cancelled successfully." };
  }

  /**
   * Checks if a campaign is actively running
   */
  isCampaignRunning(campaignId) {
    const job = this.activeJobs.get(campaignId);
    return Boolean(job && job.running && !job.paused);
  }
}

// Export singleton instance
const broadcastEngine = new BroadcastEngine();
export { broadcastEngine };
export default broadcastEngine;