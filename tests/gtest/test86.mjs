// Privacy-safe usage counters: fixed allowlist, in-memory IP throttling, aggregate-only persistence and owner-only reads.
import assert from "node:assert/strict";
import { usageCount } from "../../src/count.js";

const saved = new Map(), batches = [], waits = [];
const store = {
  async addCounts(batch) {
    batches.push(batch);
    for (const r of batch) {
      const k = r.day + ":" + r.app + ":" + r.action;
      saved.set(k, (saved.get(k) || 0) + r.count);
    }
  },
  async getCounts(days) {
    return [...saved].map(([k, count]) => {
      const [day, app, action] = k.split(":");
      return { day, app, action, count };
    });
  },
};
const deps = {
  session: async (req) => req.headers.get("x-test-owner") === "yes" ? "vigil-session" : null,
  store: () => store,
  json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
    status, headers: { "content-type": "application/json", ...headers },
  }),
};
const ctx = { waitUntil: (p) => waits.push(p) };
const post = (app, action, ip = "198.51.100.10") => usageCount(new Request("https://mentifaber.org/api/count", {
  method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip },
  body: JSON.stringify({ app, action }),
}), {}, ctx, deps);

const allowed = [
  ["autofaber", "answer"], ["frontdoor", "chat"], ["incase", "card-made"],
  ["care", "circle-made"], ["checkin", "set"], ["letters", "sealed"],
];
for (const [app, action] of allowed) assert.equal((await post(app, action)).status, 202);
assert.equal((await post("house", "record-saved")).status, 400, "House remains local-only");
assert.equal((await post("autofaber", "made-up")).status, 400, "unknown actions are rejected");
assert.equal(waits.length, 1, "several events share one delayed batch flush");
await new Promise((resolve) => setTimeout(resolve, 1100));
await Promise.all(waits.splice(0));
assert.equal(batches.length, 1, "one Store call batches the six distinct actions");
assert.equal(batches[0].length, 6);
for (const row of batches[0]) {
  assert.deepEqual(Object.keys(row).sort(), ["action", "app", "count", "day"], "only daily aggregate fields are persisted");
  assert.equal(row.count, 1);
}
assert.equal(saved.size, 6);

for (let i = 0; i < 30; i++) assert.equal((await post("autofaber", "answer", "203.0.113.55")).status, 202);
const limited = await post("autofaber", "answer", "203.0.113.55");
assert.equal(limited.status, 429, "the 31st request in one minute is throttled");
assert.equal(limited.headers.get("retry-after"), "60");
await new Promise((resolve) => setTimeout(resolve, 1100));
await Promise.all(waits.splice(0));
assert.equal(saved.get(new Date().toISOString().slice(0, 10) + ":autofaber:answer"), 31);

const denied = await usageCount(new Request("https://mentifaber.org/api/count?days=28"), {}, ctx, deps);
assert.equal(denied.status, 401, "counter reads require Vigil");
const read = await usageCount(new Request("https://mentifaber.org/api/count?days=28", {
  headers: { "x-test-owner": "yes" },
}), {}, ctx, deps);
assert.equal(read.status, 200);
assert.equal((await read.json()).counts.length, 6);
assert.equal((await usageCount(new Request("https://mentifaber.org/api/count?days=999", {
  headers: { "x-test-owner": "yes" },
}), {}, ctx, deps)).status, 400);

console.log("  ✓ six allowed actions only; House excluded; IP throttling is transient; daily aggregates batch; reads are owner-only");
