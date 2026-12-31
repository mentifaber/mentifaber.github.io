// Lacuna, Phase 1 (unlisted): the quiet first viewport. LACUNA, "What have you heard?" and a blank paper strip, nothing
// else: no board, no dashboard. The page is kept out of search, the rock is drawn (WebGL) or falls back to plain
// charcoal. A claim the engine has not searched gets an honest slip, never a stamp; a claim it has checked splits into
// subclaim slips, each stamped from the engine's export (data/vault.json) with its rule, search and paper.
import { createRequire } from "node:module"; import assert from "node:assert/strict";
const require = createRequire(import.meta.url); const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
const DEV = process.argv[3] || "desktop";
const b = await chromium.launch({ args: ["--no-proxy-server", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const ctx = await b.newContext({ viewport: DEV === "mobile" ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: DEV === "mobile", hasTouch: DEV === "mobile" });
await ctx.route(/^(?!http:\/\/localhost:8099)/, (rt) => rt.abort());
const ok = (m) => console.log("ok " + DEV + " " + m);
const p = await ctx.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto("http://localhost:8099/lacuna/"); await p.waitForFunction(() => /lit|no-gl/.test(document.documentElement.className), null, { timeout: 15000 });
assert.equal(await p.getAttribute('meta[name="robots"]', "content"), "noindex, nofollow, noarchive");
assert.match(await p.evaluate(() => getComputedStyle(document.documentElement).backgroundImage), /rock-preview\.webp/, "first paint is already the stone, never a black page");
assert.equal(await p.textContent("h1"), "LACUNA"); assert.equal(await p.textContent("#ask"), "What have you heard?");
assert.equal(await p.inputValue("#claim"), ""); assert.equal(await p.isHidden("#slip"), true);
assert.equal(await p.evaluate(() => document.querySelectorAll("nav, table, .card, .chip, select").length), 0, "no dashboard furniture on the first viewport");
assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "no sideways scroll");
ok("the quiet first viewport: LACUNA, the question, a blank strip; out of search");
await p.fill("#claim", "Phone updates slow down old phones on purpose."); await p.keyboard.press("Enter");
await p.waitForSelector("#slip:not([hidden])");
assert.match(await p.textContent("#slip"), /Not searched yet[\s\S]*has not checked[\s\S]*Phone updates slow down old phones on purpose\.[\s\S]*nothing is stamped/);
assert.equal(await p.evaluate(() => document.querySelectorAll(".stamp").length), 0, "no stamp without paper");
assert.equal(await p.isHidden("#xray"), true);
ok("a claim the engine has not searched gets an honest slip, never a stamp");
await p.evaluate(() => window.LacunaXray.load());
for (const [q, want] of [["Phone updates slow down old phones on purpose.", null], ["aliens built the pyramids", null], ["the military planned fake attacks to justify invading Cuba", "northwoods"], ["my phone is listening to me for ads", "phone-listening"]])
  assert.equal(await p.evaluate((q) => (window.LacunaXray.match(q) || {}).id || null, q), want, `matching "${q}"`);
ok("a claim only opens a checked folder when most of what was said is about it (one shared word is not a match)");

// a checked claim, fed by hand (reduced motion: the same end state, no animation to wait out)
const vault = await (await p.request.get("http://localhost:8099/lacuna/data/vault.json")).json();
const nw = vault.claims.find((c) => c.id === "northwoods"); assert.ok(nw, "the engine's export holds the Northwoods claim");
const rm = await b.newContext({ viewport: DEV === "mobile" ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: DEV === "mobile", hasTouch: DEV === "mobile", reducedMotion: "reduce" });
await rm.route(/^(?!http:\/\/localhost:8099)/, (rt) => rt.abort());
const q = await rm.newPage(); q.on("pageerror", (e) => errs.push(e.message));
await q.goto("http://localhost:8099/lacuna/"); await q.waitForFunction(() => /lit|no-gl/.test(document.documentElement.className), null, { timeout: 15000 });
await q.fill("#claim", "the military planned fake attacks to justify invading Cuba"); await q.keyboard.press("Enter");
await q.waitForFunction((n) => document.querySelectorAll(".slips .stamp.landed, .slips .gap-tag.landed").length === n, nw.subclaims.length, { timeout: 15000 });
const slips = await q.$$eval(".slips .slip", (els) => els.map((e) => ({ h: e.querySelector("h3").textContent, stamp: e.querySelector(".stamp svg")?.getAttribute("aria-label") || null, gap: !!e.querySelector(".gap-tag"), rule: e.querySelector(".rule").textContent })));
assert.equal(slips.length, nw.subclaims.length, "one slip per subclaim; the parent never carries one verdict");
const NAME = { documented: "Documented", proposed: "Proposed", disputed: "Disputed", none: "No evidence" };
nw.subclaims.forEach((s, i) => {
  assert.equal(slips[i].h, s.text);
  if (s.label) assert.equal(slips[i].stamp, "Stamped: " + NAME[s.label]); else assert.ok(slips[i].gap && !slips[i].stamp, "a gap is parked, not stamped");
  assert.match(slips[i].rule, /Rule: .* searched \d{1,2} \w{3} \d{4}/);
});
ok("a checked claim splits into stamped slips that match the engine's labels, rule and search date");

const first = nw.subclaims.findIndex((s) => s.evidence && s.evidence.length && s.label);
await q.click(`.paper-btn[data-sub="${nw.subclaims[first].id}"]`);
await q.waitForSelector("#paper[open]");
const ev = nw.subclaims[first].evidence[0];
assert.equal((await q.textContent("#paper .quote")).trim(), ev.quote);
assert.match(await q.textContent("#paper .custody"), new RegExp(ev.sha256));
assert.equal(await q.getAttribute("#paper .scan img", "src"), "data/pages/" + vault.documents[ev.sha256].pages[String(ev.page)]);
assert.ok(await q.evaluate(() => document.querySelector("#paper .scan img").naturalWidth > 0 || new Promise((r) => document.querySelector("#paper .scan img").onload = () => r(true))));
assert.equal(await q.$$eval("#paper .hl i", (x) => x.length), (ev.highlight || []).length);
assert.equal(await q.$$eval("#paper .strata .layer", (x) => x.length), 3);
assert.equal(await q.evaluate(() => document.activeElement.className), "close", "focus moves into the paper");
await q.keyboard.press("Escape"); assert.equal(await q.isVisible("#paper"), false);
ok("Show me the paper: the page image, the highlighted passage, the hash, custody and strata; Escape puts it back");
// Idris's review (31 Dec): every proof button carries its page; the sheet is opaque; its close bar stays on screen
for (const t of await q.$$eval(".paper-btn", (x) => x.map((b) => b.textContent))) assert.match(t, /· p\. \d+$/, "every proof button names its page");
await q.click(".paper-btn"); await q.waitForSelector("#paper[open]");
assert.equal(await q.evaluate(() => getComputedStyle(document.querySelector("#paper"), "::backdrop").backgroundColor), "rgb(5, 5, 5)", "the backdrop is fully opaque");
await q.evaluate(() => { const d = document.querySelector("#paper"); d.scrollTop = 0; });
const cb = await q.evaluate(() => { const r = document.querySelector("#paper .close").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; });
assert.ok(cb, "'Put the paper back' is on screen without scrolling to the end");
await q.keyboard.press("Escape");
const ph = await q.evaluate(() => { const i = document.querySelector("#claim"), cs = getComputedStyle(i), c = document.createElement("canvas").getContext("2d"); c.font = `italic ${cs.fontSize} ${cs.fontFamily}`; return c.measureText(i.placeholder).width <= i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); });
assert.ok(ph, "the example claim never clips mid-phrase");
assert.equal(await q.evaluate(() => document.querySelector(".mast").getBoundingClientRect().height < 48), true, "the mast sits on one line");
ok("review fixes: page-numbered proof buttons, opaque paper sheet with its close bar on screen, placeholder and mast fit");

await q.focus('.lever-pos[data-mode="quiet"]'); await q.keyboard.press("ArrowRight");
assert.equal(await q.getAttribute('.lever-pos[data-mode="prove"]', "aria-checked"), "true");
assert.equal(await q.isVisible(".narrator"), true); assert.ok(await q.isVisible(".slips .factors"), "prove-it shows the factor breakdown");
assert.match(await q.textContent(".narr-text"), /The claim, as heard/);
await q.click(".narr-stop"); assert.equal(await q.getAttribute('.lever-pos[data-mode="quiet"]', "aria-checked"), "true"); assert.equal(await q.isVisible(".slips .factors"), false);
ok("the mode lever (keyboard too): prove-it walks the parts with the factor breakdown; quiet is evidence only");
assert.equal(await q.$$eval(".tags .tag", (x) => x.length) > 0, true, "what would settle the rest is listed");
assert.equal(await q.evaluate(() => document.querySelectorAll("form textarea, [href*='foia' i]").length), 0, "no FOIA drafting outside the bench");
assert.equal(await q.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
ok("gaps are work orders here, FOIA stays on the bench; no sideways scroll");
// sound: optional, off by default, nothing created or played until the switch is flipped
const s3 = await ctx.newPage();
await s3.addInitScript(() => { window.__ac = 0; const A = window.AudioContext; window.AudioContext = class extends A { constructor(...a) { super(...a); window.__ac++; } }; });
await s3.goto("http://localhost:8099/lacuna/"); await s3.waitForTimeout(800);
assert.equal(await s3.getAttribute("#sound", "aria-pressed"), "false"); assert.equal(await s3.evaluate(() => window.__ac), 0, "no audio context on load");
assert.equal(await s3.evaluate(() => window.LacunaSound.play("stamp")), false, "nothing plays while sound is off");
await s3.click("#sound"); assert.equal(await s3.getAttribute("#sound", "aria-pressed"), "true"); assert.equal(await s3.evaluate(() => window.__ac), 1);
for (const name of ["stamp", "rustle", "drawer", "detent"]) {
  const m = await s3.evaluate((n) => window.LacunaSound.measure(n), name);
  assert.ok(m.peak > 0.02 && m.peak < 0.98, `${name}: audible and never clipping (peak ${m.peak.toFixed(3)})`);
  assert.ok(m.seconds < 1.0, `${name}: short (${m.seconds.toFixed(2)} s)`);
}
await s3.click("#sound"); assert.equal(await s3.getAttribute("#sound", "aria-pressed"), "false"); assert.equal(await s3.evaluate(() => window.LacunaSound.play("stamp")), false);
await s3.close();
ok("sound: off by default, no audio until the switch; four modelled sounds, audible, short, never clipping; one tap mutes");

// asking the crawler: honest while the intake isn't connected; then queued -> answered -> the stamped x-ray opens
{
  const a1 = await ctx.newPage(); a1.on("pageerror", (e) => errs.push(e.message));
  await a1.goto("http://localhost:8099/lacuna/"); await a1.waitForFunction(() => /lit|no-gl/.test(document.documentElement.className));
  await a1.fill("#claim", "The harbour board approved dredging in 1960."); await a1.keyboard.press("Enter");
  await a1.waitForSelector("#slip [data-ask]");
  assert.equal((await a1.textContent("#slip .disclose")).trim(), "Your claim waits in a queue on this site for the crawler on Anders’s machine, and is deleted after 30 days. Sending sets one cookie, only to count today’s asks.", "the disclosure sits under the button, before anything is sent");
  await a1.click("#slip [data-ask]");
  await a1.waitForFunction(() => /intake isn’t connected yet/.test(document.querySelector("#slip").textContent));
  assert.equal(await a1.evaluate(() => localStorage.getItem("lacuna-asked")), null, "nothing is kept when nothing was sent");
  await a1.close();
  const a2 = await ctx.newPage(); a2.on("pageerror", (e) => errs.push(e.message)); let state = "queued", posted = null;
  const result = { claims: [{ id: "q-t1", heard: "The harbour board approved dredging in 1960.", text: "x", split: "Machine-split from the question as asked; a person has not reviewed these parts yet.", auto: "rules", category: "asked",
    subclaims: [{ id: "q-t1.1", text: "The harbour board approved dredging.", label: null, rule: "gap:not-searched", why: "This folder has not been searched yet. That is a gap in our work, not evidence for or against the claim.", evidence: [], searched: { documents: 0, pages: 0, layers: [] } }] }], documents: {}, gaps: [] };
  await a2.route("**/api/lacuna/ask", async (rt) => { posted = rt.request().postDataJSON(); await rt.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ ticket: "t1", state: "queued" }) }); });
  await a2.route("**/api/lacuna/ask/t1", (rt) => rt.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(state === "done" ? { state, result } : { state }) }));
  await a2.goto("http://localhost:8099/lacuna/"); await a2.waitForFunction(() => /lit|no-gl/.test(document.documentElement.className));
  await a2.fill("#claim", "The harbour board approved dredging in 1960."); await a2.keyboard.press("Enter");
  await a2.click("#slip [data-ask]"); await a2.waitForFunction(() => /Queued for the crawler/.test(document.querySelector("#slip").textContent));
  assert.deepEqual(posted, { claim: "The harbour board approved dredging in 1960." }, "only the claim text is sent");
  state = "done"; await a2.reload(); await a2.waitForFunction(() => /lit|no-gl/.test(document.documentElement.className));
  await a2.fill("#claim", "The harbour board approved dredging in 1960."); await a2.keyboard.press("Enter");
  await a2.waitForTimeout(800); await a2.waitForSelector("#slip [data-open]", { timeout: 15000 }); await a2.click("#slip [data-open]");
  await a2.waitForSelector("#xray:not([hidden]) .slips .slip");
  assert.match(await a2.textContent("#xray .splitnote"), /Machine-split/); assert.match(await a2.textContent("#xray .slips"), /This folder has not been searched yet/);
  await a2.close();
}
ok("asking the crawler: honest when the intake isn't connected; sends claim text only; queued, then the answer opens as a stamped x-ray");

const robots = await (await p.request.get("http://localhost:8099/robots.txt")).text(); assert.match(robots, /Disallow: \/lacuna/);
assert.deepEqual(errs, []); await b.close(); console.log("all passed " + DEV);
