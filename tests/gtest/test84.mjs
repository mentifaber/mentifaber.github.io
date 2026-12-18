// Baseline security headers: the Worker wrapper covers static, API and sealed-page responses,
// preserves route-owned values, and leaves WebSocket upgrades completely untouched.
import assert from "node:assert/strict";
import { withSecurityHeaders } from "../../src/security-headers.js";
let n = 0; const ok = (m) => console.log("  ✓ " + ++n + " " + m);
const expected = (r) => {
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
};

// These represent the three response families returned by worker.serve().
for (const [name, response] of [
  ["static asset", new Response("asset", { headers: { "content-type": "text/css" } })],
  ["API JSON", new Response('{"ok":true}', { headers: { "content-type": "application/json" } })],
  ["sealed page", new Response("<html>locked</html>", { headers: { "content-type": "text/html", "cache-control": "no-store" } })],
]) {
  const originalBody = await response.clone().text();
  const out = withSecurityHeaders(response);
  expected(out);
  assert.equal(out.status, 200);
  assert.equal(await out.text(), originalBody);
  ok(name + " carries both baseline headers");
}

const owned = withSecurityHeaders(new Response("route", { headers: {
  "x-content-type-options": "same-origin-custom",
  "referrer-policy": "no-referrer",
} }));
assert.equal(owned.headers.get("x-content-type-options"), "same-origin-custom");
assert.equal(owned.headers.get("referrer-policy"), "no-referrer");
ok("route-set values are not overwritten");

const upgrade = { status: 101, headers: new Headers({ upgrade: "websocket" }), body: null, marker: "original" };
assert.equal(withSecurityHeaders(upgrade), upgrade, "101 response passes through by identity");
assert.equal(upgrade.headers.has("x-content-type-options"), false);
assert.equal(upgrade.headers.has("referrer-policy"), false);
ok("101 WebSocket upgrade passes through untouched");
console.log("security headers: all checks passed");
