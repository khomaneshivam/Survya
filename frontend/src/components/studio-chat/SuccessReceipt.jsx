import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { normalizeBookingState } from './normalizeBookingState';

export function SuccessReceipt({
  screen = {},
  sessionData = {},
  selectedItem = null,
  submissionResult = null,
  channelOwner = 'SURVYA',
  onReset = null,
  onSwitchChannel = null
}) {
  const booking = normalizeBookingState(sessionData, selectedItem);
  const referenceId =
    submissionResult?.bookingId ||
    submissionResult?.referenceCode ||
    submissionResult?.id ||
    sessionData?.referenceCode ||
    sessionData?.transaction_ref ||
    'PENDING-CONFIRMATION';

  return (
    <div style={{ padding: 20, background: '#fff', borderRadius: 14, border: '1px solid #e5e7eb', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#15803d' }}>
        <CheckCircle2 size={20} />
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
          {screen?.title || 'Booking Request Confirmed'}
        </h2>
      </div>
      <p style={{ margin: 0, color: '#4b5563', fontSize: 13.5, lineHeight: 1.5 }}>
        {screen?.subtitle || 'Your reservation summary has been shared.'}
      </p>

      <div style={{ padding: '12px 14px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 13.5, lineHeight: 1.7, color: '#1e293b' }}>
        <div><strong>Reference:</strong> {referenceId}</div>
        <div><strong>Room / Selection:</strong> {booking.itemName}</div>
        {booking.checkIn && booking.checkOut && (
          <div><strong>Stay:</strong> {booking.checkIn} to {booking.checkOut} ({booking.nights} {booking.nights === 1 ? 'night' : 'nights'})</div>
        )}
        <div><strong>Guests:</strong> {booking.guests}</div>
        <div><strong>Guest:</strong> {booking.guestName}{booking.guestPhone ? ` (${booking.guestPhone})` : ''}</div>
        {booking.guestEmail && <div><strong>Email:</strong> {booking.guestEmail}</div>}
        {booking.grandTotal > 0 && (
          <div>
            <strong>Estimated Total:</strong> ₹{booking.grandTotal.toLocaleString('en-IN')}
            {booking.taxAmount > 0 ? ` (incl. ₹${booking.taxAmount.toLocaleString('en-IN')} GST)` : ''}
          </div>
        )}
        {(sessionData?.whatsapp_confirmation_sent || channelOwner === 'WHATSAPP') && (
          <div style={{ marginTop: 4, color: '#15803d', fontWeight: 600 }}>
            Confirmation details have been shared on WhatsApp.
          </div>
        )}
      </div>

      {(onReset || onSwitchChannel) && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '9px 14px',
                borderRadius: 10,
                border: '1px solid #CBD5E1',
                backgroundColor: '#FFFFFF',
                color: '#334155',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Start Another Request
            </button>
          )}
          {onSwitchChannel && (
            <button
              type="button"
              onClick={() => onSwitchChannel('WHATSAPP')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '10px 16px',
                borderRadius: 10,
                border: 'none',
                backgroundColor: '#25D366',
                color: '#FFFFFF',
                fontSize: 13.5,
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              Return to WhatsApp
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default SuccessReceipt;
