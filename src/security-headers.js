// Add the two baseline browser-hardening headers to every Worker response.
// Route-specific values win, and WebSocket upgrades must retain their original response.
export function withSecurityHeaders(response) {
  if (response.status === 101) return response;
  const headers = new Headers(response.headers);
  if (!headers.has("x-content-type-options")) headers.set("X-Content-Type-Options", "nosniff");
  if (!headers.has("referrer-policy")) headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
