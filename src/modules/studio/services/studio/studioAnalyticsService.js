import { db } from "../../../../shared/index.js";

/**
 * Computes tenant-isolated Studio Performance & Conversion Funnel Analytics
 * strictly from persisted SQL data (no mock numbers).
 */
function getStudioAnalytics(tenantId = 1, { days = 30, experienceId = null } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const isAllTime = String(days || "").trim().toLowerCase() === "all";
  const safeDays = isAllTime ? 3650 : Math.max(1, Math.min(3650, Number(days) || 30));
  const numericExpId = experienceId && Number(experienceId) > 0 ? Number(experienceId) : null;
  const sinceIso = new Date(Date.now() - (safeDays + 1) * 86400000).toISOString().slice(0, 19).replace("T", " ");

  let linksSummary = { total_links: 0, total_clicks: 0, initiated_conversations: 0 };
  try {
    linksSummary = db.prepare(`
      SELECT
        COUNT(*) as total_links,
        COALESCE(SUM(clicks_count), 0) as total_clicks,
        COALESCE(SUM(conversations_count), 0) as initiated_conversations
      FROM chat_links
      WHERE tenant_id = ?
        ${numericExpId ? "AND (experience_id = ? OR experience_id IS NULL)" : ""}
    `).get(...(numericExpId ? [numericTenantId, numericExpId] : [numericTenantId])) || linksSummary;
  } catch (err) {
    console.warn("[studioAnalytics] linksSummary query failed:", err.message);
  }

  let ctaTokenClicks = 0;
  try {
    const ctaRow = db.prepare(`
      SELECT COUNT(*) as cnt
      FROM experience_continuation_tokens
      WHERE tenant_id = ? AND channel_source = 'WHATSAPP' AND redeemed_at IS NOT NULL
        ${numericExpId ? "AND experience_id = ?" : ""}
        ${isAllTime ? "" : "AND created_at >= ?"}
    `).get(...[numericTenantId, ...(numericExpId ? [numericExpId] : []), ...(isAllTime ? [] : [sinceIso])]);
    ctaTokenClicks = Number(ctaRow?.cnt || 0);
  } catch (_) {}

  let sessionStats = {
    total_launches: 0,
    demo_sessions: 0,
    completed_sessions: 0,
    expired_sessions: 0,
    active_in_progress: 0,
    human_handoffs: 0,
    returned_to_whatsapp: 0
  };
  try {
    sessionStats = db.prepare(`
      SELECT
        COUNT(*) as total_launches,
        SUM(CASE WHEN COALESCE(s.demo_mode, 0) = 1 THEN 1 ELSE 0 END) as demo_sessions,
        SUM(CASE WHEN COALESCE(s.demo_mode, 0) = 0 AND s.goal_status = 'COMPLETED' THEN 1 ELSE 0 END) as completed_sessions,
        SUM(CASE WHEN COALESCE(s.demo_mode, 0) = 0 AND s.status = 'EXPIRED' THEN 1 ELSE 0 END) as expired_sessions,
        SUM(CASE WHEN COALESCE(s.demo_mode, 0) = 0 AND s.status = 'ACTIVE' AND COALESCE(s.goal_status, 'PENDING') != 'COMPLETED' THEN 1 ELSE 0 END) as active_in_progress,
        SUM(CASE WHEN COALESCE(s.demo_mode, 0) = 0 AND s.channel_owner = 'HUMAN' THEN 1 ELSE 0 END) as human_handoffs,
        SUM(CASE WHEN COALESCE(s.demo_mode, 0) = 0 AND s.channel_owner = 'WHATSAPP' THEN 1 ELSE 0 END) as returned_to_whatsapp
      FROM inapp_sessions s
      LEFT JOIN inapp_experiences e ON e.id = s.experience_id
      WHERE (s.tenant_id = ? OR e.tenant_id = ?)
        AND COALESCE(s.delete_status, 0) = 0
        ${numericExpId ? "AND s.experience_id = ?" : ""}
        ${isAllTime ? "" : "AND (s.created_at IS NULL OR COALESCE(s.last_activity_at, s.created_at) >= ?)"}
    `).get(...[numericTenantId, numericTenantId, ...(numericExpId ? [numericExpId] : []), ...(isAllTime ? [] : [sinceIso])]) || sessionStats;
  } catch (err) {
    console.warn("[studioAnalytics] sessionStats query failed:", err.message);
  }

  let callbackHandoffs = 0;
  try {
    const callRow = db.prepare(`
      SELECT COUNT(*) as cnt
      FROM inapp_call_requests
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
        ${numericExpId ? "AND experience_id = ?" : ""}
        ${isAllTime ? "" : "AND created_at >= ?"}
    `).get(...[numericTenantId, ...(numericExpId ? [numericExpId] : []), ...(isAllTime ? [] : [sinceIso])]);
    callbackHandoffs = Number(callRow?.cnt || 0);
  } catch (_) {}

  // Reconcile virtual Inbox In-App threads so live sessions always reflect even if inapp_sessions tracking lagged
  let inboxInappLaunches = 0;
  if (!numericExpId) {
    try {
      const repRow = db.prepare(`
        SELECT COUNT(DISTINCT COALESCE(NULLIF(link_id, ''), from_phone)) as cnt
        FROM customer_replies
        WHERE tenant_id = ?
          AND (source IN ('IN_APP', 'INAPP_CHAT', 'SURVYA_INAPP_CONFIRMATION', 'CHAT_LINK') OR from_phone LIKE 'inapp_%')
          ${isAllTime ? "" : "AND received_at >= ?"}
      `).get(...(isAllTime ? [numericTenantId] : [numericTenantId, sinceIso]));
      inboxInappLaunches = Number(repRow?.cnt || 0);
    } catch (err) {
      console.warn("[studioAnalytics] inboxInappLaunches customer_replies query failed:", err.message);
    }
    try {
      const convRow = db.prepare(`
        SELECT COUNT(*) as cnt
        FROM conversations
        WHERE tenant_id = ? AND channel = 'IN_APP'
          ${isAllTime ? "" : "AND updated_at >= ?"}
      `).get(...(isAllTime ? [numericTenantId] : [numericTenantId, sinceIso]));
      inboxInappLaunches = Math.max(inboxInappLaunches, Number(convRow?.cnt || 0));
    } catch (_) {}
  }

  let goalsByType = [];
  try {
    goalsByType = db.prepare(`
      SELECT
        event_name,
        COUNT(*) as count,
        COALESCE(SUM(monetary_value), 0) as revenue
      FROM business_goal_outcomes
      WHERE tenant_id = ?
        ${numericExpId ? "AND experience_id = ?" : ""}
        ${isAllTime ? "" : "AND achieved_at >= ?"}
      GROUP BY event_name
      ORDER BY count DESC
    `).all(...[numericTenantId, ...(numericExpId ? [numericExpId] : []), ...(isAllTime ? [] : [sinceIso])]);
  } catch (err) {
    console.warn("[studioAnalytics] goalsByType query failed:", err.message);
  }

  // Reconcile In-App attributed goals and revenue cleanly (safe against empty/non-JSON metadata_json & supports both experienceId and experience_id)
  let txnRevenueRow = { completed_goals_from_txns: 0, txn_revenue: 0 };
  try {
    const validJsonExpExpr = `
      CASE WHEN (ut.metadata_json IS NOT NULL AND ut.metadata_json != '' AND JSON_VALID(ut.metadata_json) = 1)
        THEN COALESCE(JSON_EXTRACT(ut.metadata_json, '$.experience_id'), JSON_EXTRACT(ut.metadata_json, '$.experienceId'))
        ELSE NULL END
    `;
    const validJsonSessExpr = `
      CASE WHEN (ut.metadata_json IS NOT NULL AND ut.metadata_json != '' AND JSON_VALID(ut.metadata_json) = 1)
        THEN COALESCE(JSON_EXTRACT(ut.metadata_json, '$.inapp_session_id'), JSON_EXTRACT(ut.metadata_json, '$.session_id'))
        ELSE NULL END
    `;
    const validJsonEnqExpr = `
      CASE WHEN (ut.metadata_json IS NOT NULL AND ut.metadata_json != '' AND JSON_VALID(ut.metadata_json) = 1)
        THEN JSON_EXTRACT(ut.metadata_json, '$.enquiry_id')
        ELSE NULL END
    `;
    const srvValidJsonEnqExpr = `
      CASE WHEN (srv.metadata_json IS NOT NULL AND srv.metadata_json != '' AND JSON_VALID(srv.metadata_json) = 1)
        THEN JSON_EXTRACT(srv.metadata_json, '$.enquiry_id')
        ELSE NULL END
    `;

    txnRevenueRow = db.prepare(`
      SELECT
        COUNT(DISTINCT COALESCE(NULLIF(CAST(ut.inapp_session_id AS CHAR), ''), ut.reference_code)) as completed_goals_from_txns,
        COALESCE(SUM(COALESCE(ut.grand_total, 0)), 0) as txn_revenue
      FROM universal_transactions ut
      LEFT JOIN inapp_sessions s ON s.id = ut.inapp_session_id
      LEFT JOIN inapp_experiences ex ON ex.id = s.experience_id
      WHERE ut.tenant_id = ? AND COALESCE(ut.delete_status, 0) = 0
        AND (
          ${numericExpId
            ? `(s.experience_id = ? OR ${validJsonExpExpr} = ?)`
            : `(
                ut.source_channel = 'IN_APP'
                OR ut.inapp_session_id IS NOT NULL
                OR (${validJsonExpExpr}) IS NOT NULL
                OR (${validJsonSessExpr}) IS NOT NULL
                OR ut.reference_code LIKE 'SRV-%'
                OR ex.tenant_id = ?
              )`
          }
        )
        AND (s.id IS NULL OR (COALESCE(s.demo_mode, 0) = 0 AND COALESCE(s.delete_status, 0) = 0))
        AND COALESCE(ut.fulfillment_status, '') NOT IN ('CANCELLED')
        ${isAllTime ? "" : "AND ut.created_at >= ?"}
        AND NOT (
          ut.reference_code LIKE 'TXN-ENQ-%'
          AND EXISTS (
            SELECT 1 FROM universal_transactions srv
            WHERE srv.tenant_id = ut.tenant_id
              AND COALESCE(srv.delete_status, 0) = 0
              AND srv.id <> ut.id
              AND srv.reference_code NOT LIKE 'TXN-ENQ-%'
              AND (
                (ut.inapp_session_id IS NOT NULL AND srv.inapp_session_id = ut.inapp_session_id)
                OR ((${validJsonEnqExpr}) IS NOT NULL AND (${srvValidJsonEnqExpr}) = (${validJsonEnqExpr}))
                OR (
                  ut.customer_phone IS NOT NULL AND srv.customer_phone IS NOT NULL
                  AND RIGHT(ut.customer_phone, 10) = RIGHT(srv.customer_phone, 10)
                  AND SUBSTR(COALESCE(ut.service_date, ''), 1, 10) = SUBSTR(COALESCE(srv.service_date, ''), 1, 10)
                  AND ABS(COALESCE(ut.grand_total, 0) - COALESCE(srv.grand_total, 0)) < 0.01
                )
              )
          )
        )
    `).get(...[
      numericTenantId,
      ...(numericExpId ? [numericExpId, numericExpId] : [numericTenantId]),
      ...(isAllTime ? [] : [sinceIso])
    ]) || txnRevenueRow;
  } catch (err) {
    console.warn("[studioAnalytics] txnRevenueRow query failed:", err.message);
    try {
      txnRevenueRow = db.prepare(`
        SELECT
          COUNT(*) as completed_goals_from_txns,
          COALESCE(SUM(COALESCE(grand_total, 0)), 0) as txn_revenue
        FROM universal_transactions
        WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
          AND (source_channel = 'IN_APP' OR inapp_session_id IS NOT NULL OR reference_code LIKE 'SRV-%')
          AND COALESCE(fulfillment_status, '') NOT IN ('CANCELLED')
          ${isAllTime ? "" : "AND created_at >= ?"}
      `).get(...(isAllTime ? [numericTenantId] : [numericTenantId, sinceIso])) || txnRevenueRow;
    } catch (_) {}
  }

  // Reconcile confirmed IN_APP booking_enquiries & uninvoiced quotes if transaction creation lagged
  let enqInappRow = { inapp_enq_sessions: 0, completed_enq_goals: 0, enq_won_revenue: 0 };
  try {
    enqInappRow = db.prepare(`
      SELECT
        COUNT(DISTINCT COALESCE(NULLIF(e.flow_session_id, ''), CONCAT('enq_', e.id))) as inapp_enq_sessions,
        COUNT(DISTINCT CASE WHEN e.status IN ('CONFIRMED', 'WON') THEN COALESCE(NULLIF(e.flow_session_id, ''), CONCAT('enq_', e.id)) ELSE NULL END) as completed_enq_goals,
        COALESCE(SUM(
          CASE WHEN e.status IN ('CONFIRMED', 'WON')
            THEN COALESCE((SELECT q.total FROM quotes q WHERE q.enquiry_id = e.id ORDER BY q.id DESC LIMIT 1), 0)
            ELSE 0 END
        ), 0) as enq_won_revenue
      FROM booking_enquiries e
      WHERE e.tenant_id = ? AND COALESCE(e.delete_status, 0) = 0
        AND (e.flow_session_id LIKE 'inapp_%' OR e.notes LIKE '%In-App%' OR e.notes LIKE '%Survya%' OR e.notes LIKE '%[Ref: SRV-%')
        ${isAllTime ? "" : "AND e.created_at >= ?"}
    `).get(...(isAllTime ? [numericTenantId] : [numericTenantId, sinceIso])) || enqInappRow;
  } catch (err) {
    console.warn("[studioAnalytics] enqInappRow query failed:", err.message);
  }

  let emailSummary = [];
  try {
    emailSummary = db.prepare(`
      SELECT
        status,
        COUNT(*) as count
      FROM email_notification_logs
      WHERE tenant_id = ?
        AND created_at >= ?
      GROUP BY status
    `).all(numericTenantId, sinceIso);
  } catch (err) {
    console.warn("[studioAnalytics] emailSummary query failed:", err.message);
  }

  let perExperience = [];
  try {
    perExperience = db.prepare(`
      SELECT
        e.id, e.name, e.slug, e.domain_type, e.goal_type, e.status, e.published_version_number,
        (SELECT COUNT(*) FROM inapp_sessions s WHERE s.experience_id = e.id AND COALESCE(s.demo_mode, 0) = 0 AND COALESCE(s.delete_status, 0) = 0) as launches,
        GREATEST(
          (SELECT COUNT(*) FROM business_goal_outcomes b WHERE b.experience_id = e.id),
          (SELECT COUNT(*) FROM inapp_sessions s2 WHERE s2.experience_id = e.id AND COALESCE(s2.demo_mode, 0) = 0 AND s2.goal_status = 'COMPLETED' AND COALESCE(s2.delete_status, 0) = 0)
        ) as goals_completed,
        GREATEST(
          (SELECT COALESCE(SUM(b.monetary_value), 0) FROM business_goal_outcomes b WHERE b.experience_id = e.id),
          (
            SELECT COALESCE(SUM(ut.grand_total), 0)
            FROM universal_transactions ut
            LEFT JOIN inapp_sessions s3 ON CAST(s3.id AS CHAR) = CAST(ut.inapp_session_id AS CHAR)
            WHERE ut.tenant_id = e.tenant_id AND COALESCE(ut.delete_status, 0) = 0
              AND COALESCE(ut.fulfillment_status, '') NOT IN ('CANCELLED')
              AND COALESCE(ut.reference_code, '') NOT LIKE 'TXN-ENQ-%'
              AND (
                (s3.experience_id = e.id AND COALESCE(s3.demo_mode, 0) = 0 AND COALESCE(s3.delete_status, 0) = 0)
                OR (
                  ut.metadata_json IS NOT NULL AND ut.metadata_json != '' AND JSON_VALID(ut.metadata_json) = 1
                  AND COALESCE(JSON_EXTRACT(ut.metadata_json, '$.experience_id'), JSON_EXTRACT(ut.metadata_json, '$.experienceId')) = e.id
                )
              )
          )
        ) as total_value
      FROM inapp_experiences e
      WHERE e.tenant_id = ? AND COALESCE(e.delete_status, 0) = 0
      ORDER BY goals_completed DESC, launches DESC
      LIMIT 50
    `).all(numericTenantId);
  } catch (err) {
    console.warn("[studioAnalytics] perExperience query failed:", err.message);
  }

  const sessionLiveLaunches = Math.max(0, Number(sessionStats.total_launches || 0) - Number(sessionStats.demo_sessions || 0));
  const liveLaunches = Math.max(sessionLiveLaunches, Number(enqInappRow.inapp_enq_sessions || 0), inboxInappLaunches);
  const goalOutcomeCount = goalsByType.reduce((acc, g) => acc + Number(g.count || 0), 0);
  const completedCount = Math.max(
    Number(sessionStats.completed_sessions || 0),
    goalOutcomeCount,
    Number(txnRevenueRow.completed_goals_from_txns || 0),
    Number(enqInappRow.completed_enq_goals || 0)
  );
  const abandonedCount = Number(sessionStats.expired_sessions || 0);
  const conversionRate = liveLaunches > 0 ? Number(((completedCount / liveLaunches) * 100).toFixed(1)) : 0;
  const outcomeRevenue = goalsByType.reduce((acc, g) => acc + Number(g.revenue || 0), 0);
  const totalRevenue = Math.max(
    outcomeRevenue,
    Number(txnRevenueRow.txn_revenue || 0),
    Number(enqInappRow.enq_won_revenue || 0)
  );


  // Google Business Profile (Google Maps) end-to-end funnel & revenue metrics
  let gbpMetrics = {
    visits: 0,
    leads: 0,
    confirmedCount: 0,
    revenue: 0,
    conversionRatePercent: 0
  };
  try {
    const visitRow = db.prepare(`
      SELECT COUNT(*) as cnt
      FROM inapp_visit_events
      WHERE tenant_id = ? AND utm_source = 'google_maps'
        ${numericExpId ? "AND experience_id = ?" : ""}
        ${isAllTime ? "" : "AND created_at >= ?"}
    `).get(...[numericTenantId, ...(numericExpId ? [numericExpId] : []), ...(isAllTime ? [] : [sinceIso])]);

    const sessGbpRow = db.prepare(`
      SELECT COUNT(*) as cnt
      FROM inapp_sessions s
      WHERE s.tenant_id = ? AND s.utm_source = 'google_maps' AND COALESCE(s.demo_mode, 0) = 0 AND COALESCE(s.delete_status, 0) = 0
        ${numericExpId ? "AND s.experience_id = ?" : ""}
        ${isAllTime ? "" : "AND s.created_at >= ?"}
    `).get(...[numericTenantId, ...(numericExpId ? [numericExpId] : []), ...(isAllTime ? [] : [sinceIso])]);

    const gbpContactsRow = numericExpId
      ? { cnt: 0 }
      : db.prepare(`
          SELECT COUNT(*) as cnt
          FROM contacts
          WHERE tenant_id = ? AND utm_source = 'google_maps'
            ${isAllTime ? "" : "AND created_at >= ?"}
        `).get(...[numericTenantId, ...(isAllTime ? [] : [sinceIso])]);

    const gbpEnqRow = db.prepare(`
      SELECT COUNT(*) as cnt
      FROM booking_enquiries
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0 AND utm_source = 'google_maps'
        ${isAllTime ? "" : "AND created_at >= ?"}
    `).get(...[numericTenantId, ...(isAllTime ? [] : [sinceIso])]);

    const gbpTxnRow = db.prepare(`
      SELECT
        COUNT(*) as confirmed_cnt,
        COALESCE(SUM(COALESCE(ut.grand_total, 0)), 0) as gbp_revenue
      FROM universal_transactions ut
      LEFT JOIN inapp_sessions s ON s.id = ut.inapp_session_id
      WHERE ut.tenant_id = ? AND COALESCE(ut.delete_status, 0) = 0
        AND COALESCE(ut.fulfillment_status, '') NOT IN ('CANCELLED')
        AND COALESCE(ut.reference_code, '') NOT LIKE 'TXN-ENQ-%'
        AND (
          ut.utm_source = 'google_maps'
          OR (
            ut.attribution_json IS NOT NULL AND ut.attribution_json != '' AND JSON_VALID(ut.attribution_json) = 1
            AND JSON_UNQUOTE(JSON_EXTRACT(ut.attribution_json, '$.utm_source')) = 'google_maps'
          )
          OR s.utm_source = 'google_maps'
        )
        ${numericExpId ? "AND s.experience_id = ?" : ""}
        ${isAllTime ? "" : "AND ut.created_at >= ?"}
    `).get(...[numericTenantId, ...(numericExpId ? [numericExpId] : []), ...(isAllTime ? [] : [sinceIso])]);

    const visits = Math.max(Number(visitRow?.cnt || 0), Number(sessGbpRow?.cnt || 0));
    const leads = Math.max(Number(gbpContactsRow?.cnt || 0), Number(gbpEnqRow?.cnt || 0));
    const confirmedCount = Number(gbpTxnRow?.confirmed_cnt || 0);
    const revenue = Number(gbpTxnRow?.gbp_revenue || 0);
    const convDenominator = visits > 0 ? visits : leads;
    const convRate = convDenominator > 0 ? Number(((confirmedCount / convDenominator) * 100).toFixed(1)) : 0;

    gbpMetrics = {
      visits,
      leads,
      confirmedCount,
      revenue,
      conversionRatePercent: convRate
    };
  } catch (gbpErr) {
    console.warn("[studioAnalytics] gbpMetrics query failed:", gbpErr.message);
  }


  return {
    windowDays: safeDays,
    funnel: {
      waLinkClicks: Number(linksSummary.total_clicks || 0) + ctaTokenClicks,
      waConversationsStarted: Number(linksSummary.initiated_conversations || 0),
      chatLaunches: liveLaunches,
      demoSessionsExcluded: Number(sessionStats.demo_sessions || 0),
      activeInProgress: Number(sessionStats.active_in_progress || 0),
      abandonedSessions: abandonedCount,
      goalsCompleted: completedCount,
      conversionRatePercent: conversionRate,
      humanHandoffs: Math.max(Number(sessionStats.human_handoffs || 0), callbackHandoffs),
      returnedToWhatsapp: Number(sessionStats.returned_to_whatsapp || 0),
      totalAttributedRevenue: totalRevenue
    },
    gbpMetrics,
    goalsBreakdown: goalsByType,
    emailDeliverability: emailSummary,
    experiencesBreakdown: perExperience
  };
}

export {
  getStudioAnalytics
};

export default {
  getStudioAnalytics
};