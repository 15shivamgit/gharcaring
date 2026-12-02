/** Indian mobile numbers in E.164: +91 followed by 10 digits starting 6–9. */
export const E164_IN = /^\+91[6-9]\d{9}$/;

export function isIndianMobileE164(phone: string): boolean {
  return E164_IN.test(phone);
}

/** `9876543210` → `+919876543210` (input already validated as 10 digits). */
export function toE164(tenDigits: string): string {
  return `+91${tenDigits}`;
}

/** Placeholder email Better Auth needs for phone sign-up (`.invalid` is a reserved TLD). */
export function placeholderEmail(phoneE164: string): string {
  return `${phoneE164.replace(/^\+/, "")}@phone.gharcare.invalid`;
}
