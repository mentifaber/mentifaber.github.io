// The front-door note is opt-in and visitor-only: a normal visitor chat and every owner chat stay unchanged.
import assert from "node:assert/strict";
const H = await import("./harness.mjs");
const { calls } = H;
const MODEL = "workers-ai|@cf/openai/gpt-oss-120b";
const DOOR_NOTE = "You are answering at the front door of mentifaber.org, the workshop of Anders Powell";
H.setResponder(() => "A short answer.");

const chat = async (door, owner = false) => {
  const before = calls.length;
  const result = await H.call("/chat", {
    model: MODEL,
    ...(door === undefined ? {} : { door }),
    messages: [{ role: "user", text: "What is this place?" }],
  }, owner, { "cf-connecting-ip": owner ? "" : "203.0.113.42" });
  assert.equal(result.status, 200);
  assert.ok(calls.length > before, "the model was called");
  return calls.at(-1).sys;
};

const visitorDoor = await chat(true, false);
assert.ok(visitorDoor.includes(DOOR_NOTE), "visitor with door: true gets Idris's final note");
assert.ok(visitorDoor.includes("Use only the words given here for what Mentifaber is. Do not add labels like open-source, community-focused, platform, mind-lab, or wellness, and do not make claims about price or payment. If you describe the workshop, keep its central promise: minds and tools built to belong to the people who use them."), "visitor doorman note includes Idris's exact no-labels rule");
console.log("  ✓ visitor with door: true gets the doorman note");

const visitorNormal = await chat(undefined, false);
assert.ok(!visitorNormal.includes(DOOR_NOTE), "visitor without the true flag gets no doorman note");
console.log("  ✓ visitor without door: true gets no doorman note");

const ownerDoor = await chat(true, true);
assert.ok(!ownerDoor.includes(DOOR_NOTE), "owner prompt never gets the doorman note");
console.log("  ✓ owner with door: true never gets the doorman note");

console.log("Front-door doorman note: all checks passed");
