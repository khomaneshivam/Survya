import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import apiClient from '../utils/apiClient';
import { queryKeys } from '../state/queryKeys';
import { Can } from '../components/auth/Can';
import {
  PageHeader,
  KpiCard,
  Card,
  CardHeader,
  CardBody,
  DataTable,
  Badge,
  Button,
  FilterBar,
  PastelBarChart,
  PastelBreakdownCard
} from '../components/ui';
import {
  Send,
  CheckCircle2,
  Eye,
  CalendarRange,
  BedDouble,
  RefreshCw,
  ArrowUpRight,
  Users,
  Calendar,
  MapPin
} from 'lucide-react';
import { formatIndianDate } from '../utils/indianTime';

export default function DashboardPage({ setActiveTab }) {
  const { user, primaryDomain } = useAuth();
  const tenantId = user?.tenant_id || 1;
  const isHospitality = !primaryDomain || primaryDomain === 'HOSPITALITY';
  const [dateWindow, setDateWindow] = useState('30d'); // '7d' | '30d' | 'all'

  const { data: dashData, isLoading: loading, refetch: loadDashboardData, dataUpdatedAt } = useQuery({
    queryKey: queryKeys.dashboard(tenantId, { dateWindow }),
    queryFn: async () => {
      const params = {};
      if (dateWindow !== 'all') {
        const days = dateWindow === '7d' ? 7 : 30;
        params.dateFrom = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
        params.dateTo = new Date().toISOString().slice(0, 10);
      }
      const [overData, campData, resortData] = await Promise.all([
        apiClient.get('/api/reports/overview').catch(() => null),
        apiClient.get('/api/campaigns').catch(() => null),
        apiClient.get('/api/v1/dashboard/summary', { params }).catch(() => null)
      ]);
      const formattedCampaigns = Array.isArray(campData?.data)
        ? campData.data.map((item) => ({
            id: item.id,
            name: item.name,
            template: item.template_name || item.template || 'Template',
            created_at: item.created_at,
            status: item.status || 'COMPLETED',
            recipients: item.valid_contacts || item.total_contacts || 0,
            delivered: item.sent_count || 0,
            failed: item.failed_count || 0
          }))
        : [];
      return {
        overview: overData?.success ? overData.data : null,
        resortSummary: resortData?.success ? resortData.data : null,
        campaigns: formattedCampaigns,
        loadFailed: !overData?.success || !campData?.success
      };
    },
    staleTime: 30_000
  });

  const overview = dashData?.overview || null;
  const resortSummary = dashData?.resortSummary || null;
  const campaigns = dashData?.campaigns || [];
  const referenceTs = dataUpdatedAt || Date.now();

  const filteredCampaigns = useMemo(() => {
    if (dateWindow === 'all') return campaigns;
    const days = dateWindow === '7d' ? 7 : 30;
    const cutoff = referenceTs - days * 24 * 60 * 60 * 1000;
    return campaigns.filter((c) => {
      if (!c.created_at) return true;
      const t = new Date(c.created_at).getTime();
      return Number.isNaN(t) || t >= cutoff;
    });
  }, [campaigns, dateWindow, referenceTs]);

  const chartData = useMemo(() => {
    return filteredCampaigns.slice(0, 8).reverse().map((c) => ({
      label: c.name.length > 12 ? `${c.name.slice(0, 11)}…` : c.name,
      delivered: c.delivered || 0,
      failed: c.failed || 0
    }));
  }, [filteredCampaigns]);

  const totalRecipients = overview?.totalRecipients || 0;
  const totalDelivered = overview?.totalDelivered || 0;
  const totalRead = overview?.totalRead || 0;
  const deliveryRate = totalRecipients > 0 ? ((totalDelivered / totalRecipients) * 100).toFixed(1) : '0.0';
  const readRate = totalDelivered > 0 ? ((totalRead / totalDelivered) * 100).toFixed(1) : '0.0';

  const wonTotalCount = resortSummary?.counts?.WON_COMBINED ?? ((resortSummary?.counts?.WON || 0) + (resortSummary?.counts?.CONFIRMED || 0));
  const openPipelineCount = resortSummary?.counts?.OPEN_PIPELINE
    ?? ((resortSummary?.counts?.NEW || 0) + (resortSummary?.counts?.QUALIFIED || 0) + (resortSummary?.counts?.QUOTED || 0));

  const pipelineBreakdown = resortSummary
    ? [
        { label: 'New Enquiries', value: resortSummary.counts?.NEW || 0, color: '#B0DBF6' },
        { label: 'Qualified', value: resortSummary.counts?.QUALIFIED || 0, color: '#93C5FD' },
        { label: 'Quoted', value: resortSummary.counts?.QUOTED || 0, color: '#EFB0F6' },
        { label: 'Confirmed Won', value: wonTotalCount, color: '#C3D1AC' },
        { label: 'Closed Lost', value: resortSummary.counts?.LOST || 0, color: '#FDB1AF' }
      ]
    : [];

  return (
    <div className="app-content-container" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <PageHeader
        eyebrow="Workspace"
        title="Workspace overview"
        description="Track messages, follow up on leads, and review business activity."
        actions={
          <>
            <Button variant="secondary" onClick={() => loadDashboardData()} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'spin-slow' : ''} />
              Refresh
            </Button>
            <Can action="read" resource="inbox">
              <Button variant="secondary" onClick={() => setActiveTab('inbox')}>
                Open inbox
              </Button>
            </Can>
            <Can action="read" resource="enquiry">
              <Button variant="secondary" onClick={() => setActiveTab('enquiries')}>
                <Users size={14} />
                Open CRM
              </Button>
            </Can>
            <Can action="create" resource="campaign">
              <Button variant="primary" onClick={() => setActiveTab('broadcast')}>
                <Send size={14} />
                Campaigns
              </Button>
            </Can>
          </>
        }
      />
      {!loading && dashData?.loadFailed && (
        <p role="status" className="overview-warning">
          Some metrics couldn’t load. Select Refresh to try again.
        </p>
      )}

      {/* Filter Bar with Date Range Selector */}
      <FilterBar
        left={
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginInlineEnd: '4px' }}>
              Campaign date range:
            </span>
            {[
              { id: '7d', label: 'Last 7 days' },
              { id: '30d', label: 'Last 30 days' },
              { id: 'all', label: 'All time' }
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`filter-chip ${dateWindow === opt.id ? 'active' : ''}`}
                aria-pressed={dateWindow === opt.id}
                onClick={() => setDateWindow(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        }
        right={
          <Button variant="ghost" size="sm" onClick={() => setActiveTab('reports')}>
            View full Insights
            <ArrowUpRight size={13} />
          </Button>
        }
      />

      {/* Primary KPI Row */}
      <div className="sarvya-kpi-grid">
        <KpiCard
          label="Messages Delivered"
          value={totalDelivered.toLocaleString('en-IN')}
          meta={`${deliveryRate}% of ${totalRecipients.toLocaleString('en-IN')} targeted`}
          icon={CheckCircle2}
          accentTone="green"
          onClick={() => setActiveTab('reports')}
        />
        <KpiCard
          label="Customer Read Rate"
          value={`${readRate}%`}
          meta={`${totalRead.toLocaleString('en-IN')} read receipts recorded`}
          icon={Eye}
          accentTone="blue"
          onClick={() => setActiveTab('reports')}
        />
        <KpiCard
          label="Active CRM Enquiries"
          value={openPipelineCount.toLocaleString('en-IN')}
          meta={`${resortSummary?.counts?.NEW || 0} new • ${resortSummary?.counts?.QUOTED || 0} quoted (${resortSummary?.counts?.TOTAL || 0} total)`}
          icon={CalendarRange}
          accentTone="purple"
          onClick={() => setActiveTab('enquiries')}
        />
        <KpiCard
          label="Confirmed Revenue"
          value={`₹${(resortSummary?.financial?.won_revenue || 0).toLocaleString('en-IN')}`}
          meta={`${resortSummary?.conversion_rate || 0}% win rate • ${wonTotalCount} won`}
          icon={BedDouble}
          accentTone="green"
          onClick={() => setActiveTab('enquiries')}
        />
      </div>

      {/* Google Maps (GBP) Revenue & Funnel Strip */}
      <Card>
        <CardBody style={{ padding: '14px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}>
              <MapPin size={15} color="#1D4ED8" />
              <span>Google Maps (GBP)</span>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setActiveTab('inapp_studio')}>
              GBP Setup Kit <ArrowUpRight size={13} />
            </Button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
            <div style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#F8FAFC' }}>
              <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B' }}>GBP Visits</div>
              <div style={{ fontSize: '19px', fontWeight: 800, color: '#0F172A' }}>{(resortSummary?.gbp_metrics?.visits ?? 0).toLocaleString('en-IN')}</div>
            </div>
            <div style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#F8FAFC' }}>
              <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B' }}>GBP Leads</div>
              <div style={{ fontSize: '19px', fontWeight: 800, color: '#0F172A' }}>{(resortSummary?.gbp_metrics?.leads ?? 0).toLocaleString('en-IN')}</div>
            </div>
            <div style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #E2E8F0', background: '#F8FAFC' }}>
              <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748B' }}>Confirmed</div>
              <div style={{ fontSize: '19px', fontWeight: 800, color: '#0F172A' }}>{(resortSummary?.gbp_metrics?.confirmed_count ?? 0).toLocaleString('en-IN')}</div>
            </div>
            <div style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #BBF7D0', background: '#F0FDF4' }}>
              <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#166534' }}>GBP Revenue</div>
              <div style={{ fontSize: '19px', fontWeight: 800, color: '#14532D' }}>
                ₹{Number(resortSummary?.gbp_metrics?.revenue || 0).toLocaleString('en-IN')}
              </div>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* Main Analytical Chart + CRM Distribution */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
        <PastelBarChart
          title="Recent Campaign Delivery Volume"
          subtitle="Delivered vs. failed recipient dispatches per recent campaign"
          loading={loading}
          data={chartData}
          series={[
            { key: 'delivered', label: 'Delivered', color: '#B0DBF6' },
            { key: 'failed', label: 'Failed', color: '#FDB1AF' }
          ]}
          actions={
            <Button variant="ghost" size="sm" onClick={() => setActiveTab('broadcast')}>
              Manage Campaigns
            </Button>
          }
        />

        <PastelBreakdownCard
          title="CRM Lead Stage Breakdown"
          subtitle={`Pipeline value: ₹${(resortSummary?.financial?.pipeline_value || 0).toLocaleString('en-IN')}`}
          items={pipelineBreakdown}
          actions={
            <Button variant="ghost" size="sm" onClick={() => setActiveTab('enquiries')}>
              Pipeline View
            </Button>
          }
        />
      </div>

      {/* Domain Availability + Upcoming Schedule */}
      {resortSummary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
          {isHospitality && (
          <Card>
            <CardHeader
              title="Today's Room Availability"
              subtitle="Live inventory rates synced from Hospitality calendar"
              actions={
                <Button variant="ghost" size="sm" onClick={() => setActiveTab('inventory')}>
                  Open Calendar
                </Button>
              }
            />
            <CardBody>
              {(!resortSummary.room_types || resortSummary.room_types.length === 0) ? (
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  No room categories configured yet.
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                  {resortSummary.room_types.map((rt) => (
                    <div
                      key={rt.id}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-subtle)'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                        <span style={{ fontWeight: 600, fontSize: '13px' }}>{rt.name}</span>
                        <Badge tone={rt.today_is_closed ? 'coral' : 'green'}>
                          {rt.today_is_closed ? 'Closed' : `${rt.today_available_qty} free`}
                        </Badge>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                        Base rate: ₹{Number(rt.base_rate || 0).toLocaleString('en-IN')} / night
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
          )}

          <Card>
            <CardHeader
              title={isHospitality ? "Upcoming Check-ins" : "Upcoming Bookings & Schedule"}
              subtitle={isHospitality ? "Confirmed & quoted stays arriving soon" : "Confirmed bookings, appointments & scheduled orders"}
              actions={
                <Button variant="ghost" size="sm" onClick={() => setActiveTab('automation')}>
                  Lifecycle Rules
                </Button>
              }
            />
            <CardBody>
              {(!resortSummary.upcoming_checkins || resortSummary.upcoming_checkins.length === 0) ? (
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  {isHospitality ? 'No upcoming check-ins scheduled in pipeline.' : 'No upcoming scheduled bookings in pipeline.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {resortSummary.upcoming_checkins.slice(0, 4).map((guest) => (
                    <div
                      key={`${guest.source_type || 'row'}-${guest.id}`}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-color)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        fontSize: '13px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flexWrap: 'wrap' }}>
                        <Calendar size={14} color="var(--sarvya-blue)" style={{ flexShrink: 0 }} />
                        <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {guest.guest_name}
                        </span>
                        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                          {guest.room_type_name || 'Standard Stay'}
                        </span>
                        {guest.ref_code && (
                          <span style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
                            #{guest.ref_code}
                          </span>
                        )}
                      </div>
                      <Badge tone="blue">{guest.check_in}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      )}

      {/* MVP 6.1 Attribution, Lead Funnel, Team Assignments & Response Time */}
      {resortSummary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' }}>
          <Card>
            <CardHeader
              title="Form Submissions & UTM Sources"
              subtitle={`Total: ${Number(resortSummary.submissions?.total || 0)} submissions`}
              actions={<Button size="sm" variant="secondary" onClick={() => setActiveTab('forms')}>Forms</Button>}
            />
            <CardBody style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {(resortSummary.submissions?.byUtmSource || []).length === 0 ? (
                <span style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>No attributed submissions in selected range.</span>
              ) : (
                (resortSummary.submissions?.byUtmSource || []).slice(0, 6).map((u) => (
                  <div key={u.utm_source} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', padding: '5px 8px', borderRadius: '6px', background: '#F8FAFC' }}>
                    <span style={{ fontWeight: 600 }}>{u.utm_source}</span>
                    <Badge tone="green">{u.count}</Badge>
                  </div>
                ))
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Leads by Status & First Response"
              subtitle={`Conversion: ${resortSummary.conversion_rate ?? 0}% · FRT Avg: ${resortSummary.first_response_time?.avgMinutes ?? 0}m (Med: ${resortSummary.first_response_time?.medianMinutes ?? 0}m)`}
            />
            <CardBody style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {['NEW', 'CONTACTED', 'QUOTED', 'NEGOTIATING', 'CONFIRMED', 'LOST'].map((st) => {
                const countVal = st === 'CONFIRMED'
                  ? (wonTotalCount ?? resortSummary.counts?.[st] ?? 0)
                  : (resortSummary.counts?.[st] ?? 0);
                return (
                  <div key={st} style={{ padding: '6px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: '#FAFAFB', fontSize: '12px' }}>
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{st === 'CONFIRMED' ? 'CONFIRMED / WON' : st}: </span>
                    <strong>{countVal}</strong>
                  </div>
                );
              })}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Lead Assignments by Team"
              subtitle={`Unassigned: ${resortSummary.unassigned_count ?? 0}`}
            />
            <CardBody style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {(resortSummary.assignments || []).length === 0 ? (
                <span style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>No assigned leads in selected range.</span>
              ) : (
                (resortSummary.assignments || []).slice(0, 6).map((a) => (
                  <div key={a.user_id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', padding: '5px 8px', borderRadius: '6px', background: '#F8FAFC' }}>
                    <span style={{ fontWeight: 600 }}>{a.owner_name}</span>
                    <Badge tone="blue">{a.count}</Badge>
                  </div>
                ))
              )}
            </CardBody>
          </Card>
        </div>
      )}

      {/* Supporting Data Table */}
      <Card>
        <CardHeader
          title="Recent Broadcast Campaigns"
          subtitle="Structured dispatch log across active and completed campaigns"
          actions={
            <Button variant="secondary" size="sm" onClick={() => setActiveTab('reports')}>
              Detailed Logs
            </Button>
          }
        />
        <CardBody style={{ padding: 0 }}>
          <DataTable
            density="compact"
            loading={loading}
            data={filteredCampaigns}
            pageSize={6}
            ariaLabel="Recent broadcast campaigns"
            emptyTitle="No campaigns dispatched in this window"
            emptyDescription="Create a new broadcast campaign or broaden the campaign time window."
            emptyAction={
              <Button variant="primary" size="sm" onClick={() => setActiveTab('broadcast')}>
                Launch Campaign
              </Button>
            }
            onRowClick={() => setActiveTab('reports')}
            columns={[
              {
                key: 'name',
                label: 'Campaign',
                sortable: true,
                render: (_, row) => (
                  <div>
                    <div style={{ fontWeight: 600 }}>{row.name}</div>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{row.template}</div>
                  </div>
                )
              },
              {
                key: 'status',
                label: 'Status',
                sortable: true,
                render: (_, row) => {
                  const s = (row.status || '').toUpperCase();
                  const tone = s === 'COMPLETED' ? 'green' : s === 'FAILED' || s === 'CANCELLED' ? 'coral' : 'blue';
                  return <Badge tone={tone} dot>{s}</Badge>;
                }
              },
              {
                key: 'recipients',
                label: 'Targeted',
                sortable: true,
                align: 'end',
                render: (_, row) => <span className="tabular-nums">{(row.recipients || 0).toLocaleString('en-IN')}</span>
              },
              {
                key: 'delivered',
                label: 'Delivered',
                sortable: true,
                align: 'end',
                render: (_, row) => <span className="tabular-nums" style={{ fontWeight: 600 }}>{(row.delivered || 0).toLocaleString('en-IN')}</span>
              },
              {
                key: 'failed',
                label: 'Failed',
                sortable: true,
                align: 'end',
                render: (_, row) => (
                  <span className="tabular-nums" style={{ color: row.failed > 0 ? 'var(--status-error-text)' : 'var(--text-muted)' }}>
                    {(row.failed || 0).toLocaleString('en-IN')}
                  </span>
                )
              },
              {
                key: 'created_at',
                label: 'Created',
                sortable: true,
                render: (_, row) => (
                  <span style={{ color: 'var(--text-secondary)', fontSize: '12px' }}>
                    {row.created_at ? formatIndianDate(row.created_at) : '—'}
                  </span>
                )
              }
            ]}
          />
        </CardBody>
      </Card>
    </div>
  );
}
