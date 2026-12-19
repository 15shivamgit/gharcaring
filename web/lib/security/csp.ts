/*
 * Content-Security-Policy for every page (P8-T05, guides/05 §4, DECISIONS ADR-036).
 *
 * No nonces: a nonce makes every page dynamic and switches off the static shells / partial
 * prerendering the app relies on for speed (Next.js CSP guide). So scripts keep 'unsafe-inline'
 * (Next's inline flight data, the colour-mode script, the opt-in tracking tags), and the policy
 * does the rest: only our own origin plus Razorpay Checkout and the two opt-in tracking tags may
 * load scripts, frames or receive data (and Ola's map server may be fetched from, P4-T03); no plugins, no <base> hijack, forms post only to us, and
 * no other site may frame the app.
 */

const RAZORPAY = "https://*.razorpay.com";
const GOOGLE_TAG = ["https://www.googletagmanager.com", "https://*.google-analytics.com", "https://*.analytics.google.com"];
const META_PIXEL = ["https://connect.facebook.net", "https://www.facebook.com"];
/** Ola's vector map (P4-T03): style, sprite, fonts and tiles, fetched by MapLibre (and its worker). */
const OLA_MAPS = "https://api.olamaps.io";

export function contentSecurityPolicy({ dev = false, https = false }: { dev?: boolean; https?: boolean } = {}): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : []), "https://checkout.razorpay.com", "https://www.googletagmanager.com", "https://connect.facebook.net"],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", RAZORPAY, ...GOOGLE_TAG, "https://www.facebook.com"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...(dev ? ["ws:"] : []), RAZORPAY, ...GOOGLE_TAG, ...META_PIXEL, OLA_MAPS],
    "frame-src": [RAZORPAY],
    "worker-src": ["'self'"],
    "manifest-src": ["'self'"],
    "media-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  const policy = Object.entries(directives).map(([name, values]) => `${name} ${values.join(" ")}`);
  // Only on an https site: on http://localhost it would send every request to https.
  if (https) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}
