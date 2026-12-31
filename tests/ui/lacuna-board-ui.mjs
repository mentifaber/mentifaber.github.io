// Lacuna's investigation board (bible §06): every paper and string comes from the engine's export; strings carry their
// proof status (taut / sagging / frayed / void) and a tag that names it in words; tapping a string opens the proving
// paper on it; the brass selector re-pins the board four ways (pointer, click and keyboard), strings follow their papers,
// voids stay voids in every sort, and re-pinning is measured frame by frame.
import { createRequire } from "node:module"; import assert from "node:assert/strict";
const require = createRequire(import.meta.url); const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
const DEV = process.argv[3] || "desktop", M = DEV === "mobile";
// the stone's WebGL light is off here (software GL in CI would measure the GPU emulator, not the board)
const b = await chromium.launch({ args: ["--no-proxy-server", "--disable-webgl"] });
const ok = (m) => console.log("ok " + DEV + " " + m), errs = [];
const ctx = await b.newContext({ viewport: M ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: M, hasTouch: M });
await ctx.route(/^(?!http:\/\/localhost:8099)/, (rt) => rt.abort());
const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
await p.goto("http://localhost:8099/lacuna/"); await p.waitForFunction(() => /lit|no-gl/.test(document.documentElement.className));
const vault = await (await p.request.get("http://localhost:8099/lacuna/data/vault.json")).json();
assert.equal(await p.isHidden("#board"), true, "the board lives deeper, not on the first viewport");
await p.click("#to-board"); await p.waitForSelector("#board:not([hidden]) .string");
const want = vault.strings.length;
const got = await p.evaluate(() => window.LacunaBoard.strings());
assert.ok(got.length >= want, `every exported string is on the board (${got.length} >= ${want})`);
const tens = new Set(got.map((s) => s.tension)); for (const t of tens) assert.ok(["taut", "sagging", "frayed", "void"].includes(t));
const NAME = { taut: /DOCUMENTED/, sagging: /PROPOSED/, frayed: /DISPUTED/, void: /GAP/ };
for (const s of await p.$$eval(".string", (g) => g.map((x) => ({ c: x.getAttribute("class"), t: x.querySelector(".tag text").textContent, l: x.getAttribute("aria-label") }))))
  { const k = s.c.split(" ")[1]; assert.match(s.t, NAME[k], "a string's status is named in words, not colour"); assert.ok(s.l.length > 10); }
for (const sub of vault.claims.flatMap((c) => c.subclaims)) {
  const mine = got.filter((s) => s.a === "s:" + sub.id);
  if (!sub.label) assert.ok(mine.length && mine.every((s) => s.tension === "void"), `${sub.id}: a gap runs into a void`);
  else if (sub.label === "documented") assert.ok(mine.some((s) => s.tension === "taut"), `${sub.id}: documented is taut`);
  else if (sub.label === "proposed") assert.ok(mine.some((s) => s.tension === "sagging"), `${sub.id}: proposed sags`);
}
assert.equal(await p.evaluate(() => document.querySelectorAll("select, .chip, .card").length), 0, "no dropdowns, chips or cards");
assert.ok(await p.evaluate(() => { const s = document.querySelector(".strings"), pn = document.querySelector(".pins"); return !!(s.compareDocumentPosition(pn) & Node.DOCUMENT_POSITION_FOLLOWING); }), "strings run beneath the papers, never across their words");
if (M) assert.equal(await p.evaluate(() => { const w = document.querySelector(".slate-wrap").getBoundingClientRect(); return [...document.querySelectorAll(".pin")].filter((x) => x.getBoundingClientRect().right > w.right + 1).length; }), 0, "nothing runs off a phone's right edge");
for (const d of await p.$$(".detent")) { const lines = await d.evaluate((b) => Math.round(b.getBoundingClientRect().height)); assert.ok(lines <= 56, "lever labels never wrap"); }
ok("the board: every exported paper and string; tension is the proof status and is named in words");

// tap a string (keyboard path: focus + Enter) and the proof opens on it
const taut = await p.$(".string.taut");
if (taut) {
  await taut.focus(); await p.keyboard.press("Enter"); await p.waitForSelector(".proof:not([hidden])");
  const txt = await p.textContent(".proof"); assert.match(txt, /Documented/); assert.match(txt, /page \d+/); assert.match(txt, /Show me the paper/);
  assert.equal(await p.$$eval(".proof .crop img", (x) => x.length), 1, "the passage, cropped from the page image");
  await p.click('.proof [data-act="paper"]'); await p.waitForSelector("#paper[open]"); await p.keyboard.press("Escape");
  await p.keyboard.press("Escape"); assert.equal(await p.isHidden(".proof"), true);
  ok("a string opens its proof right on it: status, passage crop, source and page; one step to the full paper");
}
// tap a paper: its strings light, the others dim
await p.click(".pin.record"); assert.ok(await p.$$eval(".string.lit", (x) => x.length) > 0); assert.ok(await p.evaluate(() => document.querySelector(".strings").classList.contains("focus")));
await p.click(".pin.record"); ok("a paper lights its strings");

// the selector: click, keyboard, and drag to a detent; strings follow; voids stay voids; frames measured
const anchors = () => p.evaluate(() => [...document.querySelectorAll(".string .cord")].map((c) => c.getAttribute("d")).join("|"));
const frames = [], script = [];
for (const k of ["era", "agency", "label", "category"]) {
  const before = await anchors();
  await p.click(`.detent[data-sort="${k}"]`); await p.waitForTimeout(1100);
  assert.equal(await p.getAttribute(`.detent[data-sort="${k}"]`, "aria-checked"), "true");
  assert.equal(await p.evaluate(() => window.LacunaBoard.sort), k);
  assert.notEqual(await anchors(), before, `strings followed their papers into the ${k} sort`);
  assert.equal(await p.$$eval(".string.void", (x) => x.length), got.filter((s) => s.tension === "void").length, "voids stay voids");
  frames.push(...await p.evaluate(() => { const f = window.__boardFrames || []; return f.slice(1).map((t, i) => t - f[i]); }));
  script.push(...await p.evaluate(() => window.__boardScript || []));
}
await p.focus('.detent[data-sort="category"]'); await p.keyboard.press("ArrowRight"); await p.waitForTimeout(900);
assert.equal(await p.evaluate(() => window.LacunaBoard.sort), "era", "arrow keys move the lever a detent");
const h = await p.$(".handle"); const hb = await h.boundingBox(); const dw = (await (await p.$(".detent")).boundingBox()).width;
await p.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await p.mouse.down(); await p.mouse.move(hb.x + hb.width / 2 + dw * 2.1, hb.y + hb.height / 2, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(900);
assert.equal(await p.evaluate(() => window.LacunaBoard.sort), "label", "dragged two detents along, it snaps to the nearest");
frames.sort((a, b) => a - b); script.sort((a, b) => a - b);
const pct = (a, x) => a[Math.min(a.length - 1, Math.floor(a.length * x))];
console.log(`frames ${DEV} (software-rendered headless, not a device): n=${frames.length} p50=${pct(frames, .5).toFixed(1)}ms p95=${pct(frames, .95).toFixed(1)}ms`);
console.log(`board script per frame ${DEV}: p50=${pct(script, .5).toFixed(2)}ms p95=${pct(script, .95).toFixed(2)}ms`);
assert.ok(frames.length >= 8, "re-pinning animates frame by frame");
assert.ok(pct(script, .95) < (M ? 6 : 4), `the board's own work per frame stays small (p95 ${pct(script, .95).toFixed(2)}ms); device frame rates are checked with ?frames`);
ok("the selector by click, arrow keys and drag-to-detent; strings follow, voids stay voids; per-frame work within budget");

const rm = await b.newContext({ viewport: M ? { width: 390, height: 844 } : { width: 1440, height: 900 }, reducedMotion: "reduce" });
await rm.route(/^(?!http:\/\/localhost:8099)/, (rt) => rt.abort());
const q = await rm.newPage(); q.on("pageerror", (e) => errs.push(e.message));
await q.goto("http://localhost:8099/lacuna/"); await q.waitForFunction(() => /lit|no-gl/.test(document.documentElement.className));
await q.click("#to-board"); await q.waitForSelector("#board:not([hidden]) .string"); await q.click('.detent[data-sort="label"]');
assert.equal(await q.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect && a.effect.target && a.effect.target.classList && a.effect.target.classList.contains("pin")).length), 0, "reduced motion: same end state, no travel");
assert.equal(await q.evaluate(() => window.LacunaBoard.sort), "label");
ok("reduced motion reaches the same sort without animation");
assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "the page never scrolls sideways (the slate pans inside its frame)");
assert.deepEqual(errs, []); await b.close(); console.log("all passed " + DEV);
