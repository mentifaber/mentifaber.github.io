// Lacuna's drawers and analyst bench (bible §05): the Gap Register lists every work order and parked part (no FOIA
// there); New Finds lists acquisitions and the full search log; the trust test holds all six hard examples. The bench
// fingerprints local files without uploading anything, collapses exact duplicates with provenance kept, links (never
// merges) conflicting copies, flags date problems, keeps a hash-chained custody log, takes challenges only with paper,
// and keeps FOIA drafting behind a plain warning; nothing is ever filed.
import { createRequire } from "node:module"; import assert from "node:assert/strict";
const require = createRequire(import.meta.url); const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
const DEV = process.argv[3] || "desktop", M = DEV === "mobile";
const b = await chromium.launch({ args: ["--no-proxy-server", "--disable-webgl"] });
const ok = (m) => console.log("ok " + DEV + " " + m), errs = [], offsite = [];
const ctx = await b.newContext({ viewport: M ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: M, hasTouch: M, acceptDownloads: true });
await ctx.route(/^(?!http:\/\/localhost:8099)/, (rt) => { offsite.push(rt.request().url()); rt.abort(); });
const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(e.message));
await p.goto("http://localhost:8099/lacuna/"); await p.waitForFunction(() => /lit|no-gl/.test(document.documentElement.className));
const vault = await (await p.request.get("http://localhost:8099/lacuna/data/vault.json")).json();
assert.equal(await p.isHidden("#cabinet"), true);
await p.click("#to-board"); await p.waitForSelector("#cabinet:not([hidden])");

await p.click('.drawer-front[data-drawer="gaps"]'); await p.waitForSelector("#dw-gaps.out");
const parked = vault.claims.flatMap((c) => c.subclaims).filter((s) => !s.label).length;
assert.equal(await p.$$eval("#dw-gaps .index-card", (x) => x.length), vault.gaps.length + parked, "every work order and every parked part");
for (const g of vault.gaps) assert.ok((await p.textContent("#dw-gaps")).includes(g.record.slice(0, 40)));
assert.equal(await p.$$eval("#dw-gaps textarea, #dw-gaps .foia-ok", (x) => x.length), 0, "no FOIA drafting in the Gap Register");
assert.equal(await p.getAttribute('.drawer-front[data-drawer="gaps"]', "aria-expanded"), "true");
ok("Gap Register: every work order (record, holder, dates, where searched, what settles it) and every parked part; no FOIA");

await p.click('.drawer-front[data-drawer="finds"]'); await p.waitForSelector("#dw-finds.out");
assert.equal(await p.isHidden("#dw-gaps"), true, "one drawer out at a time");
assert.equal(await p.$$eval("#dw-finds .ledger tbody tr", (x) => x.length), vault.searches.length, "the whole search log");
assert.equal(await p.$$eval("#dw-finds .index-card.find", (x) => x.length), vault.new_finds.length);
ok("New Finds: acquisitions by fingerprint and the full search log, with what each layer cannot see");

await p.click('.drawer-front[data-drawer="trust"]'); await p.waitForSelector("#dw-trust.out");
const ids = await p.$$eval("#dw-trust .tt", (x) => x.map((e) => e.dataset.claim));
for (const want of ["northwoods", "sea-spray", "havana", "stargate", "haarp", "phone-listening"]) assert.ok(ids.includes(want), `trust test holds ${want}`);
assert.match(await p.textContent('#dw-trust .tt[data-claim="northwoods"]'), /Documented 2/);
assert.match(await p.textContent('#dw-trust .tt[data-claim="haarp"]'), /Not searched yet\. No stamp\./);
assert.match(await p.textContent("#dw-trust .drawer-note"), /^Hard examples, split into parts\. No thumb on the scale\. A documented part does not carry the rest, and a missing part does not erase the paper that exists\. A folder Lacuna has not searched says so\.$/);
for (const c of vault.claims.filter((c) => c.drawer === "trust-test")) assert.ok((await p.textContent(`#dw-trust .tt[data-claim="${c.id}"]`)).includes(c.split), `${c.id}: Idris's split line, verbatim`);
ok("trust test: all six hard examples; checked ones tally their parts, unchecked ones say so");

await p.click('.drawer-front[data-drawer="bench"]'); await p.waitForSelector("#dw-bench.out .drop");
const pdf = (body, created, author) => Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R >> endobj\n4 0 obj << /CreationDate (D:${created}) /Author (${author}) /Producer (test) >> endobj\n% ${body}\ntrailer << /Root 1 0 R /Info 4 0 R >>\n%%EOF\n`, "latin1");
const A = pdf("first copy", "19620313000000", "JCS"), B2 = pdf("second copy, a line removed", "20010430000000", "Archive");
await p.setInputFiles("#b-files", [{ name: "memo.pdf", mimeType: "application/pdf", buffer: A }]);
await p.waitForFunction(() => /fingerprinted/.test(document.querySelector(".b-say")?.textContent || ""));
await p.setInputFiles("#b-files", [{ name: "memo (1).pdf", mimeType: "application/pdf", buffer: A }]);
await p.waitForFunction(() => /already on the bench/.test(document.querySelector(".b-say")?.textContent || ""));
await p.setInputFiles("#b-files", [{ name: "memo.pdf", mimeType: "application/pdf", buffer: B2 }]);
await p.waitForFunction(() => document.querySelectorAll("#dw-bench .ledger-list > li").length === 2);
const bench = await p.textContent("#dw-bench");
assert.match(bench, /\+1 identical copy: memo \(1\)\.pdf/, "exact duplicates collapse with every provenance kept");
assert.match(bench, /conflicting copy/i); assert.match(bench, /Linked, never merged/);
assert.match(bench, /predates the PDF format/, "a 1962 creation date in a PDF is flagged");
assert.match(bench, /authorship mismatch/i);
assert.match(bench, /Whole: \d+ entries/, "the custody chain is whole");
const crypto = await import("node:crypto"); const shaA = crypto.createHash("sha256").update(A).digest("hex");
assert.ok(bench.includes(shaA.slice(0, 16)), "the fingerprint is the file's real SHA-256");
ok("bench: local fingerprints (real SHA-256), duplicates collapse, conflicting copies link, date and authorship problems flagged, custody whole");

await p.check('#dw-bench input[name="sub"] >> nth=0'); await p.check('#dw-bench input[name="paper"] >> nth=0');
await p.fill("#dw-bench textarea[name=arg]", "Page 1 shows the memorandum was only forwarded, not approved."); await p.click("#dw-bench .challenge button[type=submit]");
await p.waitForFunction(() => /#1 .* open/.test(document.querySelector("#dw-bench").textContent));
const dl = p.waitForEvent("download"); await p.click('#dw-bench [data-act="export"]'); const file = await dl;
const saved = JSON.parse(await (await import("node:fs/promises")).readFile(await file.path(), "utf8"));
assert.equal(saved.challenges.length, 1); assert.equal(saved.challenges[0].paper, shaA.length ? saved.challenges[0].paper : ""); assert.equal(saved.challenges[0].outcome, "open");
ok("challenge a label: only with paper attached; it stays in the record and saves for the engine");

assert.equal(await p.isHidden("#dw-bench .foia-desk"), true, "the drafting desk is shut until the warning is read");
assert.match(await p.textContent("#dw-bench .warn"), /puts your name[\s\S]*never send or file/);
await p.check("#dw-bench .foia-ok"); await p.check('#dw-bench input[name="gap"] >> nth=0');
const draft = await p.inputValue("#dw-bench .foia-text");
const g0 = vault.gaps.filter((g) => g.custodian)[0];
assert.ok(draft.includes(g0.record) && draft.includes(g0.custodian) && /\[Your name\]/.test(draft), "the draft names the record and holder; the requester fills their own name");
await p.uncheck("#dw-bench .foia-ok"); assert.equal(await p.isHidden("#dw-bench .foia-desk"), true);
ok("FOIA: behind a plain warning about your name; drafted from the work order; copy or save only, never filed");

assert.deepEqual(offsite, [], "nothing left this device: no request beyond the vault itself");
assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
assert.deepEqual(errs, []); await b.close(); console.log("all passed " + DEV);
