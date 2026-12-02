import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  PowerOff,
  RefreshCw,
  ShieldAlert,
  Trash2
} from 'lucide-react';
import { Badge, Button, Modal } from '../ui';
import { fetchWithAuth } from '../../utils/apiAuth';

export function dispatchWhatsAppLinesChanged(detail = {}) {
  try {
    window.dispatchEvent(new CustomEvent('survya:whatsapp-lines-changed', { detail }));
  } catch (_) {}
}

export function isLineActive(line) {
  if (!line) return false;
  if (Number(line.delete_status || 0) === 1 || line.deleted_at) return false;
  if (line.is_active !== undefined && line.is_active !== null && Number(line.is_active) === 0) return false;
  if (line.active_status !== undefined && line.active_status !== null && Number(line.active_status) === 0) return false;
  const st = String(line.status || '').toUpperCase();
  return !['DISCONNECTED', 'REMOVED', 'INACTIVE'].includes(st);
}

/**
 * In-place Change / Replace WhatsApp Business Line Modal.
 * Preserves conversation history, flows, bookings, and Studio links while
 * updating Phone Number ID / WABA ID / Label / Permanent Token.
 */
export function ChangeWhatsAppLineModal({
  isOpen,
  onClose,
  line,
  apiPrefix = '/api/v1/whatsapp/lines',
  requireReason = false,
  onSuccess
}) {
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [wabaId, setWabaId] = useState('');
  const [displayPhoneNumber, setDisplayPhoneNumber] = useState('');
  const [verifiedName, setVerifiedName] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [verifyWithMeta, setVerifyWithMeta] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen && line) {
      setPhoneNumberId(line.phone_number_id || '');
      setWabaId(line.waba_id || '');
      setDisplayPhoneNumber(line.phone_number || '');
      setVerifiedName(line.display_name || '');
      setAccessToken('');
      setIsDefault(Boolean(line.is_default));
      setVerifyWithMeta(false);
      setReason('');
      setError('');
    }
  }, [isOpen, line]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!line?.id) return;
    if (requireReason && !reason.trim()) {
      setError('Audit reason is required when modifying another workspace line.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const res = await fetchWithAuth(`${apiPrefix}/${encodeURIComponent(line.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone_number_id: phoneNumberId.trim(),
          waba_id: wabaId.trim() || null,
          display_phone_number: displayPhoneNumber.trim(),
          verified_name: verifiedName.trim(),
          ...(accessToken.trim() ? { access_token: accessToken.trim() } : {}),
          is_default: isDefault,
          verify_with_meta: verifyWithMeta,
          ...(reason.trim() ? { reason: reason.trim() } : {})
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setError(data.message || 'Failed to update WhatsApp line.');
        return;
      }
      dispatchWhatsAppLinesChanged({ action: 'changed', lineId: line.id });
      onSuccess?.(data.line);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Network error while updating WhatsApp line.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Change / Replace WhatsApp Line"
      subtitle="Update credentials in-place without losing historical chats, flows, or bookings."
      icon={ArrowRightLeft}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {error && (
          <div style={{
            padding: '10px 12px',
            borderRadius: '8px',
            background: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#991B1B',
            fontSize: '12.5px'
          }}>
            {error}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
              Verified Name / Label *
            </label>
            <input
              type="text"
              required
              className="sarvya-input"
              value={verifiedName}
              onChange={(e) => setVerifiedName(e.target.value)}
              placeholder="e.g. KonkanTrip Concierge"
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
              Display Phone Number *
            </label>
            <input
              type="text"
              required
              className="sarvya-input"
              value={displayPhoneNumber}
              onChange={(e) => setDisplayPhoneNumber(e.target.value)}
              placeholder="+91 93073 82030"
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
              Meta Phone Number ID *
            </label>
            <input
              type="text"
              required
              className="sarvya-input font-mono text-xs"
              value={phoneNumberId}
              onChange={(e) => setPhoneNumberId(e.target.value)}
              placeholder="554829103..."
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
              WABA ID
            </label>
            <input
              type="text"
              className="sarvya-input font-mono text-xs"
              value={wabaId}
              onChange={(e) => setWabaId(e.target.value)}
              placeholder="109384712..."
            />
          </div>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
            New Meta System User Access Token (Optional)
          </label>
          <input
            type="password"
            className="sarvya-input font-mono text-xs"
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            placeholder="Leave blank to retain current encrypted token"
          />
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', paddingTop: '2px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
            />
            Set as default active line
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={verifyWithMeta}
              onChange={(e) => setVerifyWithMeta(e.target.checked)}
            />
            Verify with Meta Graph API before saving
          </label>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
            Audit Reason {requireReason ? '*' : '(Optional)'}
          </label>
          <input
            type="text"
            required={requireReason}
            className="sarvya-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Migrated to dedicated WABA sender"
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)' }}>
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            Save Line Changes
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Disconnect Confirmation Modal (Pauses line cleanly without losing configuration or data).
 */
export function DisconnectWhatsAppLineModal({
  isOpen,
  onClose,
  line,
  apiPrefix = '/api/v1/whatsapp/lines',
  requireReason = false,
  onSuccess
}) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setReason('');
      setError('');
    }
  }, [isOpen, line]);

  const handleDisconnect = async (e) => {
    e.preventDefault();
    if (!line?.id) return;
    if (requireReason && !reason.trim()) {
      setError('Audit reason is required when force-disconnecting a tenant line.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await fetchWithAuth(`${apiPrefix}/${encodeURIComponent(line.id)}/disconnect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(reason.trim() ? { reason: reason.trim() } : {})
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setError(data.message || 'Failed to disconnect WhatsApp line.');
        return;
      }
      dispatchWhatsAppLinesChanged({ action: 'disconnected', lineId: line.id });
      onSuccess?.(data.line);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Network error while disconnecting line.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Disconnect WhatsApp Line"
      subtitle={`${line?.display_name || 'WhatsApp Line'} (${line?.phone_number || line?.phone_number_id || ''})`}
      icon={PowerOff}
    >
      <form onSubmit={handleDisconnect} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {error && (
          <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: '12.5px' }}>
            {error}
          </div>
        )}
        <div style={{ padding: '12px', borderRadius: '8px', background: '#FFFBEB', border: '1px solid #FDE68A', fontSize: '12.5px', color: '#92400E', lineHeight: 1.5 }}>
          <strong>What happens when you disconnect:</strong>
          <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
            <li>Outbound WhatsApp dispatches &amp; automated webhook flow replies pause immediately.</li>
            <li>Configuration, encrypted token, Studio links, and conversation history stay preserved for 1-click reconnect.</li>
          </ul>
        </div>
        <div>
          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
            Reason {requireReason ? '*' : '(Optional)'}
          </label>
          <input
            type="text"
            required={requireReason}
            className="sarvya-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Temporary maintenance or Meta quality review"
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)' }}>
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" variant="danger" loading={saving}>Disconnect Line</Button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Remove Line Safely Modal (Dependency impact preview + replacement picker + typed REMOVE).
 */
export function RemoveWhatsAppLineModal({
  isOpen,
  onClose,
  line,
  apiPrefix = '/api/v1/whatsapp/lines',
  requireReason = false,
  onSuccess
}) {
  const [impact, setImpact] = useState(null);
  const [siblings, setSiblings] = useState([]);
  const [loadingImpact, setLoadingImpact] = useState(false);
  const [replacementLineId, setReplacementLineId] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [reason, setReason] = useState('');
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    if (!isOpen || !line?.id) return;

    setConfirmText('');
    setReason('');
    setReplacementLineId('');
    setError('');
    setLoadingImpact(true);

    fetchWithAuth(`${apiPrefix}/${encodeURIComponent(line.id)}/impact`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data?.success) {
          setImpact(data.impacts || {});
          const sibs = Array.isArray(data.activeSiblings) ? data.activeSiblings : [];
          setSiblings(sibs);
          if (sibs.length === 1) {
            setReplacementLineId(sibs[0].id);
          }
        } else {
          setError(data?.message || 'Could not load dependency impact.');
        }
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load dependency impact.');
      })
      .finally(() => {
        if (active) setLoadingImpact(false);
      });

    return () => { active = false; };
  }, [isOpen, line, apiPrefix]);

  const handleRemove = async (e) => {
    e.preventDefault();
    if (!line?.id) return;
    if (confirmText.trim().toUpperCase() !== 'REMOVE') {
      setError('Please type REMOVE in capital letters to confirm.');
      return;
    }
    if (requireReason && !reason.trim()) {
      setError('Audit reason is required when removing a workspace WhatsApp line.');
      return;
    }

    setRemoving(true);
    setError('');
    try {
      const res = await fetchWithAuth(`${apiPrefix}/${encodeURIComponent(line.id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          replacementLineId: replacementLineId || null,
          ...(reason.trim() ? { reason: reason.trim() } : {})
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setError(data.message || 'Failed to remove WhatsApp line.');
        return;
      }
      dispatchWhatsAppLinesChanged({ action: 'removed', lineId: line.id });
      onSuccess?.(data);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Network error while removing WhatsApp line.');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Remove WhatsApp Business Line"
      subtitle={`${line?.display_name || 'Line'} • ${line?.phone_number || line?.phone_number_id || ''}`}
      icon={Trash2}
    >
      <form onSubmit={handleRemove} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {error && (
          <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: '12.5px' }}>
            {error}
          </div>
        )}

        <div style={{ padding: '12px', borderRadius: '8px', background: '#ECFDF5', border: '1px solid #A7F3D0', fontSize: '12.5px', color: '#065F46', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
          <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <strong>Zero Data Loss Guarantee:</strong> Historical messages, conversations, contacts, CRM enquiries, and bookings are preserved permanently and never deleted.
          </div>
        </div>

        {loadingImpact ? (
          <div style={{ padding: '14px', textAlign: 'center', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
            <RefreshCw size={14} className="inline animate-spin mr-1" /> Scanning dependent flows, Studio bots, and campaigns...
          </div>
        ) : impact && (
          <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--bg-subtle, #f8fafc)', border: '1px solid var(--border-subtle)', fontSize: '12.5px' }}>
            <div style={{ fontWeight: 700, marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <ShieldAlert size={14} className="text-amber-600" />
              Dependencies to Unbind / Reassign
              {impact.isLastActiveLine && <Badge variant="warning">Last Active Line</Badge>}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px', color: 'var(--text-secondary)' }}>
              <div>Flows &amp; Triggers: <strong>{impact.flowsCount || 0}</strong></div>
              <div>Studio Experiences: <strong>{impact.experiencesCount || 0}</strong></div>
              <div>Scheduled/Active Campaigns: <strong>{impact.campaignsCount || 0}</strong></div>
              <div>Chat Links / Assigned Users: <strong>{(impact.chatLinksCount || 0) + (impact.assignedUsersCount || 0)}</strong></div>
            </div>
          </div>
        )}

        {siblings.length > 0 && (
          <div>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
              Reassign Dependent Flows &amp; Studio Bots To:
            </label>
            <select
              className="sarvya-input"
              value={replacementLineId}
              onChange={(e) => setReplacementLineId(e.target.value)}
            >
              <option value="">Unbind references (assign manually later)</option>
              {siblings.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.display_name} ({s.phone_number || s.phone_number_id})
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
            Audit Reason {requireReason ? '*' : '(Optional)'}
          </label>
          <input
            type="text"
            required={requireReason}
            className="sarvya-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Retired old WABA number"
          />
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
            Type <span className="font-mono text-red-600">REMOVE</span> to confirm *
          </label>
          <input
            type="text"
            required
            className="sarvya-input font-mono"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="REMOVE"
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)' }}>
          <Button type="button" variant="secondary" onClick={onClose} disabled={removing}>Cancel</Button>
          <Button
            type="submit"
            variant="danger"
            loading={removing}
            disabled={confirmText.trim().toUpperCase() !== 'REMOVE'}
          >
            Unbind &amp; Remove Line
          </Button>
        </div>
      </form>
    </Modal>
  );
}
