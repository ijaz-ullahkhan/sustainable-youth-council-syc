/** Contents of the _headers file read by Cloudflare Pages and Netlify. The local server applies the same rules. */
export function securityHeaders(apiUrl: string): Record<string, string> {
  const api = /^https:/.test(apiUrl) ? ` ${new URL(apiUrl).origin}` : '';
  return {
    'Content-Security-Policy': [
      "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "manifest-src 'self'", "worker-src 'self'",
      `img-src 'self' blob: data:${api}`, `connect-src 'self'${api}`, "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'geolocation=(), microphone=(), payment=()',
    'Strict-Transport-Security': 'max-age=31536000',
  };
}
export const headersFile = (apiUrl: string) =>
  `/*\n${Object.entries(securityHeaders(apiUrl)).map(([k, v]) => `  ${k}: ${v}`).join('\n')}\n/_astro/*\n  Cache-Control: public, max-age=31536000, immutable\n`;
