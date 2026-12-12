/**
 * Content Security Policy — nonce-based CSP headers
 *
 * Generates per-request CSP with a cryptographic nonce.
 * The nonce is generated in middleware and passed to pages via
 * the <meta> tag / script tag so inline scripts can be allowed
 * selectively rather than blanket 'unsafe-inline'.
 */

/**
 * Generate a cryptographically random nonce string.
 * Uses Web Crypto (globalThis.crypto.getRandomValues) instead of Node's
 * crypto.randomBytes so this module also works in the Edge runtime —
 * middleware.ts runs in Edge where `node:crypto` is unavailable.
 */
export function generateNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  // Base64-encode without Buffer (also unavailable in Edge).
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}

/**
 * Build CSP header value for a given nonce.
 * In development, 'unsafe-eval' is added for HMR / hot reload.
 *
 * AUDIT FIX (M10, 2026-07-02): Added 'unsafe-inline' to script-src.
 *
 * WHY 'unsafe-inline' MUST STAY (re-reviewed 2026-12-12 on Next.js 15.5.28):
 *  1. The root layout (src/app/layout.tsx) renders its own inline scripts (font
 *     flipper, next-themes init) as plain <script> elements without a nonce.
 *     CSP3 ignores 'unsafe-inline' whenever a nonce is present, so adding a
 *     nonce to script-src would block them.
 *  2. Tagging those scripts with the per-request nonce requires reading
 *     headers() in the root layout, which forces every page dynamic and breaks
 *     the Capacitor static export ("used headers" on every page).
 *  3. Third-party inline snippets (PayPal) are outside our control.
 * Next.js 15 does propagate a nonce from the CSP header to its own RSC
 * scripts, but it cannot fix (1)-(3), and removing 'unsafe-inline' without
 * browser verification of the payment and mobile flows would be an unproven
 * regression. The nonce plumbing is therefore kept (x-nonce header) so a
 * future layout change can move the inline scripts to external files and
 * adopt nonce-only script-src. Until then this is a documented residual risk,
 * not an oversight.
 */
export function getCspHeaders(_nonce: string) {
  // `_nonce` is retained (unused) so middleware can keep generating a
  // per-request nonce and passing the x-nonce header: the plumbing is ready
  // for the layout changes described above.
  const isDev = process.env.NODE_ENV === 'development'

  return {
    'Content-Security-Policy': [
      `default-src 'self'`,
      // 'unsafe-inline' required: see the getCspHeaders doc comment above for
      // the exact reasons (non-nonced inline scripts in the root layout,
      // Capacitor static export, third-party snippets). The nonce is
      // deliberately NOT in script-src: per CSP3 a nonce makes
      // 'unsafe-inline' ignored, which would block those scripts.
      `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''} 'wasm-unsafe-eval' https://static.cloudflareinsights.com https://www.paypal.com https://*.paypal.com https://*.paypalobjects.com`,
      `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net`,
      `font-src 'self' https://fonts.gstatic.com`,
      `img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://*.mapbox.com https://server.arcgisonline.com https://*.arcgisonline.com https://gibs.earthdata.nasa.gov https://*.basemaps.cartocdn.com https://*.paypalobjects.com`,
      `connect-src 'self' ${isDev ? 'ws://localhost:* http://localhost:*' : ''} wss: https: https://static.cloudflareinsights.com https://www.paypal.com https://*.paypal.com`,
      // Web Bluetooth is gated by Permissions-Policy (set in middleware), NOT
      // a CSP directive — 'bluetooth' is not a valid CSP source and Chrome
      // logs "Unrecognized Content-Security-Policy directive" for it.
      `worker-src 'self' blob:`,
      `frame-src 'self' https://www.paypal.com https://*.paypal.com`,
      `object-src 'none'`,
      `base-uri 'self'`,
      `form-action 'self'`,
      `frame-ancestors 'none'`,
      `upgrade-insecure-requests`,
    ].join('; '),
  }
}
