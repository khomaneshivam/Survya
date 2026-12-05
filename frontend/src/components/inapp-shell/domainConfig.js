/**
 * Dynamic multi-industry labels, pricing modes, and calendar/stepper settings
 * derived strictly from tenant domainType & pricing_mode (zero hardcoded clients).
 */

export function resolveDomainShellConfig(experience = {}, offerings = []) {
  const domain = String(experience?.domainType || experience?.domain_type || 'CUSTOM').toUpperCase();
  const samplePricing = offerings?.[0]?.pricingMode || experience?.pricingMode || '';
  const pricingMode = String(samplePricing || (domain === 'HOSPITALITY' ? 'PER_NIGHT' : 'PER_UNIT_MOQ')).toUpperCase();

  if (domain === 'HOSPITALITY' || pricingMode === 'PER_NIGHT') {
    return {
      domain,
      pricingMode: 'PER_NIGHT',
      offeringsTabLabel: 'Rooms',
      activityTabLabel: 'My Stay',
      unitSingular: 'night',
      unitPlural: 'nights',
      quantityLabel: 'Rooms',
      guestLabel: 'Guests',
      showGuestStepper: true,
      calendarMode: 'RANGE',
      ctaActionLabel: 'Reserve Room',
      emptyOfferingsText: 'No rooms available for these dates.'
    };
  }

  if (domain === 'RESTAURANT' || domain === 'FOOD' || domain === 'CAFE') {
    return {
      domain,
      pricingMode: 'PER_UNIT_MOQ',
      offeringsTabLabel: 'Menu',
      activityTabLabel: 'My Orders',
      unitSingular: 'item',
      unitPlural: 'items',
      quantityLabel: 'Items',
      guestLabel: 'Guests',
      showGuestStepper: false,
      calendarMode: 'NONE',
      ctaActionLabel: 'Select Dish',
      emptyOfferingsText: 'No menu items available right now.'
    };
  }

  if (domain === 'CLASSES' || domain === 'EVENTS' || pricingMode === 'PER_SEAT') {
    return {
      domain,
      pricingMode: 'PER_SEAT',
      offeringsTabLabel: 'Batches',
      activityTabLabel: 'My Bookings',
      unitSingular: 'seat',
      unitPlural: 'seats',
      quantityLabel: 'Seats',
      guestLabel: 'Participants',
      showGuestStepper: false,
      calendarMode: 'SINGLE_DATE',
      ctaActionLabel: 'Select Batch',
      emptyOfferingsText: 'No batches scheduled yet.'
    };
  }

  if (domain === 'APPOINTMENTS' || domain === 'CLINIC' || domain === 'SALON' || pricingMode === 'PER_SLOT') {
    return {
      domain,
      pricingMode: 'PER_SLOT',
      offeringsTabLabel: 'Services',
      activityTabLabel: 'My Bookings',
      unitSingular: 'slot',
      unitPlural: 'slots',
      quantityLabel: 'Slots',
      guestLabel: 'Attendees',
      showGuestStepper: false,
      calendarMode: 'SINGLE_DATE',
      ctaActionLabel: 'Book Slot',
      emptyOfferingsText: 'No appointment slots available.'
    };
  }

  return {
    domain,
    pricingMode,
    offeringsTabLabel: 'Catalog',
    activityTabLabel: 'My Orders',
    unitSingular: 'unit',
    unitPlural: 'units',
    quantityLabel: 'Quantity',
    guestLabel: 'Guests',
    showGuestStepper: false,
    calendarMode: 'NONE',
    ctaActionLabel: 'Select Option',
    emptyOfferingsText: 'No catalog items published.'
  };
}

export function formatMoney(amount, currency = 'INR') {
  const num = Number(amount || 0);
  const symbol = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '₹';
  return `${symbol}${Math.round(num).toLocaleString('en-IN')}`;
}

/**
 * Returns true if a CSS hex color is dark enough to require white/light-95 text for >= 4.5:1 / 7:1 contrast.
 * Treats mid/deep brand greens (e.g., #10B981, #059669, #0F766E, #2F5219) and dark slate/navy tones cleanly.
 */
export function isDarkColor(colorStr = '') {
  const raw = String(colorStr || '').trim();
  const hexMatch = raw.match(/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/);
  if (!hexMatch) return false;
  let hex = hexMatch[1];
  if (hex.length === 3) {
    hex = hex.split('').map((c) => c + c).join('');
  }
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum < 0.42;
}
