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
 * Generic phone input — no country picker, accepts any country's number.
 * Digits only (an optional leading "+" is kept), 7-15 digits (the real-world
 * range across countries), no fixed length or starting-digit rule.
 */
export function sanitizeAnyPhoneInput(value: string | null | undefined): string {
  const raw = String(value ?? "").trim();
  const hasPlus = raw.startsWith("+");
  const digits = raw.replace(/\D/g, "").slice(0, 15);
  return hasPlus && digits ? `+${digits}` : digits;
}

export function anyPhoneError(
  value: string | null | undefined,
  { required = true }: { required?: boolean } = {},
): string | null {
  const digits = sanitizeAnyPhoneInput(value).replace(/\D/g, "");
  if (!digits) return required ? "Phone number is required" : null;
  if (digits.length < 7 || digits.length > 15) return "Enter a valid phone number";
  return null;
}
