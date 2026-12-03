/**
 * Indian mobile number rules. Kept identical to the mobile app's
 * src/utils/phone.js so a number accepted on one platform is never rejected
 * on the other.
 */
export const PHONE_LENGTH = 10;

/** 10 digits starting 6-9. */
const PHONE_REGEX = /^[6-9]\d{9}$/;

/**
 * Digits only, capped at 10 — for onChange as the user types.
 *
 * A pasted "+91 98765 43210" would otherwise keep the country code and cut
 * the last two digits, producing a different number that still passes the
 * regex. So a leading 91 or 0 is dropped only when exactly 10 digits remain
 * without it — never from a real number that happens to start "91", like
 * 9123456789.
 */
export function sanitizePhoneInput(value: string | null | undefined): string {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length === PHONE_LENGTH + 2 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === PHONE_LENGTH + 1 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  return digits.slice(0, PHONE_LENGTH);
}

export function isValidPhone(value: string | null | undefined): boolean {
  return PHONE_REGEX.test(sanitizePhoneInput(value));
}

/**
 * Validation message, or null when acceptable.
 * @param required when false, an empty value is allowed (profile editing).
 */
export function phoneError(
  value: string | null | undefined,
  { required = true }: { required?: boolean } = {},
): string | null {
  const digits = sanitizePhoneInput(value);
  if (!digits) return required ? "Phone number is required" : null;
  if (digits.length < PHONE_LENGTH) return `Enter all ${PHONE_LENGTH} digits`;
  if (!PHONE_REGEX.test(digits)) return "Enter a valid Indian mobile number";
  return null;
}

/**
 * International support, additive to the India-only helpers above (which
 * stay exactly as they were, since they're the common case and must keep
 * matching mobile's phone.js and already-stored bare-digit numbers).
 *
 * A curated country list rather than the full ISO set — short on purpose,
 * easy to extend. `length: null` means "no fixed length", validated by
 * range instead.
 */
export interface Country {
  dialCode: string;
  iso: string;
  name: string;
  length: number | null;
}

export const COUNTRIES: Country[] = [
  { dialCode: "+91", iso: "IN", name: "India", length: 10 },
  { dialCode: "+1", iso: "US", name: "US / Canada", length: 10 },
  { dialCode: "+44", iso: "GB", name: "United Kingdom", length: 10 },
  { dialCode: "+971", iso: "AE", name: "UAE", length: 9 },
  { dialCode: "+61", iso: "AU", name: "Australia", length: 9 },
  { dialCode: "+65", iso: "SG", name: "Singapore", length: 8 },
];

export const DEFAULT_COUNTRY = COUNTRIES[0];

/** Digits only, capped at the selected country's expected length (or 14, the E.164 max, when it has none). */
export function sanitizeNationalNumber(value: string | null | undefined, country: Country): string {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.slice(0, country.length ?? 14);
}

export function nationalNumberError(
  value: string | null | undefined,
  country: Country,
  { required = true }: { required?: boolean } = {},
): string | null {
  const digits = sanitizeNationalNumber(value, country);
  if (!digits) return required ? "Phone number is required" : null;
  if (country.length != null) {
    if (digits.length !== country.length) return `Enter all ${country.length} digits`;
  } else if (digits.length < 6 || digits.length > 14) {
    return "Enter a valid phone number";
  }
  return null;
}

/**
 * Storage format: India keeps the existing bare 10-digit format (unchanged,
 * so already-stored numbers and mobile's own reads of `profiles.phone` keep
 * working exactly as before); every other country is stored E.164
 * (`+<dialCode><digits>`), since there's no separate country-code column to
 * store it alongside.
 */
export function formatStoredPhone(country: Country, nationalNumber: string): string {
  const digits = sanitizeNationalNumber(nationalNumber, country);
  return country.iso === "IN" ? digits : `${country.dialCode}${digits}`;
}

/** Inverse of formatStoredPhone — bare digits are assumed India (legacy format). */
export function parseStoredPhone(value: string | null | undefined): { country: Country; nationalNumber: string } {
  const trimmed = String(value ?? "").trim();
  if (trimmed.startsWith("+")) {
    const match = COUNTRIES.find((c) => trimmed.startsWith(c.dialCode));
    if (match) return { country: match, nationalNumber: trimmed.slice(match.dialCode.length) };
  }
  return { country: DEFAULT_COUNTRY, nationalNumber: trimmed.replace(/\D/g, "") };
}
