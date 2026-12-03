export function normalizeBookingState(sessionData = {}, selectedItem = null) {
  const safeData = sessionData && typeof sessionData === 'object' ? sessionData : {};
  const form = safeData.formValues && typeof safeData.formValues === 'object'
    ? { ...safeData, ...safeData.formValues }
    : safeData;
  const item = selectedItem || safeData.selectedItem || null;

  // Support both date_range_picker (check_in/check_out/date_range) and DYNAMIC_FORM date fields (check_in_date/check_out_date)
  const checkIn = form.check_in_date || form.check_in || form.date_range?.start || form.date_range?.checkIn || null;
  const checkOut = form.check_out_date || form.check_out || form.date_range?.end || form.date_range?.checkOut || null;

  let nights = 1;
  if (checkIn && checkOut) {
    const diffMs = new Date(checkOut) - new Date(checkIn);
    const parsedNights = Math.round(diffMs / (1000 * 60 * 60 * 24));
    if (Number.isFinite(parsedNights) && parsedNights > 0) nights = parsedNights;
  }

  const baseRate = Number(item?.price ?? item?.basePrice ?? form.selectedItemPrice ?? 0);
  const negotiatedRate = Number(form.negotiatedPrice ?? safeData.negotiatedPrice ?? safeData.approvedFinalPrice ?? form.approvedFinalPrice ?? 0);
  const negotiationStatus = safeData.negotiationStatus || form.negotiationStatus || null;
  const isApprovedNegotiation = ['AUTO_APPROVED', 'AGENT_APPROVED', 'ACCEPTED'].includes(negotiationStatus) && negotiatedRate > 0;
  const effectiveUnitRate = isApprovedNegotiation ? negotiatedRate : baseRate;
  const taxRate = Number(item?.taxPercent ?? item?.taxRate ?? form.taxRate ?? (effectiveUnitRate > 7500 ? 18 : 12));
  const rawSubtotal = effectiveUnitRate * nights;
  const fallbackTotal = Number(form.grand_total ?? form.quote_total ?? 0);
  const subtotal = rawSubtotal > 0 ? rawSubtotal : fallbackTotal;
  const taxAmount = rawSubtotal > 0 ? Math.round((subtotal * taxRate) / 100) : Number(form.taxAmount ?? 0);
  const grandTotal = rawSubtotal > 0 ? subtotal + taxAmount : fallbackTotal;

  return {
    itemName: item?.name || item?.title || form.selectedItemTitle || form.selectedItemName || 'Selected Room',
    checkIn,
    checkOut,
    nights,
    guests: Number(form.number_of_guests ?? form.guests ?? form.guest_count ?? form.adults ?? form.quantity ?? 1),
    guestName: form.full_name || form.guest_name || form.name || form.contact_name || 'Guest',
    guestPhone: form.whatsapp_phone || form.phone || form.contact_phone || form.mobile || '',
    guestEmail: form.email || form.contact_email || '',
    baseRate,
    negotiatedRate: isApprovedNegotiation ? negotiatedRate : null,
    negotiationStatus,
    holdValidUntil: safeData.holdValidUntil || null,
    taxRate,
    subtotal,
    taxAmount,
    grandTotal,
  };
}
