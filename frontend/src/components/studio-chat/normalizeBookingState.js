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

  const isStayBooking = Boolean(checkIn && checkOut);
  const quantity = Math.max(1, Number(form.quantity ?? form.rooms ?? 1) || 1);
  const baseRate = Number(item?.price ?? item?.basePrice ?? form.selectedItemPrice ?? 0);
  const effectiveUnitRate = baseRate;
  const explicitTaxRate = item?.gstPercent ?? item?.taxPercent ?? item?.taxRate ?? form.taxRate;
  const taxRate = explicitTaxRate !== undefined && explicitTaxRate !== null
    ? Number(explicitTaxRate)
    : (isStayBooking ? (effectiveUnitRate > 7500 ? 18 : 12) : 18);
  const multiplier = isStayBooking ? (nights * Math.max(1, Number(form.rooms || 1))) : quantity;
  const rawSubtotal = effectiveUnitRate * multiplier;
  const fallbackTotal = Number(form.grand_total ?? form.quote_total ?? 0);
  const subtotal = rawSubtotal > 0 ? rawSubtotal : fallbackTotal;
  const taxAmount = rawSubtotal > 0 ? Math.round((subtotal * taxRate) / 100) : Number(form.taxAmount ?? 0);
  const grandTotal = rawSubtotal > 0 ? subtotal + taxAmount : fallbackTotal;

  return {
    itemName: item?.name || item?.title || form.selectedItemTitle || form.selectedItemName || (isStayBooking ? 'Selected Room' : 'Selected Product'),
    isRetailOrder: !isStayBooking,
    checkIn,
    checkOut,
    nights,
    quantity,
    guests: Number(form.number_of_guests ?? form.guests ?? form.guest_count ?? form.adults ?? form.quantity ?? 1),
    guestName: form.customerName || form.customer_name || form.full_name || form.guest_name || form.name || form.contact_name || 'Guest',
    guestPhone: form.customerPhone || form.whatsapp_phone || form.phone || form.contact_phone || form.mobile || '',
    guestEmail: form.email || form.contact_email || '',
    address: form.address || '',
    city: form.city || '',
    pincode: form.pincode || '',
    baseRate,
    taxRate,
    subtotal,
    taxAmount,
    grandTotal,
  };
}
