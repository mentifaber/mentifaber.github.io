// The owner's counts page (/counts, #374): signed out it says whose page it is and where to sign in; signed in it shows
// the doors walked through (#367's daily totals) as tiles, a per-day chart and a per-week table; the period buttons
// ask for 7, 28 or 90 days. It reads only GET /api/count and never anything else.
import { createRequire } from "node:module"; import assert from "node:assert/strict";
const require = createRequire(import.meta.url); const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
const DEV = process.argv[3] || "desktop";
const b = await chromium.launch({ args: ["--no-proxy-server"] });
const ctx = await b.newContext({ viewport: DEV === "mobile" ? { width: 390, height: 844 } : { width: 1280, height: 900 }, isMobile: DEV === "mobile", hasTouch: DEV === "mobile", serviceWorkers: "block" });
await ctx.route(/^(?!http:\/\/localhost:8099)/, (rt) => rt.abort());
const ok = (m) => console.log("ok " + DEV + " " + m);
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
let signedIn = false; const asked = [];
await ctx.route(/\/api\//, (rt) => {
  const u = new URL(rt.request().url()); asked.push(u.pathname + u.search);
  if (u.pathname !== "/api/count") return rt.fulfill({ status: 404, body: "{}" });
  if (!signedIn) return rt.fulfill({ status: 401, contentType: "application/json", body: '{"error":"owner only"}' });
  const days = +u.searchParams.get("days");
  return rt.fulfill({ contentType: "application/json", body: JSON.stringify({ days, counts: [
    { day: day(0), app: "frontdoor", action: "chat", count: 12 }, { day: day(0), app: "autofaber", action: "answer", count: 5 },
    { day: day(1), app: "frontdoor", action: "chat", count: 8 }, { day: day(3), app: "incase", action: "card-made", count: 2 },
    { day: day(9), app: "letters", action: "sealed", count: 1 }] }) });
});
const p = await ctx.newPage(), errs = []; p.on("pageerror", (e) => errs.push(e.message));

await p.goto("http://localhost:8099/counts/"); await p.waitForSelector(".msg a");
assert.match(await p.textContent("#out"), /This page is the owner's\. Sign in on Vigil, then come back\./); assert.equal(await p.getAttribute(".msg a", "href"), "/vigil");
assert.equal(await p.getAttribute('meta[name="robots"]', "content"), "noindex, nofollow");
ok("signed out: it says whose page it is and where to sign in; it isn't indexed");

signedIn = true; await p.reload(); await p.waitForSelector(".tile.total");
assert.equal(await p.textContent(".tile.total b"), "28"); assert.match(await p.textContent(".tile.total span"), /in 28 days · 1\.0 a day/);
const tiles = await p.$$eval(".tile:not(.total)", (xs) => xs.map((x) => [x.querySelector("small").textContent, x.querySelector("b").textContent]));
assert.deepEqual(tiles, [["frontdoor:chat", "20"], ["autofaber:answer", "5"], ["incase:card-made", "2"], ["care:circle-made", "0"], ["checkin:set", "0"], ["letters:sealed", "1"]]);
assert.equal(await p.$$eval(".chart i", (x) => x.length), 28);
const weeks = await p.$$eval("tbody tr", (xs) => xs.map((x) => x.lastElementChild.textContent));
assert.deepEqual(weeks, ["27", "1", "0", "0"]); // this week (today, yesterday, 3 days ago); the week with day 9; then two empty
assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, "no sideways scroll");
ok("signed in: 28 doors in 28 days, one tile per counted action, a bar per day and the weeks newest first");

await p.click('[data-days="7"]'); await p.waitForFunction(() => document.querySelectorAll(".chart i").length === 7);
assert.equal(await p.getAttribute('[data-days="7"]', "aria-pressed"), "true"); assert.equal(await p.getAttribute('[data-days="28"]', "aria-pressed"), "false");
await p.click('[data-days="90"]'); await p.waitForFunction(() => document.querySelectorAll(".chart i").length === 90);
assert.ok(asked.every((a) => /^\/api\/count\?days=(7|28|90)$/.test(a)), JSON.stringify(asked));
ok("7, 28 and 90 days each ask the server once for that period, and nothing else is asked");

assert.deepEqual(errs, []); await b.close(); console.log("all passed " + DEV);
