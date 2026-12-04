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
