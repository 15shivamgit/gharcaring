/**
 * JSON for an inline `<script type="application/ld+json">` (P8-T05). The data can hold text staff
 * typed in the CMS, so every character that could end the script element or start markup is
 * written as a JSON escape: `</script><script>…` stays text. U+2028 / U+2029 are escaped too
 * (old JavaScript parsers treat them as line ends).
 */
export function jsonLdHtml(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
