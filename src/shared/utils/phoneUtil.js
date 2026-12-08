/**
 * Canonical phone number normalizer shared across Excel imports, CRM, and WhatsApp dispatch.
 */
export function cleanPhone(phone, defaultCountryCode = "91") {
  if (!phone) return "";
  let digits = String(phone).replace(/\D/g, "");

  if (digits.startsWith("0")) {
    digits = digits.substring(1);
  }

  if (digits.length === 10 && defaultCountryCode) {
    digits = `${defaultCountryCode}${digits}`;
  }

  return digits;
}

export default { cleanPhone };
