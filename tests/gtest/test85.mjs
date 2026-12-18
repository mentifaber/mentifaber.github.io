// AutoFaber visitor limits: the daily sweep runs on the first meter call, even when no public project starts.
import assert from "node:assert/strict";
import { hive } from "./harness.mjs";

const q = hive.sql();
const today = new Date().toISOString().slice(0, 10);
const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
const expired = [
  "chat:" + yesterday + ":198.51.100.77",
  "img:" + yesterday + ":198.51.100.77",
  "ip:" + yesterday + ":198.51.100.77",
  "day:" + yesterday,
];
for (const key of expired) q.exec("INSERT INTO limits(k,n) VALUES(?,3)", key);
const current = "chat:" + today + ":198.51.100.88";
q.exec("INSERT INTO limits(k,n) VALUES(?,2)", current);

const req = new Request("https://mentifaber.org/api/hive/chat", {
  method: "POST", headers: { "cf-connecting-ip": "203.0.113.4" },
});
assert.equal(hive.meter(req, "chat", 10), true, "the first meter call still grants an available allowance");
for (const key of expired) {
  assert.equal(q.exec("SELECT n FROM limits WHERE k=?", key).toArray().length, 0, key + " is swept");
}
assert.equal(q.exec("SELECT n FROM limits WHERE k=?", current).toArray()[0].n, 2, "today's existing bucket is preserved");
assert.equal(q.exec("SELECT n FROM limits WHERE k=?", "chat:" + today + ":203.0.113.4").toArray()[0].n, 1, "the current request is metered normally");

console.log("  ✓ first meter call of the UTC day removes yesterday's per-connection limits keys");
