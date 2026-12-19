// AutoFaber's first sixty seconds for a visitor (#373): a visitor sees a plain chat, the AI notice and three next steps,
// with the Swarm, Mind, Uplinks and the extra tools behind "More" (remembered); arriving from the front door, the
// first question is asked at once with no welcome form; the owner never gets the simple view.
import { createRequire } from "node:module"; import assert from "node:assert/strict";
const require = createRequire(import.meta.url); const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
const DEV = process.argv[3] || "desktop";
const b = await chromium.launch({ args: ["--no-proxy-server"] });
const ok = (m) => console.log("ok " + DEV + " " + m);
async function open(owner, url, init) {
  const ctx = await b.newContext({ viewport: DEV === "mobile" ? { width: 390, height: 844 } : { width: 1280, height: 900 }, isMobile: DEV === "mobile", hasTouch: DEV === "mobile", serviceWorkers: "block" });
  const chats = [];
  await ctx.route(/\/api\//, (r) => {
    const u = new URL(r.request().url());
    if (/\/api\/hive\/chat/.test(u.pathname)) { chats.push(JSON.parse(r.request().postData() || "{}")); return r.fulfill({ contentType: "application/json", body: JSON.stringify({ text: "It measures air pressure.", model: "x|openai/gpt-oss-120b" }) }); }
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ owner, models: [{ id: "auto|best", name: "Auto", group: "AutoFaber" }] }) });
  });
  await ctx.route(/^(?!http:\/\/localhost:8099)/, (rt) => rt.abort());
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage(), errs = []; p.on("pageerror", (e) => { if (!/serviceWorker/.test(e.message)) errs.push(e.message); }); // blocking service workers (above) makes the page's own registration throw; that isn't a page fault
  await p.goto("http://localhost:8099/" + url); await p.waitForSelector("#sendb"); await p.waitForTimeout(600);
  return { ctx, p, chats, errs };
}
const simple = (p) => p.evaluate(() => document.documentElement.classList.contains("af-simple"));
const shown = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== "none" && e.offsetWidth > 0; }, sel);

// a visitor: the simple view
{ const { ctx, p, errs } = await open(false, "hive-app.html#studio");
  assert.equal(await simple(p), true);
  for (const s of ['#realms a[data-v="swarm"]', '#realms a[data-v="mind"]', '#realms a[data-v="keys"]', "#deep", "#draw", "#export", "#sys-panel"]) assert.equal(await shown(p, s), false, s + " should wait behind More");
  for (const s of ["#inp", "#sendb", "#web", "#council", "#voice", "#afnote", "#afnext"]) assert.equal(await shown(p, s), true, s + " should be there");
  assert.match(await p.textContent("#afnote"), /^AutoFaber is an AI, not a human, and it’s for adults, 18 and over\. .*this chat stays on your device, and your question goes to the model named with the answer/);
  assert.deepEqual(await p.$$eval("#afnext b", (x) => x.map((e) => e.textContent)), ["Ask it out loud", "Have a council answer", "Search the web"]);
  await p.click('#afnext [data-next="council"]'); assert.equal(await p.getAttribute("#council", "aria-pressed"), "true");
  await p.click('#afnext [data-next="web"]'); assert.equal(await p.getAttribute("#web", "aria-pressed"), "true");
  await p.click('#afnext [data-next="web"]'); assert.equal(await p.getAttribute("#web", "aria-pressed"), "true", "a card only ever turns its tool on");
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "no sideways scroll");
  ok("a visitor gets a plain chat, the AI notice and three next steps that switch the tools on; the rest waits behind More");
  await p.click("#afmore"); assert.equal(await simple(p), false); assert.equal(await shown(p, '#realms a[data-v="swarm"]'), true); assert.equal(await shown(p, "#deep"), true);
  await p.reload(); await p.waitForSelector("#sendb"); await p.waitForTimeout(400); assert.equal(await simple(p), false, "More is remembered");
  await p.click("#afmore"); assert.equal(await simple(p), true);
  ok("More shows everything and is remembered; the simpler view comes back with one click");
  assert.deepEqual(errs, []); await ctx.close(); }

// from the front door: asked at once, no welcome form
{ const { ctx, p, chats, errs } = await open(false, "hive-app.html?from=door&ask=" + encodeURIComponent("What is a barometer for?"));
  await p.waitForFunction(() => /It measures air pressure/.test(document.getElementById("log").textContent));
  assert.equal(chats.length, 1); assert.equal(chats[0].messages.at(-1).text, "What is a barometer for?");
  assert.equal(chats[0].door, true, "a conversation that came in by the front door keeps the doorman's sense of place (#372)");
  await p.fill("#inp", "And what about a hygrometer?"); await p.click("#sendb"); for (let k = 0; k < 40 && chats.length < 2; k++) await p.waitForTimeout(100);
  assert.equal(chats[1].door, true, "and keeps it for the follow-up");
  assert.equal(await shown(p, "#welcome"), false, "no welcome form between the door and the answer");
  assert.equal(await p.evaluate(() => location.search), "", "the question leaves the address bar");
  ok("from the front door the first question is asked at once, with no welcome form in the way");
  assert.deepEqual(errs, []); await ctx.close(); }

// ?ask= from anywhere else only waits in the box
{ const { ctx, p, chats } = await open(false, "hive-app.html?ask=" + encodeURIComponent("hello"));
  assert.equal(await p.inputValue("#inp"), "hello"); assert.equal(chats.length, 0);
  ok("a plain ?ask= link still only fills the box: nothing is sent on someone's behalf");
  await ctx.close(); }

// the owner never gets the simple view, even on a device that last saw a visitor
{ const { ctx, p } = await open(true, "hive-app.html#studio", () => localStorage.setItem("hive:owner", "false"));
  assert.equal(await simple(p), false); assert.equal(await shown(p, '#realms a[data-v="swarm"]'), true); assert.equal(await shown(p, "#afnext"), false);
  assert.equal(await p.evaluate(() => localStorage.getItem("hive:owner")), "true");
  assert.match(await p.textContent("#afnote"), /Your Mind keeps what you tell it, on the workshop’s server; use No memory/, "the owner's notice tells the truth about his Mind");
  ok("the owner gets the full studio, and the device remembers so the next load starts there");
  await ctx.close(); }

await b.close(); console.log("all passed " + DEV);
