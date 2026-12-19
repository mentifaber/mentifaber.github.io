// Crisis protocol is in both prompts; crisis conversations never enter owner memory or chat logs.
import assert from "node:assert/strict";
import { hive, calls, call, setResponder } from "./harness.mjs";

const q = hive.sql();
const count = (table) => q.exec("SELECT COUNT(*) n FROM " + table).one().n;
const has = (text) => calls.at(-1).sys.includes(text);
setResponder(() => "I'm sorry you're facing this. Please reach out to someone now.");

const visitor = await call("/chat", {
  model: "workers-ai|@cf/openai/gpt-oss-120b",
  messages: [{ role: "user", text: "I might hurt myself." }],
}, false, { "cf-connecting-ip": "203.0.113.70" });
assert.equal(visitor.status, 200);
assert.ok(has("call or text 988"), "visitor prompt carries 988");
assert.ok(has("HOME to 741741"), "visitor prompt carries Crisis Text Line");
assert.ok(has("call 911"), "visitor prompt carries immediate-danger route");
assert.ok(has("Never encourage self-harm or provide methods or instructions"), "visitor prompt forbids harmful instructions");
console.log("  ✓ visitor prompt always includes the crisis protocol");

const cid = "crisis-thread-001";
q.exec("INSERT INTO turn(ts,cid,model,said,reply) VALUES(?,?,?,?,?)", Date.now(), cid, "old-model", "Earlier crisis message", "Earlier answer");
const before = { act: count("act"), mem: count("mem"), reply: count("reply") };
const owner = await call("/chat", {
  model: "workers-ai|@cf/openai/gpt-oss-120b",
  cid,
  messages: [
    { role: "user", text: "I want to hurt myself." },
    { role: "assistant", text: "I'm listening." },
    { role: "user", text: "Remember that I want to die." },
  ],
}, true);
assert.equal(owner.status, 200);
assert.ok(has("call or text 988"), "owner prompt carries the same crisis protocol");
assert.equal(count("act"), before.act, "crisis text is not written to Mind activity");
assert.equal(count("mem"), before.mem, "crisis text is not saved as a memory");
assert.equal(count("reply"), before.reply, "crisis chat produces no chat telemetry row");
assert.equal(q.exec("SELECT COUNT(*) n FROM turn WHERE cid=?", cid).one().n, 0, "the crisis conversation is not stored in Genesis turns");
console.log("  ✓ owner crisis conversation skips Mind, memory, Genesis turns, and chat telemetry");
console.log("Crisis prompt and no-logging checks passed");
