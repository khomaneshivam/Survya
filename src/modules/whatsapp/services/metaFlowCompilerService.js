import { unifiedCatalogService } from "../../studio/index.js";

function resolvePricingModeFromOfferings(offerings = [], explicitMode = null) {
  if (explicitMode) return String(explicitMode).toUpperCase();
  const first = offerings[0];
  if (first?.pricingMode) return String(first.pricingMode).toUpperCase();
  if (first?.inventory_mode === "DATE_RANGE") return "PER_NIGHT";
  if (first?.inventory_mode === "TIME_SLOT") return "PER_SLOT";
  if (first?.inventory_mode === "QUOTE_SERVICE") return "CUSTOM_QUOTE";
  return "PER_UNIT_MOQ";
}

/**
 * Dynamically compiles a Meta WhatsApp Flow JSON (Data API v4.0) from a tenant's
 * Unified Offerings, Pricing Mode, Ordered Top-3 Photos (ImageCarousel), and Form Fields.
 * Zero hardcoded client logic, zero generative AI.
 */
function compileMetaFlowJson(tenantId = 1, options = {}) {
  const numericTenantId = Number(tenantId) || 1;
  const { offerings = [], propertyName = null } = unifiedCatalogService.getUnifiedOfferings(numericTenantId, {
    entityId: options.entityId ? Number(options.entityId) : null,
    propertyId: options.propertyId ? Number(options.propertyId) : null,
    readOnlySync: true
  });

  const pricingMode = resolvePricingModeFromOfferings(offerings, options.pricingMode);
  const titlePrefix = options.title || propertyName || "Booking & Enquiry";
  const ctaLabel = options.ctaLabel || (pricingMode === "CUSTOM_QUOTE" ? "Request Quote" : "Check Rate & Book");

  const offeringDataSource = offerings.length > 0
    ? offerings.map((o) => ({
        id: String(o.id),
        title: `${o.name} - ₹${Number(o.basePrice || 0).toLocaleString("en-IN")}/${o.unitLabel || "unit"}`
      }))
    : [{ id: "1", title: "Standard Offering" }];

  // Gather up to top 3 ordered photos for Meta Flow ImageCarousel
  const collectedPhotos = [];
  for (const off of offerings) {
    for (const img of (off.images || [])) {
      const url = img?.url || img?.media_url;
      if (url && String(url).startsWith("https://") && !collectedPhotos.some(p => p.src === url)) {
        collectedPhotos.push({
          src: url,
          "alt-text": String(img.caption || off.name || "Offering photo").substring(0, 80)
        });
      }
      if (collectedPhotos.length >= 3) break;
    }
    if (collectedPhotos.length >= 3) break;
  }

  const selectChildren = [];
  if (collectedPhotos.length > 0) {
    selectChildren.push({
      type: "ImageCarousel",
      "scale-type": "cover",
      images: collectedPhotos.slice(0, 3)
    });
  }

  selectChildren.push({
    type: "Dropdown",
    name: "offering_id",
    label: pricingMode === "PER_NIGHT" ? "Select Room / Villa" : "Select Offering",
    required: true,
    "data-source": offeringDataSource
  });

  if (pricingMode === "PER_NIGHT") {
    selectChildren.push(
      {
        type: "CalendarPicker",
        name: "check_in",
        label: "Check-in Date",
        required: true
      },
      {
        type: "CalendarPicker",
        name: "check_out",
        label: "Check-out Date",
        required: true
      },
      {
        type: "Dropdown",
        name: "quantity",
        label: "Rooms / Units",
        required: true,
        "data-source": [
          { id: "1", title: "1 Room" },
          { id: "2", title: "2 Rooms" },
          { id: "3", title: "3 Rooms" },
          { id: "4", title: "4+ Rooms" }
        ]
      },
      {
        type: "Dropdown",
        name: "guests",
        label: "Total Guests",
        required: true,
        "data-source": [
          { id: "1", title: "1 Guest" },
          { id: "2", title: "2 Guests" },
          { id: "3", title: "3 Guests" },
          { id: "4", title: "4+ Guests" }
        ]
      }
    );
  } else if (pricingMode === "PER_SEAT") {
    selectChildren.push(
      {
        type: "CalendarPicker",
        name: "slot_date",
        label: "Session Date",
        required: true
      },
      {
        type: "TextInput",
        name: "quantity",
        label: "Number of Seats",
        "input-type": "number",
        required: true
      }
    );
  } else if (pricingMode === "PER_SLOT") {
    selectChildren.push(
      {
        type: "CalendarPicker",
        name: "slot_date",
        label: "Preferred Date",
        required: true
      },
      {
        type: "TextInput",
        name: "preferred_slot",
        label: "Preferred Time Slot (e.g. 10:30 AM)",
        "input-type": "text",
        required: true
      }
    );
  } else if (pricingMode === "PER_UNIT_MOQ") {
    const firstMoq = Math.max(1, Number(offerings[0]?.minOrderQty || 1));
    selectChildren.push({
      type: "TextInput",
      name: "quantity",
      label: `Order Quantity (Min: ${firstMoq})`,
      "input-type": "number",
      required: true
    });
  } else {
    selectChildren.push(
      {
        type: "CalendarPicker",
        name: "slot_date",
        label: "Preferred Date",
        required: true
      },
      {
        type: "TextInput",
        name: "requirements",
        label: "Event / Project Requirements",
        "input-type": "text",
        required: true
      }
    );
  }

  // Append custom form fields if supplied
  const customFields = Array.isArray(options.formFields) ? options.formFields : [];
  for (const cf of customFields) {
    if (!cf?.name) continue;
    selectChildren.push({
      type: "TextInput",
      name: String(cf.name),
      label: String(cf.label || cf.name),
      "input-type": cf.inputType || "text",
      required: Boolean(cf.required)
    });
  }

  selectChildren.push({
    type: "Footer",
    label: ctaLabel,
    "on-click-action": {
      name: "data_exchange",
      payload: {
        pricing_mode: pricingMode,
        offering_id: "${form.offering_id}",
        check_in: "${form.check_in}",
        check_out: "${form.check_out}",
        slot_date: "${form.slot_date}",
        preferred_slot: "${form.preferred_slot}",
        quantity: "${form.quantity}",
        guests: "${form.guests}",
        requirements: "${form.requirements}",
        action_step: "PREVIEW_QUOTE"
      }
    }
  });

  return {
    version: "4.0",
    data_api_version: "3.0",
    routing_model: {
      SELECT_OFFERING: ["QUOTE_SUMMARY"],
      QUOTE_SUMMARY: ["BOOKING_CONFIRMED"],
      BOOKING_CONFIRMED: []
    },
    screens: [
      {
        id: "SELECT_OFFERING",
        title: String(titlePrefix).substring(0, 40),
        data: {
          dynamic_offerings: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                title: { type: "string" }
              }
            },
            __example__: offeringDataSource
          }
        },
        layout: {
          type: "SingleColumnLayout",
          children: [
            {
              type: "Form",
              name: "offering_form",
              children: selectChildren
            }
          ]
        }
      },
      {
        id: "QUOTE_SUMMARY",
        title: "Live Quote & Guest Details",
        data: {
          quote_summary: { type: "string", __example__: "Quote summary will appear here." },
          grand_total: { type: "number", __example__: 3360 },
          offering_id: { type: "string", __example__: "1" },
          check_in: { type: "string", __example__: "2026-12-20" },
          check_out: { type: "string", __example__: "2026-12-21" },
          quantity: { type: "string", __example__: "1" }
        },
        layout: {
          type: "SingleColumnLayout",
          children: [
            {
              type: "TextBody",
              text: "${data.quote_summary}"
            },
            {
              type: "Form",
              name: "confirm_form",
              children: [
                {
                  type: "TextInput",
                  name: "customer_name",
                  label: "Full Name",
                  "input-type": "text",
                  required: true
                },
                {
                  type: "TextInput",
                  name: "customer_phone",
                  label: "WhatsApp / Mobile Number",
                  "input-type": "phone",
                  required: true
                },
                {
                  type: "Footer",
                  label: "Confirm & Reserve",
                  "on-click-action": {
                    name: "data_exchange",
                    payload: {
                      pricing_mode: pricingMode,
                      offering_id: "${data.offering_id}",
                      check_in: "${data.check_in}",
                      check_out: "${data.check_out}",
                      quantity: "${data.quantity}",
                      customer_name: "${form.customer_name}",
                      customer_phone: "${form.customer_phone}",
                      action_step: "CONFIRM_BOOKING",
                      complete_booking: true
                    }
                  }
                }
              ]
            }
          ]
        }
      },
      {
        id: "BOOKING_CONFIRMED",
        title: "Confirmed",
        terminal: true,
        success: true,
        data: {
          reference_code: { type: "string", __example__: "SRV-2026-0001" },
          confirmation_message: { type: "string", __example__: "Your reservation is confirmed!" },
          receipt_url: { type: "string", __example__: "https://app.sarvya.com/api/v1/public/receipt/SRV-2026-0001" }
        },
        layout: {
          type: "SingleColumnLayout",
          children: [
            {
              type: "TextHeading",
              text: "Reference: ${data.reference_code}"
            },
            {
              type: "TextBody",
              text: "${data.confirmation_message}"
            },
            {
              type: "Footer",
              label: "Done",
              "on-click-action": {
                name: "complete",
                payload: {
                  reference_code: "${data.reference_code}",
                  receipt_url: "${data.receipt_url}"
                }
              }
            }
          ]
        }
      }
    ]
  };
}

export {
  compileMetaFlowJson
};

export default {
  compileMetaFlowJson
};