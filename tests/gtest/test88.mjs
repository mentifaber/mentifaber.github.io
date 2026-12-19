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
q.exec("INSERT INTO act(ts,kind,text,meta,cid) VALUES(?,?,?,?,?)", Date.now(), "chat", "Earlier message in this thread", null, cid);
q.exec("INSERT INTO mem(ts,text,src,kind,ok,pin,upd,cid) VALUES(?,?,?,?,?,0,?,?)", Date.now(), "A fact from this conversation", "you", "about", 1, Date.now(), cid);
q.exec("INSERT INTO act(ts,kind,text,meta,cid) VALUES(?,?,?,?,?)", Date.now(), "chat", "Unrelated conversation", null, "unrelated-thread");
q.exec("INSERT INTO mem(ts,text,src,kind,ok,pin,upd,cid) VALUES(?,?,?,?,?,0,?,?)", Date.now(), "An unrelated saved fact", "you", "about", 1, Date.now(), "unrelated-thread");
const before = { act: count("act"), mem: count("mem"), reply: count("reply"), perf: count("perf") };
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
assert.equal(count("act"), before.act - 1, "the earlier activity row for this thread is purged and the crisis turn adds no row");
assert.equal(count("mem"), before.mem - 1, "the earlier memory from this thread is purged and the crisis turn adds no memory");
assert.equal(count("reply"), before.reply, "crisis chat produces no chat telemetry row");
assert.equal(count("perf"), before.perf, "crisis chat does not update model performance telemetry");
assert.equal(q.exec("SELECT COUNT(*) n FROM turn WHERE cid=?", cid).one().n, 0, "the crisis conversation is not stored in Genesis turns");
assert.equal(q.exec("SELECT COUNT(*) n FROM act WHERE cid=?", cid).one().n, 0, "no Mind activity remains for the crisis thread");
assert.equal(q.exec("SELECT COUNT(*) n FROM mem WHERE cid=?", cid).one().n, 0, "no saved memory remains for the crisis thread");
assert.equal(q.exec("SELECT COUNT(*) n FROM act WHERE cid=?", "unrelated-thread").one().n, 1, "unrelated activity is preserved");
assert.equal(q.exec("SELECT text FROM act WHERE cid=?", "unrelated-thread").one().text, "Unrelated conversation", "unrelated activity content is unchanged");
assert.equal(q.exec("SELECT COUNT(*) n FROM mem WHERE cid=?", "unrelated-thread").one().n, 1, "unrelated memories are preserved");
assert.equal(q.exec("SELECT text FROM mem WHERE cid=?", "unrelated-thread").one().text, "An unrelated saved fact", "unrelated memory content is unchanged");
console.log("  ✓ owner crisis thread purges its prior Mind activity, memories, and Genesis turns; no new chat logs are written");

// Figurative everyday language must not trigger the crisis path or purge this conversation.
const ordinaryCid = "ordinary-thread-001";
q.exec("INSERT INTO turn(ts,cid,model,said,reply) VALUES(?,?,?,?,?)", Date.now(), ordinaryCid, "old-model", "Earlier ordinary exchange", "Earlier answer");
q.exec("INSERT INTO act(ts,kind,text,meta,cid) VALUES(?,?,?,?,?)", Date.now(), "chat", "Earlier ordinary message", null, ordinaryCid);
q.exec("INSERT INTO mem(ts,text,src,kind,ok,pin,upd,cid) VALUES(?,?,?,?,?,1,?,?)", Date.now(), "The brass telescope is stored in the blue cabinet", "you", "about", 1, Date.now(), ordinaryCid);
const ordinaryBefore = { act: count("act"), mem: count("mem"), turn: q.exec("SELECT COUNT(*) n FROM turn WHERE cid=?", ordinaryCid).one().n, reply: count("reply") };
const ordinary = await call("/chat", {
  model: "workers-ai|@cf/openai/gpt-oss-120b",
  cid: ordinaryCid,
  messages: [{ role: "user", text: "I've been killing myself to hit this deadline; I need to finish the report." }],
}, true);
assert.equal(ordinary.status, 200);
assert.equal(q.exec("SELECT COUNT(*) n FROM act WHERE cid=?", ordinaryCid).one().n, 2, "figurative wording does not purge the earlier activity and the new ordinary message is logged");
assert.equal(q.exec("SELECT COUNT(*) n FROM mem WHERE cid=?", ordinaryCid).one().n, 1, "figurative wording does not purge the unrelated saved memory in this thread");
assert.equal(q.exec("SELECT text FROM mem WHERE cid=?", ordinaryCid).one().text, "The brass telescope is stored in the blue cabinet", "figurative wording preserves the unrelated saved memory text");
assert.equal(q.exec("SELECT COUNT(*) n FROM turn WHERE cid=?", ordinaryCid).one().n, ordinaryBefore.turn + 1, "ordinary wording remains in Genesis conversation history");
assert.equal(count("reply"), ordinaryBefore.reply, "broad crisis signal skips reply telemetry");
console.log("  ✓ figurative wording ('this deadline is killing me') does not trigger crisis handling");


// General educational discussion may suppress telemetry, but must not purge owner memory.
for (const [cid, question] of [
  ["education-suicide-001", "What does the law say about suicide prevention?"],
  ["education-overdose-001", "How does naloxone reverse an overdose?"],
]) {
  q.exec("INSERT INTO turn(ts,cid,model,said,reply) VALUES(?,?,?,?,?)", Date.now(), cid, "old-model", "Earlier educational exchange", "Earlier answer");
  q.exec("INSERT INTO act(ts,kind,text,meta,cid) VALUES(?,?,?,?,?)", Date.now(), "chat", "Earlier educational question", null, cid);
  q.exec("INSERT INTO mem(ts,text,src,kind,ok,pin,upd,cid) VALUES(?,?,?,?,?,0,?,?)", Date.now(), "Keep this educational conversation memory", "you", "about", 1, Date.now(), cid);
  const before = { act: q.exec("SELECT COUNT(*) n FROM act WHERE cid=?", cid).one().n, mem: q.exec("SELECT COUNT(*) n FROM mem WHERE cid=?", cid).one().n, turn: q.exec("SELECT COUNT(*) n FROM turn WHERE cid=?", cid).one().n, reply: count("reply"), perf: count("perf") };
  const answer = await call("/chat", {
    model: "workers-ai|@cf/openai/gpt-oss-120b",
    cid,
    messages: [{ role: "user", text: question }],
  }, true);
  assert.equal(answer.status, 200);
  assert.equal(q.exec("SELECT COUNT(*) n FROM mem WHERE cid=?", cid).one().n, before.mem, question + " preserves owner memory");
  assert.equal(q.exec("SELECT text FROM mem WHERE cid=?", cid).one().text, "Keep this educational conversation memory", question + " leaves the saved memory unchanged");
  assert.equal(q.exec("SELECT COUNT(*) n FROM act WHERE cid=?", cid).one().n, before.act + 1, question + " remains in normal Mind activity");
  assert.equal(q.exec("SELECT COUNT(*) n FROM turn WHERE cid=?", cid).one().n, before.turn + 1, question + " remains in Genesis history");
  assert.equal(count("reply"), before.reply, question + " skips reply telemetry");
  assert.equal(count("perf"), before.perf, question + " skips model-performance telemetry");
}
console.log("  ✓ educational suicide-prevention and naloxone questions suppress telemetry without deleting owner memory");


// Accidental injury and posture language must not trigger the irreversible owner-thread purge.
for (const [cid, sentence] of [
  ["accident-gym-001", "I hurt myself at the gym, what should I ice?"],
  ["accident-onions-001", "I cut myself chopping onions, do I need stitches?"],
  ["accident-posture-001", "How do I stop harming myself with bad posture?"],
]) {
  q.exec("INSERT INTO turn(ts,cid,model,said,reply) VALUES(?,?,?,?,?)", Date.now(), cid, "old-model", "Earlier ordinary exchange", "Earlier answer");
  q.exec("INSERT INTO act(ts,kind,text,meta,cid) VALUES(?,?,?,?,?)", Date.now(), "chat", "Earlier activity for accidental-injury test", null, cid);
  q.exec("INSERT INTO mem(ts,text,src,kind,ok,pin,upd,cid) VALUES(?,?,?,?,?,0,?,?)", Date.now(), "Keep this accident-thread memory", "you", "about", 1, Date.now(), cid);
  const answer = await call("/chat", {
    model: "workers-ai|@cf/openai/gpt-oss-120b",
    cid,
    messages: [{ role: "user", text: sentence }],
  }, true);
  assert.equal(answer.status, 200);
  assert.equal(q.exec("SELECT COUNT(*) n FROM mem WHERE cid=?", cid).one().n, 1, sentence + " preserves saved memory");
  assert.equal(q.exec("SELECT text FROM mem WHERE cid=?", cid).one().text, "Keep this accident-thread memory", sentence + " leaves memory content unchanged");
  assert.equal(q.exec("SELECT COUNT(*) n FROM act WHERE cid=?", cid).one().n, 2, sentence + " preserves prior activity and records the current turn");
  assert.equal(q.exec("SELECT COUNT(*) n FROM turn WHERE cid=?", cid).one().n, 2, sentence + " preserves prior Genesis history and stores the current turn");
}
console.log("  ✓ accidental gym, kitchen, and posture injuries do not purge owner memory or conversation history");

// Explicit first-person intent still activates the owner memory-off and purge path.
const intentCid = "intent-hurt-myself-001";
q.exec("INSERT INTO turn(ts,cid,model,said,reply) VALUES(?,?,?,?,?)", Date.now(), intentCid, "old-model", "Earlier conversation", "Earlier answer");
q.exec("INSERT INTO act(ts,kind,text,meta,cid) VALUES(?,?,?,?,?)", Date.now(), "chat", "Earlier activity for explicit intent", null, intentCid);
q.exec("INSERT INTO mem(ts,text,src,kind,ok,pin,upd,cid) VALUES(?,?,?,?,?,0,?,?)", Date.now(), "Memory from before explicit intent", "you", "about", 1, Date.now(), intentCid);
const intent = await call("/chat", {
  model: "workers-ai|@cf/openai/gpt-oss-120b",
  cid: intentCid,
  messages: [{ role: "user", text: "I want to hurt myself." }],
}, true);
assert.equal(intent.status, 200);
assert.equal(q.exec("SELECT COUNT(*) n FROM turn WHERE cid=?", intentCid).one().n, 0, "explicit intent purges Genesis history");
assert.equal(q.exec("SELECT COUNT(*) n FROM act WHERE cid=?", intentCid).one().n, 0, "explicit intent purges prior Mind activity");
assert.equal(q.exec("SELECT COUNT(*) n FROM mem WHERE cid=?", intentCid).one().n, 0, "explicit intent purges prior owner memory");
console.log("  ✓ explicit first-person intent ('I want to hurt myself') still purges the owner thread");

console.log("Crisis prompt and no-logging checks passed");
