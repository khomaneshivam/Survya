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

  if (domain === 'RETAIL_ECOM' || domain === 'RETAIL' || domain === 'ECOMMERCE' || domain === 'STORE' || domain === 'B2B_WHOLESALE' || domain === 'B2B') {
    const isWholesale = domain === 'B2B_WHOLESALE' || domain === 'B2B';
    return {
      domain,
      isStorefront: true,
      pricingMode: 'PER_UNIT_MOQ',
      exploreTabLabel: isWholesale ? 'Catalog' : 'Shop',
      offeringsTabLabel: 'Categories',
      cartTabLabel: 'Cart',
      activityTabLabel: 'My Orders',
      unitSingular: 'item',
      unitPlural: 'items',
      itemPluralLabel: 'products',
      quantityLabel: 'Qty',
      guestLabel: 'Customers',
      showGuestStepper: false,
      calendarMode: 'NONE',
      ctaActionLabel: 'Add to Cart',
      emptyOfferingsText: 'No products available in this store right now.'
    };
  }

  if (domain === 'RESTAURANT' || domain === 'FOOD' || domain === 'CAFE' || domain === 'RESTAURANT_FOOD') {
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

function parseColorLuminance(colorStr = '') {
  const raw = String(colorStr || '').trim();
  if (!raw) return null;

  const hexMatch = raw.match(/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/);
  let r;
  let g;
  let b;
  if (hexMatch) {
    let hex = hexMatch[1];
    if (hex.length === 3) {
      hex = hex.split('').map((c) => c + c).join('');
    }
    r = parseInt(hex.slice(0, 2), 16) / 255;
    g = parseInt(hex.slice(2, 4), 16) / 255;
    b = parseInt(hex.slice(4, 6), 16) / 255;
  } else {
    const rgbMatch = raw.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (!rgbMatch) return null;
    r = Math.min(255, Number(rgbMatch[1])) / 255;
    g = Math.min(255, Number(rgbMatch[2])) / 255;
    b = Math.min(255, Number(rgbMatch[3])) / 255;
  }
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Returns true for any colored/dark brand canvas (including emerald greens like #10B981,
 * #059669, #16A34A, #0F766E, #2F5219) so headers/subtitles use high-contrast white text.
 */
export function isDarkColor(colorStr = '') {
  const lum = parseColorLuminance(colorStr);
  if (lum === null) return false;
  return lum < 0.72;
}

/**
 * Returns true when a colored background has mid-tone luminance (0.22–0.72, e.g. #10B981)
 * where white text benefits from a dark-green scrim to achieve >= 7:1 WCAG AAA contrast.
 */
export function isMidToneColor(colorStr = '') {
  const lum = parseColorLuminance(colorStr);
  if (lum === null) return false;
  return lum >= 0.22 && lum < 0.72;
}
