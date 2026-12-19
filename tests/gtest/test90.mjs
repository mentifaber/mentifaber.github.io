// The visitor doorman note includes Idris's exact rule against invented labels.
import assert from "node:assert/strict";
import { calls, call, setResponder } from "./harness.mjs";

const MODEL = "workers-ai|@cf/openai/gpt-oss-120b";
setResponder(() => "A short answer.");
const before = calls.length;
const result = await call("/chat", {
  model: MODEL,
  door: true,
  messages: [{ role: "user", text: "What is this place?" }],
}, false, { "cf-connecting-ip": "203.0.113.43" });
assert.equal(result.status, 200);
assert.ok(calls.length > before, "the visitor model was called");
assert.ok(calls.at(-1).sys.includes("Use only the words given here for what Mentifaber is. Do not add labels like open-source, community-focused, platform, mind-lab, or wellness, and do not make claims about price or payment. If you describe the workshop, keep its central promise: minds and tools built to belong to the people who use them. Do not call Mentifaber or its creations \"open\" (open archives, or open to anyone, are fine when factual), and \"wellbeing\" counts as a wellness label."), "visitor prompt includes Idris's exact no-labels rule");
console.log("  ✓ visitor doorman prompt includes the exact no-labels rule");
