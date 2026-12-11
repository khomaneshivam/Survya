import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardBody, Button, Badge, DataTable, uiToast } from '../ui';
import { getAuthHeaders } from '../../utils/apiAuth';
import { BarChart3, ShieldCheck, History, RotateCcw, CheckCircle2 } from 'lucide-react';
import GbpGrowthKitCard from './GbpGrowthKitCard';

export default function AnalyticsGovernanceTab({ token, experiences = [], onRefreshExperiences, toast }) {
  const [analytics, setAnalytics] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [selectedExpId, setSelectedExpId] = useState(experiences[0]?.id ? String(experiences[0].id) : '');
  const [analyticsExpFilter, setAnalyticsExpFilter] = useState('ALL');
  const [analyticsWindow, setAnalyticsWindow] = useState('all'); // '30' | '90' | 'all'
  const [versions, setVersions] = useState([]);
  const [validation, setValidation] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!selectedExpId && experiences.length > 0 && experiences[0]?.id) {
      setSelectedExpId(String(experiences[0].id));
    }
  }, [experiences, selectedExpId]);

  const [loadError, setLoadError] = useState(null);

  const loadAnalyticsAndAudit = useCallback(async () => {
    try {
      setLoadError(null);
      const q = new URLSearchParams({ days: analyticsWindow });
      if (analyticsExpFilter !== 'ALL') {
        q.set('experienceId', analyticsExpFilter);
      }
      const [anRes, auRes] = await Promise.all([
        fetch(`/api/v1/studio/analytics?${q.toString()}`, { headers: getAuthHeaders(token) }),
        fetch('/api/v1/studio/audit-logs?limit=30', { headers: getAuthHeaders(token) })
      ]);
      const anData = await anRes.json();
      if (anRes.ok && anData.success) {
        setAnalytics(anData.data);
      } else {
        setLoadError(anData?.message || 'Unable to load Studio analytics metrics.');
      }
      const auData = await auRes.json();
      if (auRes.ok && auData.success) setAuditLogs(auData.data || []);
    } catch (err) {
      setLoadError(err?.message || 'Network error while loading Studio analytics.');
    }
  }, [token, analyticsWindow, analyticsExpFilter]);

  const loadVersions = useCallback(async (expId) => {
    if (!expId) return;
    try {
      const res = await fetch(`/api/v1/studio/experiences/${expId}/versions`, { headers: getAuthHeaders(token) });
      const data = await res.json();
      if (data.success) setVersions(data.data || []);
    } catch (_) {}
  }, [token]);

  useEffect(() => {
    loadAnalyticsAndAudit();
  }, [loadAnalyticsAndAudit]);

  useEffect(() => {
    if (selectedExpId) loadVersions(selectedExpId);
  }, [selectedExpId, loadVersions]);

  const handleValidate = async () => {
    if (!selectedExpId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/studio/experiences/${selectedExpId}/validate`, { headers: getAuthHeaders(token) });
      const data = await res.json();
      if (data.success) setValidation(data.data);
    } finally {
      setBusy(false);
    }
  };

  const handlePublish = async () => {
    if (!selectedExpId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/studio/experiences/${selectedExpId}/publish`, {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ changelog: 'Studio version publish' })
      });
      const data = await res.json();
      if (data.success) {
        if (toast) toast(`Published v${data.data.versionNumber} cleanly!`);
        loadVersions(selectedExpId);
        loadAnalyticsAndAudit();
        if (onRefreshExperiences) onRefreshExperiences();
      } else {
        uiToast(data.message || 'Publish blocked', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (versionNumber) => {
    if (!selectedExpId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/studio/experiences/${selectedExpId}/rollback`, {
        method: 'POST',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ versionNumber })
      });
      const data = await res.json();
      if (data.success) {
        if (toast) toast(`Rolled back cleanly to v${versionNumber}`);
        loadVersions(selectedExpId);
        loadAnalyticsAndAudit();
        if (onRefreshExperiences) onRefreshExperiences();
      } else {
        uiToast(data.message || 'Rollback failed', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const f = analytics?.funnel || {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {loadError && (
        <div style={{ padding: '10px 14px', borderRadius: '10px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: '13px', fontWeight: 600 }}>
          {loadError}
        </div>
      )}
      {/* Analytics Scope Controls */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {[
            { id: '30', label: 'Last 30d' },
            { id: '90', label: 'Last 90d' },
            { id: 'all', label: 'All Time' }
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setAnalyticsWindow(opt.id)}
              className={`filter-chip ${analyticsWindow === opt.id ? 'active' : ''}`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {experiences.length > 0 && (
          <select
            value={analyticsExpFilter}
            onChange={(e) => setAnalyticsExpFilter(e.target.value)}
            aria-label="Filter analytics by experience"
            style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '12.5px', background: '#FFFFFF' }}
          >
            <option value="ALL">All Experiences ({experiences.length})</option>
            {experiences.map((exp) => (
              <option key={exp.id} value={String(exp.id)}>{exp.name}</option>
            ))}
          </select>
        )}
      </div>

      {/* Live Funnel KPI Grid */}
      <div className="sarvya-grid-6">
        <Stat label="WA Link Clicks" value={f.waLinkClicks ?? 0} />
        <Stat label="Chat Launches (Live)" value={f.chatLaunches ?? 0} />
        <Stat label="Goals Completed" value={f.goalsCompleted ?? 0} />
        <Stat label="Conversion Rate" value={`${f.conversionRatePercent ?? 0}%`} />
        <Stat label="Human Handoffs" value={f.humanHandoffs ?? 0} />
        <Stat label="Revenue Attributed" value={`₹${Number(f.totalAttributedRevenue || 0).toLocaleString('en-IN')}`} />
      </div>

      {/* Google Business Profile (GBP) Growth Kit & Metrics */}
      <GbpGrowthKitCard
        token={token}
        experienceId={analyticsExpFilter !== 'ALL' ? analyticsExpFilter : (experiences[0]?.id || null)}
        gbpMetrics={analytics?.gbpMetrics || { visits: 0, leads: 0, confirmedCount: 0, revenue: 0 }}
        onSaved={loadAnalyticsAndAudit}
      />

      {/* Versioning, Validation & Safe Rollback */}
      <Card>
        <CardBody style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ShieldCheck size={16} color="#2F5219" /> Experience Publishing & Version Rollback
            </h3>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                value={selectedExpId}
                onChange={(e) => setSelectedExpId(e.target.value)}
                style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid #CBD5E1', fontSize: '13px' }}
              >
                {experiences.map((e) => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </select>
              <Button variant="secondary" disabled={busy || !selectedExpId} onClick={handleValidate}>Validate</Button>
              <Button variant="primary" disabled={busy || !selectedExpId} onClick={handlePublish}>Publish Version</Button>
            </div>
          </div>

          {validation && (
            <div style={{ padding: '10px 12px', borderRadius: '8px', background: validation.valid ? '#F0FDF4' : '#FEF2F2', border: `1px solid ${validation.valid ? '#BBF7D0' : '#FECACA'}`, fontSize: '13px' }}>
              <strong>{validation.valid ? 'Validation Passed' : 'Validation Issues Detected'}</strong> ({validation.stepsChecked} steps checked)
              {validation.errors?.length > 0 && <div style={{ color: '#991B1B', marginTop: '4px' }}>Errors: {validation.errors.join(' · ')}</div>}
              {validation.warnings?.length > 0 && <div style={{ color: '#92400E', marginTop: '4px' }}>Warnings: {validation.warnings.join(' · ')}</div>}
            </div>
          )}

          <DataTable
            density="compact"
            data={versions}
            columns={[
              { key: 'version_number', header: 'Version', render: (v) => <strong>v{v}</strong> },
              { key: 'status', header: 'Status', render: (v) => <Badge variant={v === 'PUBLISHED' ? 'success' : 'secondary'}>{v}</Badge> },
              { key: 'changelog', header: 'Changelog' },
              { key: 'published_by', header: 'Published By', render: (v) => v || '—' },
              {
                key: 'actions',
                header: 'Action',
                render: (_, v) => (
                  v.status === 'PUBLISHED' ? (
                    <span style={{ color: '#15803D', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <CheckCircle2 size={13} /> Active
                    </span>
                  ) : (
                    <Button variant="secondary" disabled={busy} onClick={() => handleRollback(v.version_number)}>
                      <RotateCcw size={12} /> Rollback
                    </Button>
                  )
                )
              }
            ]}
            emptyTitle="No immutable versions published yet."
          />
        </CardBody>
      </Card>

      {/* Studio Audit Log */}
      <Card>
        <CardBody>
          <h3 style={{ margin: '0 0 10px 0', fontSize: '15px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
            <History size={16} color="#2F5219" /> Governance Audit Log
          </h3>
          <DataTable
            density="compact"
            data={auditLogs}
            columns={[
              { key: 'action', header: 'Action', render: (v) => <strong>{v}</strong> },
              { key: 'actor_email', header: 'Actor', render: (v, a) => v || a.actor_id },
              { key: 'experience_id', header: 'Experience ID', render: (v) => v || '—' },
              { key: 'created_at', header: 'Timestamp', render: (v) => <span style={{ color: '#64748B' }}>{v}</span> }
            ]}
            emptyTitle="No audit entries yet."
          />
        </CardBody>
      </Card>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <Card>
      <CardBody style={{ padding: '12px 14px' }}>
        <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B' }}>{label}</div>
        <div style={{ fontSize: '21px', fontWeight: 800, color: '#0F172A', marginTop: '4px' }}>{value}</div>
      </CardBody>
    </Card>
  );
}
