/**
 * Replaces `{name}` placeholders in a translated string.
 * Unknown placeholders are left as-is so missing values are visible in review.
 */
export function fmt(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}
