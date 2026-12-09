import crypto from "node:crypto";
import { db, internalEventBus, writeAuditLog } from "../../../shared/index.js";
import contactCrmService from "./contactCrmService.js";
import { cleanPhoneNumber } from "./enquiryService.js";

const VALID_FIELD_TYPES = new Set([
  "text",
  "email",
  "phone",
  "number",
  "date",
  "date_range",
  "select",
  "multi_select",
  "checkbox",
  "textarea",
  "consent_checkbox"
]);

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "form";
}

function sanitizeFields(fields = []) {
  if (!Array.isArray(fields)) {
    throw new Error("fields must be an array.");
  }
  const seenKeys = new Set();
  return fields.map((f, idx) => {
    const type = VALID_FIELD_TYPES.has(String(f.type || "").toLowerCase())
      ? String(f.type).toLowerCase()
      : "text";
    let key = String(f.key || f.name || slugify(f.label || `field_${idx + 1}`)).replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();
    if (!key) key = `field_${idx + 1}`;
    while (seenKeys.has(key)) {
      key = `${key}_${idx + 1}`;
    }
    seenKeys.add(key);

    const visibleWhen = f.visibleWhen && typeof f.visibleWhen === "object" && f.visibleWhen.fieldKey
      ? {
          fieldKey: String(f.visibleWhen.fieldKey).trim(),
          operator: ["equals", "not_equals", "contains", "truthy"].includes(String(f.visibleWhen.operator || "equals"))
            ? String(f.visibleWhen.operator || "equals")
            : "equals",
          value: f.visibleWhen.value ?? ""
        }
      : null;

    return {
      id: f.id || `fld_${idx + 1}_${crypto.randomBytes(2).toString("hex")}`,
      key,
      type,
      label: String(f.label || key).trim(),
      placeholder: f.placeholder ? String(f.placeholder) : "",
      helpText: f.helpText ? String(f.helpText) : "",
      required: Boolean(f.required),
      options: Array.isArray(f.options) ? f.options.map((o) => String(o).trim()).filter(Boolean) : [],
      channel: type === "consent_checkbox" ? String(f.channel || "WHATSAPP").toUpperCase() : undefined,
      consentText: type === "consent_checkbox" ? String(f.consentText || f.label || "I agree to receive updates on WhatsApp.") : undefined,
      defaultValue: f.defaultValue ?? null,
      visibleWhen
    };
  });
}

function hydrateForm(row, baseUrl = "") {
  if (!row) return null;
  const tenantSlug = row.tenant_slug || String(row.tenant_id || 1);
  const hostedPath = `/f/${tenantSlug}/${row.slug}`;
  const cleanRoot = baseUrl ? String(baseUrl).replace(/\/+$/, "") : "";
  const hostedUrl = cleanRoot ? `${cleanRoot}${hostedPath}` : hostedPath;

  const iframeSnippet = `<iframe src="${hostedUrl}" title="${String(row.name || "Survya Form").replace(/"/g, "&quot;")}" style="width:100%;min-height:560px;border:0;border-radius:12px;" loading="lazy"></iframe>`;
  const scriptSnippet = `<div id="survya-form-${row.slug}"></div>\n<script>(function(){var c=document.getElementById("survya-form-${row.slug}");if(!c)return;var p=new URLSearchParams(window.location.search);if(document.referrer&&!p.get("referrer"))p.set("referrer",document.referrer);var f=document.createElement("iframe");f.src="${hostedUrl}"+(p.toString()?"?"+p.toString():"");f.style.cssText="width:100%;min-height:560px;border:0;border-radius:12px;";c.appendChild(f);})();</script>`;

  return {
    id: Number(row.id),
    tenant_id: Number(row.tenant_id),
    tenant_slug: tenantSlug,
    tenant_name: row.tenant_name || null,
    name: row.name,
    slug: row.slug,
    description: row.description || "",
    domain_type: row.domain_type || "GENERAL",
    status: row.status || "DRAFT",
    fields: safeJsonParse(row.fields_json, []),
    settings: safeJsonParse(row.settings_json, {}),
    theme: safeJsonParse(row.theme_json, {}),
    default_pipeline_id: row.default_pipeline_id ? Number(row.default_pipeline_id) : null,
    default_owner_id: row.default_owner_id || null,
    submission_count: Number(row.submission_count || 0),
    hostedPath,
    hostedUrl,
    iframeSnippet,
    scriptSnippet,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function listForms(tenantId = 1, baseUrl = "") {
  const rows = db.prepare(`
    SELECT f.*, t.slug AS tenant_slug, t.name AS tenant_name
    FROM forms f
    LEFT JOIN tenants t ON t.id = f.tenant_id
    WHERE f.tenant_id = ? AND COALESCE(f.delete_status, 0) = 0
    ORDER BY f.updated_at DESC, f.id DESC
  `).all(Number(tenantId || 1));
  return rows.map((r) => hydrateForm(r, baseUrl));
}

function getFormById(tenantId = 1, formId, baseUrl = "") {
  const row = db.prepare(`
    SELECT f.*, t.slug AS tenant_slug, t.name AS tenant_name
    FROM forms f
    LEFT JOIN tenants t ON t.id = f.tenant_id
    WHERE f.tenant_id = ? AND f.id = ? AND COALESCE(f.delete_status, 0) = 0
    LIMIT 1
  `).get(Number(tenantId || 1), Number(formId));
  return hydrateForm(row, baseUrl);
}

function getPublicForm({ tenantSlug = null, formSlugOrId }, { allowDraftPreview = false, baseUrl = "" } = {}) {
  const cleanKey = String(formSlugOrId || "").trim();
  if (!cleanKey) return null;

  let row = null;
  if (tenantSlug) {
    const cleanTenantSlug = String(tenantSlug).trim().toLowerCase();
    row = db.prepare(`
      SELECT f.*, t.slug AS tenant_slug, t.name AS tenant_name
      FROM forms f
      INNER JOIN tenants t ON t.id = f.tenant_id
      WHERE (LOWER(t.slug) = ? OR CAST(t.id AS CHAR) = ?)
        AND (LOWER(f.slug) = ? OR CAST(f.id AS CHAR) = ?)
        AND COALESCE(f.delete_status, 0) = 0
      LIMIT 1
    `).get(cleanTenantSlug, cleanTenantSlug, cleanKey.toLowerCase(), cleanKey);
  } else {
    row = db.prepare(`
      SELECT f.*, t.slug AS tenant_slug, t.name AS tenant_name
      FROM forms f
      LEFT JOIN tenants t ON t.id = f.tenant_id
      WHERE (CAST(f.id AS CHAR) = ? OR LOWER(f.slug) = ?)
        AND COALESCE(f.delete_status, 0) = 0
      ORDER BY f.id ASC
      LIMIT 1
    `).get(cleanKey, cleanKey.toLowerCase());
  }

  if (!row) return null;
  if (!allowDraftPreview && String(row.status || "").toUpperCase() !== "PUBLISHED") {
    return null;
  }
  return hydrateForm(row, baseUrl);
}

function createForm(tenantId = 1, payload = {}, actorUserId = "system", ipAddress = null, baseUrl = "") {
  const resolvedTenantId = Number(tenantId || 1);
  const name = String(payload.name || "").trim();
  if (!name) throw new Error("Form name is required.");

  let baseSlug = slugify(payload.slug || name);
  let uniqueSlug = baseSlug;
  let counter = 1;
  while (
    db.prepare("SELECT id FROM forms WHERE tenant_id = ? AND slug = ? AND COALESCE(delete_status, 0) = 0").get(resolvedTenantId, uniqueSlug)
  ) {
    uniqueSlug = `${baseSlug}-${counter}`;
    counter += 1;
  }

  const fields = sanitizeFields(payload.fields || [
    { key: "full_name", type: "text", label: "Full Name", required: true, placeholder: "Enter your name" },
    { key: "phone", type: "phone", label: "WhatsApp Phone Number", required: true, placeholder: "+91 9876543210" },
    { key: "email", type: "email", label: "Email Address", required: false, placeholder: "you@example.com" },
    { key: "whatsapp_consent", type: "consent_checkbox", label: "WhatsApp Opt-in", consentText: "I agree to receive booking and order updates on WhatsApp.", required: true, channel: "WHATSAPP" }
  ]);
  const status = ["DRAFT", "PUBLISHED", "PAUSED"].includes(String(payload.status || "PUBLISHED").toUpperCase())
    ? String(payload.status || "PUBLISHED").toUpperCase()
    : "PUBLISHED";
  const settings = payload.settings && typeof payload.settings === "object"
    ? payload.settings
    : { submitLabel: "Submit Enquiry", successMessage: "Thank you! Our team has received your details." };
  const theme = payload.theme && typeof payload.theme === "object"
    ? payload.theme
    : { primaryColor: "#0f766e" };

  const res = db.prepare(`
    INSERT INTO forms (
      tenant_id, name, slug, description, domain_type, status,
      fields_json, settings_json, theme_json, default_pipeline_id, default_owner_id,
      submission_count, created_by, updated_by, active_status, delete_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 1, 0, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `).run(
    resolvedTenantId,
    name,
    uniqueSlug,
    payload.description ? String(payload.description) : "",
    String(payload.domain_type || payload.domainType || "GENERAL").toUpperCase(),
    status,
    JSON.stringify(fields),
    JSON.stringify(settings),
    JSON.stringify(theme),
    payload.default_pipeline_id ? Number(payload.default_pipeline_id) : null,
    payload.default_owner_id || null,
    String(actorUserId || "system"),
    String(actorUserId || "system")
  );

  const created = getFormById(resolvedTenantId, res.lastInsertRowid, baseUrl);
  writeAuditLog(db, {
    tenantId: resolvedTenantId,
    actorUserId,
    action: status === "PUBLISHED" ? "FORM_PUBLISHED" : "FORM_CREATED",
    entityType: "FORM",
    entityId: String(created.id),
    metadata: { name, slug: uniqueSlug, status, fieldCount: fields.length },
    ipAddress
  });
  return created;
}

function updateForm(tenantId = 1, formId, payload = {}, actorUserId = "system", ipAddress = null, baseUrl = "") {
  const resolvedTenantId = Number(tenantId || 1);
  const existing = db.prepare("SELECT * FROM forms WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(Number(formId), resolvedTenantId);
  if (!existing) throw new Error("Form not found.");

  let nextSlug = existing.slug;
  if (payload.slug && slugify(payload.slug) !== existing.slug) {
    const candidate = slugify(payload.slug);
    const conflict = db.prepare("SELECT id FROM forms WHERE tenant_id = ? AND slug = ? AND id != ? AND COALESCE(delete_status, 0) = 0").get(resolvedTenantId, candidate, existing.id);
    if (conflict) throw new Error(`Form slug '${candidate}' is already in use.`);
    nextSlug = candidate;
  }

  const nextFields = payload.fields !== undefined ? sanitizeFields(payload.fields) : safeJsonParse(existing.fields_json, []);
  const nextStatus = payload.status && ["DRAFT", "PUBLISHED", "PAUSED"].includes(String(payload.status).toUpperCase())
    ? String(payload.status).toUpperCase()
    : existing.status;

  db.prepare(`
    UPDATE forms
    SET name = ?,
        slug = ?,
        description = ?,
        domain_type = ?,
        status = ?,
        fields_json = ?,
        settings_json = ?,
        theme_json = ?,
        default_pipeline_id = ?,
        default_owner_id = ?,
        updated_by = ?,
        updated_at = UTC_TIMESTAMP()
    WHERE id = ? AND tenant_id = ?
  `).run(
    payload.name !== undefined ? String(payload.name).trim() : existing.name,
    nextSlug,
    payload.description !== undefined ? String(payload.description) : existing.description,
    payload.domain_type !== undefined ? String(payload.domain_type).toUpperCase() : existing.domain_type,
    nextStatus,
    JSON.stringify(nextFields),
    payload.settings !== undefined ? JSON.stringify(payload.settings || {}) : existing.settings_json,
    payload.theme !== undefined ? JSON.stringify(payload.theme || {}) : existing.theme_json,
    payload.default_pipeline_id !== undefined ? (payload.default_pipeline_id ? Number(payload.default_pipeline_id) : null) : existing.default_pipeline_id,
    payload.default_owner_id !== undefined ? (payload.default_owner_id || null) : existing.default_owner_id,
    String(actorUserId || "system"),
    existing.id,
    resolvedTenantId
  );

  const action = existing.status !== "PUBLISHED" && nextStatus === "PUBLISHED" ? "FORM_PUBLISHED" : "FORM_UPDATED";
  writeAuditLog(db, {
    tenantId: resolvedTenantId,
    actorUserId,
    action,
    entityType: "FORM",
    entityId: String(existing.id),
    metadata: { name: payload.name || existing.name, slug: nextSlug, status: nextStatus },
    ipAddress
  });

  return getFormById(resolvedTenantId, existing.id, baseUrl);
}

function deleteForm(tenantId = 1, formId, actorUserId = "system", ipAddress = null) {
  const resolvedTenantId = Number(tenantId || 1);
  const existing = db.prepare("SELECT * FROM forms WHERE id = ? AND tenant_id = ? AND COALESCE(delete_status, 0) = 0").get(Number(formId), resolvedTenantId);
  if (!existing) return false;
  db.prepare(`
    UPDATE forms
    SET delete_status = 1, active_status = 0, deleted_at = UTC_TIMESTAMP(), deleted_by = ?
    WHERE id = ? AND tenant_id = ?
  `).run(String(actorUserId || "system"), existing.id, resolvedTenantId);
  writeAuditLog(db, {
    tenantId: resolvedTenantId,
    actorUserId,
    action: "FORM_DELETED",
    entityType: "FORM",
    entityId: String(existing.id),
    metadata: { slug: existing.slug },
    ipAddress
  });
  return true;
}

function isFieldVisible(field, answers = {}) {
  const rule = field?.visibleWhen;
  if (!rule || !rule.fieldKey) return true;
  const targetVal = answers[rule.fieldKey];
  const expected = rule.value;
  switch (rule.operator) {
    case "truthy":
      return Boolean(targetVal && String(targetVal).trim() !== "" && targetVal !== "false");
    case "not_equals":
      return String(targetVal ?? "") !== String(expected ?? "");
    case "contains":
      if (Array.isArray(targetVal)) return targetVal.map(String).includes(String(expected ?? ""));
      return String(targetVal ?? "").toLowerCase().includes(String(expected ?? "").toLowerCase());
    case "equals":
    default:
      if (Array.isArray(targetVal)) return targetVal.map(String).includes(String(expected ?? ""));
      return String(targetVal ?? "") === String(expected ?? "");
  }
}

function validateSubmissionAnswers(fields = [], rawAnswers = {}) {
  const validationErrors = [];
  const normalizedAnswers = {};

  for (const field of fields) {
    const visible = isFieldVisible(field, rawAnswers);
    if (!visible) continue;

    let val = rawAnswers[field.key];
    const isMissing = val === undefined || val === null || val === "" || (Array.isArray(val) && val.length === 0) || (field.type === "consent_checkbox" && val !== true && val !== "true" && val !== 1);

    if (field.required && isMissing) {
      validationErrors.push({ fieldKey: field.key, label: field.label, message: `${field.label} is required.` });
      continue;
    }

    if (val === undefined || val === null || val === "") {
      continue;
    }

    switch (field.type) {
      case "email": {
        const s = String(val).trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
          validationErrors.push({ fieldKey: field.key, label: field.label, message: `Enter a valid email address for ${field.label}.` });
        } else {
          normalizedAnswers[field.key] = s;
        }
        break;
      }
      case "phone": {
        const digits = String(val).replace(/\D/g, "");
        if (digits.length < 8 || digits.length > 15) {
          validationErrors.push({ fieldKey: field.key, label: field.label, message: `Enter a valid phone number for ${field.label}.` });
        } else {
          normalizedAnswers[field.key] = cleanPhoneNumber(val);
        }
        break;
      }
      case "number": {
        const n = Number(val);
        if (!Number.isFinite(n)) {
          validationErrors.push({ fieldKey: field.key, label: field.label, message: `${field.label} must be a valid number.` });
        } else {
          normalizedAnswers[field.key] = n;
        }
        break;
      }
      case "date": {
        const s = String(val).trim();
        if (!/^\d{4}-\d{2}-\d{2}/.test(s) || Number.isNaN(new Date(s).getTime())) {
          validationErrors.push({ fieldKey: field.key, label: field.label, message: `Enter a valid date for ${field.label}.` });
        } else {
          normalizedAnswers[field.key] = s.slice(0, 10);
        }
        break;
      }
      case "date_range": {
        const start = typeof val === "object" ? (val.start || val.checkIn || val.from) : null;
        const end = typeof val === "object" ? (val.end || val.checkOut || val.to) : null;
        if (!start || !end || Number.isNaN(new Date(start).getTime()) || Number.isNaN(new Date(end).getTime())) {
          validationErrors.push({ fieldKey: field.key, label: field.label, message: `Select a valid date range for ${field.label}.` });
        } else {
          normalizedAnswers[field.key] = { start: String(start).slice(0, 10), end: String(end).slice(0, 10) };
        }
        break;
      }
      case "select": {
        const s = String(val).trim();
        if (Array.isArray(field.options) && field.options.length > 0 && !field.options.includes(s)) {
          validationErrors.push({ fieldKey: field.key, label: field.label, message: `Invalid option selected for ${field.label}.` });
        } else {
          normalizedAnswers[field.key] = s;
        }
        break;
      }
      case "multi_select": {
        const arr = Array.isArray(val) ? val.map((x) => String(x).trim()).filter(Boolean) : [String(val).trim()].filter(Boolean);
        if (Array.isArray(field.options) && field.options.length > 0 && arr.some((item) => !field.options.includes(item))) {
          validationErrors.push({ fieldKey: field.key, label: field.label, message: `Invalid option selected for ${field.label}.` });
        } else {
          normalizedAnswers[field.key] = arr;
        }
        break;
      }
      case "checkbox":
      case "consent_checkbox":
        normalizedAnswers[field.key] = val === true || val === "true" || val === 1 || val === "1";
        break;
      default:
        normalizedAnswers[field.key] = String(val).trim();
        break;
    }
  }

  return { validationErrors, normalizedAnswers };
}

function findAnswerByHint(answers = {}, fields = [], hints = [], typeHint = null) {
  for (const key of hints) {
    if (answers[key] !== undefined && answers[key] !== null && String(answers[key]).trim() !== "") {
      return answers[key];
    }
  }
  if (typeHint) {
    const matchedField = fields.find((f) => f.type === typeHint && answers[f.key] !== undefined && answers[f.key] !== "");
    if (matchedField) return answers[matchedField.key];
  }
  return null;
}

async function submitPublicForm({ tenantSlug = null, formIdOrSlug, body = {}, ipAddress = null, userAgent = null } = {}) {
  const form = getPublicForm({ tenantSlug, formSlugOrId: formIdOrSlug }, { allowDraftPreview: false });
  if (!form) {
    const err = new Error("Form not found or not published.");
    err.statusCode = 404;
    throw err;
  }

  const rawAnswers = body.answers && typeof body.answers === "object" && !Array.isArray(body.answers)
    ? body.answers
    : body;

  const { validationErrors, normalizedAnswers } = validateSubmissionAnswers(form.fields, rawAnswers);
  if (validationErrors.length > 0) {
    const err = new Error(validationErrors[0].message);
    err.statusCode = 400;
    err.validationErrors = validationErrors;
    throw err;
  }

  const extractedPhone = findAnswerByHint(normalizedAnswers, form.fields, ["phone", "whatsapp", "mobile", "phone_number", "contact_phone"], "phone");
  const extractedEmail = findAnswerByHint(normalizedAnswers, form.fields, ["email", "email_address", "work_email"], "email");
  const extractedName = findAnswerByHint(normalizedAnswers, form.fields, ["full_name", "name", "guest_name", "customer_name", "first_name"], null);

  if (!extractedPhone && !extractedEmail) {
    const err = new Error("At least a valid phone number or email address is required.");
    err.statusCode = 400;
    throw err;
  }

  const attribution = contactCrmService.extractAttribution({
    utm_source: body.utm_source || rawAnswers.utm_source,
    utm_medium: body.utm_medium || rawAnswers.utm_medium,
    utm_campaign: body.utm_campaign || rawAnswers.utm_campaign,
    utm_content: body.utm_content || rawAnswers.utm_content,
    cta_id: body.cta_id || body.cta || rawAnswers.cta_id || rawAnswers.cta,
    referrer_url: body.referrer_url || body.referrer || rawAnswers.referrer_url
  });

  const reservedKeys = new Set(["phone", "whatsapp", "mobile", "phone_number", "contact_phone", "email", "email_address", "work_email", "full_name", "name", "guest_name", "customer_name"]);
  const customAttributes = {};
  for (const [k, v] of Object.entries(normalizedAnswers)) {
    if (!reservedKeys.has(k)) {
      customAttributes[k] = v;
    }
  }

  const { contact, created: contactCreated } = contactCrmService.upsertAndEnrichContact(form.tenant_id, {
    phone: extractedPhone,
    email: extractedEmail,
    name: extractedName,
    source: "FORM",
    customAttributes,
    utm_source: attribution.utm_source,
    utm_medium: attribution.utm_medium,
    utm_campaign: attribution.utm_campaign,
    utm_content: attribution.utm_content,
    cta_id: attribution.cta_id,
    referrer_url: attribution.referrer_url
  });

  // Record consent_events if any consent_checkbox field was checked
  let consentRecorded = 0;
  for (const f of form.fields) {
    if (f.type === "consent_checkbox" && normalizedAnswers[f.key] === true) {
      contactCrmService.recordConsentEvent(form.tenant_id, {
        contactId: contact.id,
        phone: contact.phone_e164,
        channel: f.channel || "WHATSAPP",
        status: "OPTED_IN",
        source: "FORM",
        ipOrWamid: ipAddress || null,
        notes: `Form '${form.slug}' consent`
      });
      consentRecorded = 1;
    }
  }

  const subRes = db.prepare(`
    INSERT INTO form_submissions (
      tenant_id, form_id, contact_id, enquiry_id, answers_json,
      utm_source, utm_medium, utm_campaign, utm_content, cta_id, referrer_url,
      ip_address, user_agent, consent_recorded, created_at
    ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
  `).run(
    form.tenant_id,
    form.id,
    contact.id,
    JSON.stringify(normalizedAnswers),
    attribution.utm_source,
    attribution.utm_medium,
    attribution.utm_campaign,
    attribution.utm_content,
    attribution.cta_id,
    attribution.referrer_url,
    ipAddress ? String(ipAddress).slice(0, 64) : null,
    userAgent ? String(userAgent).slice(0, 255) : null,
    consentRecorded
  );

  const submissionId = Number(subRes.lastInsertRowid);
  db.prepare("UPDATE forms SET submission_count = submission_count + 1 WHERE id = ?").run(form.id);

  // Trigger workflow engine synchronously via internalEventBus so downstream leads/tasks/owners are created before response
  const workflowOutcome = { executedFlows: [], createdEnquiryId: null, createdTaskIds: [], assignedOwnerId: null };
  await internalEventBus.emitDomainEventAsync("form.submitted", {
    tenantId: form.tenant_id,
    formId: form.id,
    formSlug: form.slug,
    formName: form.name,
    domainType: form.domain_type,
    defaultPipelineId: form.default_pipeline_id,
    defaultOwnerId: form.default_owner_id,
    submissionId,
    contactId: contact.id,
    contact,
    answers: normalizedAnswers,
    attribution
  });

  try {
    const linkedEnq = db.prepare(`
      SELECT id, assigned_to FROM booking_enquiries
      WHERE tenant_id = ? AND form_submission_id = ?
      ORDER BY id DESC LIMIT 1
    `).get(form.tenant_id, submissionId);
    if (linkedEnq) {
      workflowOutcome.createdEnquiryId = Number(linkedEnq.id);
      if (linkedEnq.assigned_to) workflowOutcome.assignedOwnerId = linkedEnq.assigned_to;
      db.prepare("UPDATE form_submissions SET enquiry_id = ? WHERE id = ?").run(linkedEnq.id, submissionId);
    }

    const recentTasks = db.prepare(`
      SELECT id, assigned_to FROM crm_tasks
      WHERE tenant_id = ? AND contact_id = ?
        AND (enquiry_id = ? OR ? IS NULL)
      ORDER BY id DESC LIMIT 10
    `).all(form.tenant_id, contact.id, workflowOutcome.createdEnquiryId, workflowOutcome.createdEnquiryId);
    workflowOutcome.createdTaskIds = recentTasks.map((t) => Number(t.id));
    if (!workflowOutcome.assignedOwnerId && recentTasks[0]?.assigned_to) {
      workflowOutcome.assignedOwnerId = recentTasks[0].assigned_to;
    }

    const recentExecs = db.prepare(`
      SELECT id, flow_id, status FROM workflow_executions
      WHERE tenant_id = ? AND trigger_type = 'FORM_SUBMITTED'
      ORDER BY id DESC LIMIT 5
    `).all(form.tenant_id);
    workflowOutcome.executedFlows = recentExecs;
  } catch (_) {}

  return {
    submissionId,
    form: { id: form.id, name: form.name, slug: form.slug, settings: form.settings },
    contact: { id: contact.id, name: contact.name, phone_e164: contact.phone_e164, email: contact.email, created: contactCreated },
    consentRecorded: Boolean(consentRecorded),
    attribution,
    workflowOutcome
  };
}

function listSubmissions(tenantId = 1, formId = null, { limit = 50, offset = 0 } = {}) {
  const resolvedTenantId = Number(tenantId || 1);
  const where = ["fs.tenant_id = ?"];
  const params = [resolvedTenantId];
  if (formId) {
    where.push("fs.form_id = ?");
    params.push(Number(formId));
  }
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const off = Math.max(Number(offset) || 0, 0);

  const rows = db.prepare(`
    SELECT fs.*, f.name AS form_name, f.slug AS form_slug,
           c.name AS contact_name, c.phone_e164 AS contact_phone, c.email AS contact_email
    FROM form_submissions fs
    LEFT JOIN forms f ON f.id = fs.form_id
    LEFT JOIN contacts c ON c.id = fs.contact_id
    WHERE ${where.join(" AND ")}
    ORDER BY fs.created_at DESC, fs.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, lim, off);

  const total = db.prepare(`SELECT COUNT(*) AS count FROM form_submissions fs WHERE ${where.join(" AND ")}`).get(...params)?.count || 0;
  return {
    submissions: rows.map((r) => ({ ...r, answers: safeJsonParse(r.answers_json, {}) })),
    total,
    limit: lim,
    offset: off
  };
}

export {
  listForms,
  getFormById,
  getPublicForm,
  createForm,
  updateForm,
  deleteForm,
  isFieldVisible,
  validateSubmissionAnswers,
  submitPublicForm,
  listSubmissions
};

export default {
  listForms,
  getFormById,
  getPublicForm,
  createForm,
  updateForm,
  deleteForm,
  isFieldVisible,
  validateSubmissionAnswers,
  submitPublicForm,
  listSubmissions
};
