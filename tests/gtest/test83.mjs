// Pilotfish/List-It mood throttling: one ten-post window per authenticated user, before writes or push fan-out.
import assert from "node:assert/strict";
import { mood } from "../../src/mood.js";

const buckets = new Map(), writes = [], pushes = [];
let currentUser = "anders", authenticated = true, vapidCalls = 0;
const store = {
  async hit(key, limit, windowMs) {
    const now = Date.now(); let r = buckets.get(key);
    if (!r || r.until < now) r = { n: 0, until: now + windowMs };
    r.n++; buckets.set(key, r); return r.n <= limit;
  },
  async getMoods() { return writes.slice(); },
  async addMood(app, entry) { writes.unshift(entry); return writes.slice(); },
  async vapid() { vapidCalls++; return "vapid"; },
  async lsubs() { return [{ id: "adrianna", user: "adrianna" }, { id: "anders", user: "anders" }]; },
  async dropLSub() {},
};
const deps = {
  LISTS: new Set(["listit"]),
  sessionRec: async () => authenticated ? { user: currentUser } : null,
  store: () => store,
  json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
    status, headers: { "content-type": "application/json", ...headers },
  }),
  sendPush: async (sub, vapid, urgency) => { pushes.push({ sub: sub.id, urgency }); return 201; },
};
const post = (device = "one", kind = "talk") => mood(new Request("https://mentifaber.org/api/mood/listit", {
  method: "POST", headers: { "content-type": "application/json", "x-test-device": device },
  body: JSON.stringify({ kind, feel: ["happy"], note: kind === "urgent" ? "Need help" : "" }),
}), {}, "listit", deps);

for (let i = 0; i < 10; i++) assert.equal((await post(i % 2 ? "phone" : "desktop")).status, 200);
assert.equal(writes.length, 10); assert.equal(pushes.length, 10); assert.equal(vapidCalls, 10);
const over = await post("second-device");
assert.equal(over.status, 429);
assert.equal(over.headers.get("retry-after"), "600");
assert.equal((await over.json()).error, "Too many tries — wait a few minutes");
assert.equal(writes.length, 10, "the throttled post is not written");
assert.equal(pushes.length, 10, "the throttled post sends no push");
assert.equal(vapidCalls, 10, "the throttled post does not even load push credentials");
assert.equal([...buckets.keys()].filter(k => k === "mood:listit:anders").length, 1, "devices share the authenticated user's bucket");
console.log("  ✓ ten mood posts per user per ten minutes; the next is 429 with no write or push");

currentUser = "adrianna";
assert.equal((await post()).status, 200, "the other user has an independent bucket");
assert.equal(writes.length, 11); assert.equal(pushes.length, 11);
console.log("  ✓ users have independent mood buckets");

const before = buckets.size;
assert.equal((await mood(new Request("https://mentifaber.org/api/mood/listit"), {}, "listit", deps)).status, 200, "GET reads remain unaffected");
assert.equal(buckets.size, before, "GET does not consume a post bucket");
authenticated = false;
assert.equal((await post()).status, 401, "unauthenticated mood posts are rejected before throttling");
console.log("  ✓ GET and unauthenticated requests do not consume the mood-post limit");


// Urgent posts have an independent, tighter allowance and survive an exhausted chat bucket.
authenticated = true;
currentUser = "anders";
const chatBucketBeforeUrgent = buckets.get("mood:listit:anders").n;
for (let i = 0; i < 5; i++) assert.equal((await post("urgent-device-" + i, "urgent")).status, 200);
assert.equal(buckets.get("mood-urgent:listit:anders").n, 5);
const urgentOver = await post("urgent-six", "urgent");
assert.equal(urgentOver.status, 429, "the sixth urgent post is throttled");
assert.equal(urgentOver.headers.get("retry-after"), "600");
assert.equal((await urgentOver.json()).error, "Too many tries — wait a few minutes");
assert.equal(buckets.get("mood:listit:anders").n, chatBucketBeforeUrgent, "urgent does not consume the shared chat bucket");
assert.equal(writes.length, 16, "the urgent throttle does not write another mood");
assert.equal(pushes.length, 16, "the urgent throttle does not send another push");
console.log("  ✓ urgent has its own five-post bucket and remains available after the shared chat bucket is exhausted");
