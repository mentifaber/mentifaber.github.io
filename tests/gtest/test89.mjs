// When rescue answers, both whole and streamed responses must name the model that actually answered.
import assert from "node:assert/strict";
import { call, setResponder, calls } from "./harness.mjs";

const rescueModel = "workers-ai|@cf/meta/llama-3.3-70b-instruct-fp8-fast";

// Key the fake on which model is asked (the planner and other helpers call the AI too, so counting calls is fragile):
// the chosen model comes back empty, the rescue model answers.
const byModel = (text) => () => { const m = calls.at(-1).model; return /gpt-oss-120b/.test(m) ? "" : /llama-3\.3-70b/.test(m) ? text : null; };
setResponder(byModel("Whole reply from the rescue model."));
const whole = await call("/chat", {
  model: "workers-ai|@cf/openai/gpt-oss-120b",
  messages: [{ role: "user", text: "Hello, this is the whole-response rescue test." }],
}, false, { "cf-connecting-ip": "203.0.113.81" });
assert.equal(whole.status, 200);
assert.equal(whole.text, "Whole reply from the rescue model.");
assert.equal(whole.model, rescueModel, "whole response identifies the model that supplied its text");
console.log("  ✓ whole response reports the rescue model");

setResponder(byModel("Stream reply from the rescue model."));
const streamed = await call("/chat", {
  model: "workers-ai|@cf/openai/gpt-oss-120b",
  stream: true,
  messages: [{ role: "user", text: "Hello, this is the streamed rescue test." }],
}, false, { "cf-connecting-ip": "203.0.113.82" });
assert.equal(streamed.status, 200);
const meta = [...streamed.sse.matchAll(/event: meta\\ndata: (.+)/g)].map((m) => JSON.parse(m[1]));
const done = [...streamed.sse.matchAll(/event: done\\ndata: (.+)/g)].map((m) => JSON.parse(m[1])).at(-1);
assert.ok(meta.length >= 2, "stream emits updated metadata after rescue");
assert.equal(meta.at(-1).model, rescueModel, "stream metadata names the rescue model");
assert.equal(done.model, rescueModel, "stream completion names the rescue model");
console.log("  ✓ streamed response metadata and completion report the rescue model");
