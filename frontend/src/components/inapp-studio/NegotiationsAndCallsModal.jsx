import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Modal, Button, Badge, Skeleton, DataTable, uiToast } from '../ui';
import { getAuthHeaders } from '../../utils/apiAuth';
import {
  PhoneCall,
  CheckCircle2,
  RefreshCw
} from 'lucide-react';

export default function NegotiationsAndCallsModal({
  isOpen,
  onClose,
  token,
  toast
}) {
  const [calls, setCalls] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const headers = getAuthHeaders(token);
      const callRes = await fetch('/api/v1/inapp/calls', { headers });
      const callData = await callRes.json();
      if (callData.success) setCalls(callData.data || []);
    } catch (err) {
      console.warn('[CallbacksModal] Fetch error:', err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (isOpen) {
      loadData();
    }
  }, [isOpen, loadData]);

  const handleUpdateCall = useCallback(async (callId, status) => {
    try {
      const res = await fetch(`/api/v1/inapp/calls/${callId}`, {
        method: 'PATCH',
        headers: getAuthHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status })
      });
      const data = await res.json();
      if (data.success) {
        if (toast) toast(`Call marked as ${status.toLowerCase()}`);
        loadData();
      }
    } catch (err) {
      uiToast(err.message || 'Error updating call', 'error');
    }
  }, [token, toast, loadData]);

  const callColumns = useMemo(() => [
    {
      header: 'Visitor & Contact',
      cell: (call) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <span style={{ fontWeight: 600, color: '#0F172A' }}>{call.visitor_name || 'Customer'}</span>
          <span style={{ fontSize: '0.74rem', fontFamily: 'monospace', color: '#64748B' }}>{call.visitor_phone}</span>
        </div>
      )
    },
    {
      header: 'Topic & Type',
      cell: (call) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Badge variant="default">{call.call_type}</Badge>
          <span style={{ fontSize: '0.76rem', color: '#334155' }}>{call.topic}</span>
        </div>
      )
    },
    {
      header: 'Time / Slot',
      cell: (call) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
          <span style={{ fontSize: '0.75rem', color: '#0F172A' }}>{call.preferred_slot_at || 'Immediate'}</span>
          <span style={{ fontSize: '0.7rem', color: '#94A3B8' }}>
            {new Date(call.created_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
      )
    },
    {
      header: 'Status',
      accessor: 'status',
      cell: (call) => (
        <Badge variant={call.status === 'QUEUED' ? 'warning' : (call.status === 'COMPLETED' || call.status === 'CALLED' ? 'success' : 'default')}>
          {call.status}
        </Badge>
      )
    },
    {
      header: 'Actions',
      align: 'right',
      cell: (call) => (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px' }}>
          <a
            href={`tel:${call.visitor_phone}`}
            style={{
              padding: '4px 8px',
              borderRadius: '5px',
              backgroundColor: '#0F172A',
              color: '#FFFFFF',
              fontSize: '11px',
              fontWeight: 600,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            <PhoneCall size={11} /> Call
          </a>
          {call.status === 'QUEUED' && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleUpdateCall(call.id, 'CALLED')}
            >
              <CheckCircle2 size={12} />
            </Button>
          )}
        </div>
      )
    }
  ], [handleUpdateCall]);

  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Callbacks & Scheduled Calls"
      size="xl"
      maxWidth="920px"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 700, color: '#0F172A' }}>
            <PhoneCall size={15} />
            <span>Callbacks &amp; Calls ({calls.length})</span>
          </div>

          <Button variant="secondary" size="sm" onClick={loadData} disabled={loading}>
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
          </Button>
        </div>

        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <Skeleton style={{ height: '70px', borderRadius: '8px' }} />
            <Skeleton style={{ height: '70px', borderRadius: '8px' }} />
          </div>
        ) : (
          <DataTable
            density="compact"
            columns={callColumns}
            data={calls}
            rows={calls}
            emptyTitle="No Callback Requests"
            emptyMessage="No callback requests logged yet."
          />
        )}
      </div>
    </Modal>
  );
}
