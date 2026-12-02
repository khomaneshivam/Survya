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
        SUM(CASE WHEN COALESCE(demo_mode, 0) = 1 THEN 1 ELSE 0 END) as demo_sessions,
        SUM(CASE WHEN COALESCE(demo_mode, 0) = 0 AND goal_status = 'COMPLETED' THEN 1 ELSE 0 END) as completed_sessions,
        SUM(CASE WHEN COALESCE(demo_mode, 0) = 0 AND status = 'EXPIRED' THEN 1 ELSE 0 END) as expired_sessions,
        SUM(CASE WHEN COALESCE(demo_mode, 0) = 0 AND status = 'ACTIVE' AND COALESCE(goal_status, 'PENDING') != 'COMPLETED' THEN 1 ELSE 0 END) as active_in_progress,
        SUM(CASE WHEN COALESCE(demo_mode, 0) = 0 AND channel_owner = 'HUMAN' THEN 1 ELSE 0 END) as human_handoffs,
        SUM(CASE WHEN COALESCE(demo_mode, 0) = 0 AND channel_owner = 'WHATSAPP' THEN 1 ELSE 0 END) as returned_to_whatsapp
      FROM inapp_sessions
      WHERE tenant_id = ? AND COALESCE(delete_status, 0) = 0
        AND (
          created_at IS NULL
          OR COALESCE(last_activity_at, created_at) >= DATE_SUB(NOW(), INTERVAL ? DAY)
        )
    `).get(numericTenantId, safeDays) || sessionStats;
  } catch (err) {
    console.warn("[studioAnalytics] sessionStats query failed:", err.message);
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
        AND achieved_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
      GROUP BY event_name
      ORDER BY count DESC
    `).all(numericTenantId, safeDays);
  } catch (err) {
    console.warn("[studioAnalytics] goalsByType query failed:", err.message);
  }

  // Reconcile In-App attributed goals and revenue across both session-linked and IN_APP universal_transactions
  let txnRevenueRow = { completed_goals_from_txns: 0, txn_revenue: 0 };
  try {
    txnRevenueRow = db.prepare(`
      SELECT
        COUNT(DISTINCT COALESCE(NULLIF(CAST(ut.inapp_session_id AS CHAR), ''), ut.reference_code)) as completed_goals_from_txns,
        COALESCE(SUM(COALESCE(ut.grand_total, 0)), 0) as txn_revenue
      FROM universal_transactions ut
      LEFT JOIN inapp_sessions s ON CAST(s.id AS CHAR) = CAST(ut.inapp_session_id AS CHAR)
      WHERE ut.tenant_id = ? AND COALESCE(ut.delete_status, 0) = 0
        AND (
          ut.source_channel = 'IN_APP'
          OR (ut.inapp_session_id IS NOT NULL AND CAST(ut.inapp_session_id AS CHAR) <> '')
        )
        AND (s.id IS NULL OR (s.tenant_id = ? AND COALESCE(s.demo_mode, 0) = 0 AND COALESCE(s.delete_status, 0) = 0))
        AND COALESCE(ut.fulfillment_status, '') NOT IN ('CANCELLED')
        AND COALESCE(ut.reference_code, '') NOT LIKE 'TXN-ENQ-%'
        AND ut.created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)
    `).get(numericTenantId, numericTenantId, safeDays) || txnRevenueRow;
  } catch (err) {
    console.warn("[studioAnalytics] txnRevenueRow query failed:", err.message);
  }

  // Reconcile confirmed IN_APP booking_enquiries & virtual inapp_<id> launches if session tracking lagged
  let enqInappRow = { inapp_enq_sessions: 0, completed_enq_goals: 0 };
  try {
    enqInappRow = db.prepare(`
      SELECT
        COUNT(DISTINCT e.flow_session_id) as inapp_enq_sessions,
        COUNT(DISTINCT CASE WHEN e.status IN ('CONFIRMED', 'WON') THEN COALESCE(NULLIF(e.flow_session_id, ''), CONCAT('enq_', e.id)) ELSE NULL END) as completed_enq_goals
      FROM booking_enquiries e
      WHERE e.tenant_id = ? AND COALESCE(e.delete_status, 0) = 0
        AND e.flow_session_id LIKE 'inapp_%'
        AND e.created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)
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
  const liveLaunches = Math.max(sessionLiveLaunches, Number(enqInappRow.inapp_enq_sessions || 0));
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
      waLinkClicks: Number(linksSummary.total_clicks || 0),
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
