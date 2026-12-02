const { db } = require("../../config/database");

/**
 * Computes tenant-isolated Studio Performance & Conversion Funnel Analytics
 * strictly from persisted SQL data (no mock numbers).
 */
function getStudioAnalytics(tenantId = 1, { days = 30 } = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const safeDays = Math.max(1, Math.min(365, Number(days) || 30));

  let linksSummary = { total_links: 0, total_clicks: 0, initiated_conversations: 0 };
  try {
    linksSummary = db.prepare(`
      SELECT
        COUNT(*) as total_links,
        COALESCE(SUM(clicks_count), 0) as total_clicks,
        COALESCE(SUM(conversations_count), 0) as initiated_conversations
      FROM chat_links
      WHERE tenant_id = ?
    `).get(numericTenantId) || linksSummary;
  } catch (err) {
    console.warn("[studioAnalytics] linksSummary query failed:", err.message);
  }

  let ctaTokenClicks = 0;
  try {
    const ctaRow = db.prepare(`
      SELECT COUNT(*) as cnt
      FROM experience_continuation_tokens
      WHERE tenant_id = ? AND channel_source = 'WHATSAPP' AND redeemed_at IS NOT NULL
        AND created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL (? + 1) DAY)
    `).get(numericTenantId, safeDays);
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
        AND (
          s.created_at IS NULL
          OR COALESCE(s.last_activity_at, s.created_at) >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL (? + 1) DAY)
        )
    `).get(numericTenantId, numericTenantId, safeDays) || sessionStats;
  } catch (err) {
    console.warn("[studioAnalytics] sessionStats query failed:", err.message);
  }

  // Reconcile virtual Inbox In-App threads (+inapp_27 / source = 'IN_APP') so live sessions always reflect
  let inboxInappLaunches = 0;
  try {
    const convRow = db.prepare(`
      SELECT COUNT(*) as cnt
      FROM conversations
      WHERE tenant_id = ? AND channel = 'IN_APP'
        AND updated_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL (? + 1) DAY)
    `).get(numericTenantId, safeDays);
    const repRow = db.prepare(`
      SELECT COUNT(DISTINCT from_phone) as cnt
      FROM customer_replies
      WHERE tenant_id = ? AND (source = 'IN_APP' OR from_phone LIKE 'inapp_%')
        AND received_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL (? + 1) DAY)
    `).get(numericTenantId, safeDays);
    inboxInappLaunches = Math.max(Number(convRow?.cnt || 0), Number(repRow?.cnt || 0));
  } catch (err) {
    console.warn("[studioAnalytics] inboxInappLaunches query failed:", err.message);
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
        AND achieved_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL (? + 1) DAY)
      GROUP BY event_name
      ORDER BY count DESC
    `).all(numericTenantId, safeDays);
  } catch (err) {
    console.warn("[studioAnalytics] goalsByType query failed:", err.message);
  }

  // Reconcile In-App attributed goals and revenue across linked sessions, metadata, IN_APP channel, and IN_APP enquiries (deduped)
  let txnRevenueRow = { completed_goals_from_txns: 0, txn_revenue: 0 };
  try {
    txnRevenueRow = db.prepare(`
      SELECT
        COUNT(DISTINCT COALESCE(NULLIF(CAST(ut.inapp_session_id AS CHAR), ''), NULLIF(be.flow_session_id, ''), ut.reference_code)) as completed_goals_from_txns,
        COALESCE(SUM(COALESCE(ut.grand_total, 0)), 0) as txn_revenue
      FROM universal_transactions ut
      LEFT JOIN inapp_sessions s ON s.id = ut.inapp_session_id
      LEFT JOIN inapp_experiences ex ON ex.id = s.experience_id
      LEFT JOIN booking_enquiries be ON be.tenant_id = ut.tenant_id AND COALESCE(be.delete_status, 0) = 0 AND (
        CONCAT('TXN-ENQ-', be.id) = ut.reference_code
        OR JSON_EXTRACT(ut.metadata_json, '$.enquiry_id') = be.id
        OR (be.notes IS NOT NULL AND be.notes LIKE CONCAT('%[Ref: ', ut.reference_code, ']%'))
      )
      WHERE ut.tenant_id = ? AND COALESCE(ut.delete_status, 0) = 0
        AND (
          ut.source_channel = 'IN_APP'
          OR ut.inapp_session_id IS NOT NULL
          OR JSON_EXTRACT(ut.metadata_json, '$.experience_id') IS NOT NULL
          OR JSON_EXTRACT(ut.metadata_json, '$.inapp_session_id') IS NOT NULL
          OR JSON_EXTRACT(ut.metadata_json, '$.session_id') IS NOT NULL
          OR (be.id IS NOT NULL AND (be.flow_session_id LIKE 'inapp_%' OR be.notes LIKE '%In-App%'))
          OR ex.tenant_id = ?
        )
        AND (s.id IS NULL OR (COALESCE(s.demo_mode, 0) = 0 AND COALESCE(s.delete_status, 0) = 0))
        AND COALESCE(ut.fulfillment_status, '') NOT IN ('CANCELLED')
        AND ut.created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL (? + 1) DAY)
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
                OR (JSON_EXTRACT(ut.metadata_json, '$.enquiry_id') IS NOT NULL AND JSON_EXTRACT(srv.metadata_json, '$.enquiry_id') = JSON_EXTRACT(ut.metadata_json, '$.enquiry_id'))
                OR (
                  ut.customer_phone IS NOT NULL AND srv.customer_phone IS NOT NULL
                  AND RIGHT(ut.customer_phone, 10) = RIGHT(srv.customer_phone, 10)
                  AND SUBSTR(COALESCE(ut.service_date, ''), 1, 10) = SUBSTR(COALESCE(srv.service_date, ''), 1, 10)
                  AND ABS(COALESCE(ut.grand_total, 0) - COALESCE(srv.grand_total, 0)) < 0.01
                )
              )
          )
        )
    `).get(numericTenantId, numericTenantId, safeDays) || txnRevenueRow;
  } catch (err) {
    console.warn("[studioAnalytics] txnRevenueRow query failed:", err.message);
  }

  // Reconcile confirmed IN_APP booking_enquiries & virtual inapp_<id> launches if session tracking lagged
  let enqInappRow = { inapp_enq_sessions: 0, completed_enq_goals: 0 };
  try {
    enqInappRow = db.prepare(`
      SELECT
        COUNT(DISTINCT COALESCE(NULLIF(e.flow_session_id, ''), CONCAT('enq_', e.id))) as inapp_enq_sessions,
        COUNT(DISTINCT CASE WHEN e.status IN ('CONFIRMED', 'WON') THEN COALESCE(NULLIF(e.flow_session_id, ''), CONCAT('enq_', e.id)) ELSE NULL END) as completed_enq_goals
      FROM booking_enquiries e
      WHERE e.tenant_id = ? AND COALESCE(e.delete_status, 0) = 0
        AND (e.flow_session_id LIKE 'inapp_%' OR e.notes LIKE '%In-App%')
        AND e.created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL (? + 1) DAY)
    `).get(numericTenantId, safeDays) || enqInappRow;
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
        AND created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)
      GROUP BY status
    `).all(numericTenantId, safeDays);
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
                OR JSON_EXTRACT(ut.metadata_json, '$.experience_id') = e.id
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
  const totalRevenue = Math.max(outcomeRevenue, Number(txnRevenueRow.txn_revenue || 0));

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
      humanHandoffs: Number(sessionStats.human_handoffs || 0),
      returnedToWhatsapp: Number(sessionStats.returned_to_whatsapp || 0),
      totalAttributedRevenue: totalRevenue
    },
    goalsBreakdown: goalsByType,
    emailDeliverability: emailSummary,
    experiencesBreakdown: perExperience
  };
}

module.exports = {
  getStudioAnalytics
};
