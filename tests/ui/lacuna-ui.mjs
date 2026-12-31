// Lacuna, Phase 1 (unlisted): the quiet first viewport. LACUNA, "What have you heard?" and a blank paper strip, nothing
// else: no board, no dashboard. The page is kept out of search, the rock is drawn (WebGL) or falls back to plain
// charcoal, and a claim fed in while no engine is connected gets an honest slip, never a stamp.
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
assert.equal(await p.textContent("h1"), "LACUNA"); assert.equal(await p.textContent("#ask"), "What have you heard?");
assert.equal(await p.inputValue("#claim"), ""); assert.equal(await p.isHidden("#slip"), true);
assert.equal(await p.evaluate(() => document.querySelectorAll("nav, table, .card, .chip, select").length), 0, "no dashboard furniture on the first viewport");
assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "no sideways scroll");
ok("the quiet first viewport: LACUNA, the question, a blank strip; out of search");
await p.fill("#claim", "Phone updates slow down old phones on purpose."); await p.keyboard.press("Enter");
await p.waitForSelector("#slip:not([hidden])");
assert.match(await p.textContent("#slip"), /Engine not connected[\s\S]*nothing was searched for[\s\S]*Phone updates slow down old phones on purpose\./);
assert.equal(await p.evaluate(() => document.querySelectorAll("[data-stamp], .stamp").length), 0, "no stamp without paper");
ok("a claim fed in with no engine gets an honest slip, never a stamp");
const robots = await (await p.request.get("http://localhost:8099/robots.txt")).text(); assert.match(robots, /Disallow: \/lacuna/);
assert.deepEqual(errs, []); await b.close(); console.log("all passed " + DEV);
