// The analyst bench (bible §05): deeper drawers in the same room, for the person who will test Lacuna hard.
// Everything here stays on this device: files are fingerprinted in the browser (SHA-256), kept in its own storage
// (IndexedDB), and never uploaded. Originals are immutable; findings are a derived layer. A custody log is hash-chained
// like the engine's. Challenges need paper attached. FOIA drafting sits behind a plain warning and Lacuna never files.
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const day = (t) => { const d = new Date(t); return isNaN(d) ? String(t || "") : d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC"; };
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const sha256 = async (data) => hex(await crypto.subtle.digest("SHA-256", data));
  const KEEP_BYTES = 60 * 1024 * 1024;
  const STAMP = { documented: "Documented", proposed: "Proposed", disputed: "Disputed", none: "No evidence" };

  // ── local storage: files, custody, challenges ──
  let dbp = null;
  function idb() {
    return dbp || (dbp = new Promise((ok, no) => {
      const r = indexedDB.open("lacuna-bench", 1);
      r.onupgradeneeded = () => { const d = r.result; d.createObjectStore("files", { keyPath: "sha256" }); d.createObjectStore("custody", { keyPath: "seq" }); d.createObjectStore("challenges", { keyPath: "id", autoIncrement: true }); };
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
    }));
  }
  async function tx(store, mode, fn) { const d = await idb(); return new Promise((ok, no) => { const t = d.transaction(store, mode), s = t.objectStore(store); const out = fn(s); t.oncomplete = () => ok(out && "result" in out ? out.result : out); t.onerror = () => no(t.error); }); }
  const all = (store) => tx(store, "readonly", (s) => s.getAll());
  const get = (store, k) => tx(store, "readonly", (s) => s.get(k));
  const put = (store, v) => tx(store, "readwrite", (s) => s.put(v));
  const canon = (o) => JSON.stringify(o, Object.keys(o).sort());
  async function log(action, body) {
    const rows = await all("custody"); const last = rows[rows.length - 1];
    const e = { seq: last ? last.seq + 1 : 0, at: new Date().toISOString(), action, body: JSON.stringify(body), prev: last ? last.hash : "0".repeat(64) };
    e.hash = await sha256(new TextEncoder().encode(canon(e))); await put("custody", e); return e;
  }
  async function verify() {
    const rows = await all("custody"); let prev = "0".repeat(64);
    for (const [i, e] of rows.entries()) {
      const { hash, ...rest } = e;
      if (e.seq !== i) return `entry ${i}: sequence broken`;
      if (e.prev !== prev) return `entry ${i}: does not follow the one before`;
      if (await sha256(new TextEncoder().encode(canon(rest))) !== hash) return `entry ${i}: altered after it was written`;
      prev = hash;
    }
    return null;
  }

  // ── what a file says about itself (read, never trusted): PDF dates, author, producer, later edits ──
  function pdfMeta(bytes) {
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(bytes.length, 262144)));
    const tail = new TextDecoder("latin1").decode(bytes.subarray(Math.max(0, bytes.length - 262144)));
    const txt = head + tail, d = (k) => { const m = txt.match(new RegExp(k + "\\s*\\(D:(\\d{4})(\\d{2})?(\\d{2})?(\\d{2})?(\\d{2})?")); return m ? new Date(Date.UTC(+m[1], (+m[2] || 1) - 1, +m[3] || 1, +m[4] || 0, +m[5] || 0)) : null; };
    const f = (k) => { const m = txt.match(new RegExp("/" + k + "\\s*\\(([^)]{0,200})\\)")); return m ? m[1] : null; };
    const eofs = (new TextDecoder("latin1").decode(bytes).match(/%%EOF/g) || []).length;
    const pages = (new TextDecoder("latin1").decode(bytes).match(/\/Type\s*\/Page[^s]/g) || []).length;
    return { created: d("/CreationDate"), modified: d("/ModDate"), author: f("Author"), producer: f("Producer"), creator: f("Creator"), saves: eofs, pages };
  }
  function findings(rec, others) {
    const out = [], m = rec.meta || {}, now = Date.now();
    if (m.created && m.created.getTime() > now + 86400000) out.push(["impossible date", `It says it was created ${m.created.toISOString().slice(0, 10)}, which is in the future.`]);
    if (m.created && m.modified && m.modified < m.created) out.push(["impossible date", "It says it was modified before it was created."]);
    if (m.created && m.created.getUTCFullYear() < 1993) out.push(["date problem", `Its creation date (${m.created.getUTCFullYear()}) predates the PDF format: a digitisation date was overwritten, or the field was altered.`]);
    if (m.saves > 1) out.push(["edited", `The file was saved ${m.saves} times (incremental updates): it changed after it was first made.`]);
    for (const o of others) {
      if (o.sha256 === rec.sha256) continue;
      const sameName = o.sightings.some((s) => norm(s.name) === norm(rec.sightings[0].name));
      if (sameName) out.push(["conflicting copy", `Another file with the same name has different bytes (${o.sha256.slice(0, 12)}). Linked, never merged: compare them; a difference may be a redaction.`]);
      else if (o.meta && m.pages && o.meta.pages === m.pages && Math.abs(o.size - rec.size) / rec.size < 0.03) out.push(["near duplicate", `Same page count and nearly the same size as ${o.sha256.slice(0, 12)}. Linked, not merged.`]);
      if (sameName && o.meta && m.author && o.meta.author && o.meta.author !== m.author) out.push(["authorship mismatch", `Same name, different author field (“${m.author}” here, “${o.meta.author}” there).`]);
    }
    return out;
  }
  const norm = (n) => n.toLowerCase().replace(/\s*\(\d+\)(?=\.\w+$)/, "").replace(/[^a-z0-9.]+/g, "");

  async function importFiles(files, say) {
    for (const f of files) {
      const buf = new Uint8Array(await f.arrayBuffer()), s = await sha256(buf);
      const prev = await get("files", s), sighting = { name: f.name, lastModified: f.lastModified, importedAt: new Date().toISOString() };
      if (prev) {
        prev.sightings.push(sighting); await put("files", prev);
        await log("sighted again", { sha256: s, name: f.name }); say(`${f.name}: already on the bench (same bytes as ${prev.sightings[0].name}); provenance added, nothing duplicated.`);
        continue;
      }
      const isPdf = buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46;
      const rec = { sha256: s, size: buf.length, type: f.type || (isPdf ? "application/pdf" : ""), sightings: [sighting], meta: isPdf ? pdfMeta(buf) : null, blob: buf.length <= KEEP_BYTES ? new Blob([buf], { type: f.type }) : null };
      await put("files", rec); await log("imported", { sha256: s, name: f.name, size: buf.length });
      say(`${f.name}: fingerprinted ${s.slice(0, 16)}…, kept on this device.`);
    }
  }

  // ── the bench, drawn into its drawer ──
  async function render(body, data) {
    const files = await all("files"), chall = await all("challenges"), broken = await verify(), custody = await all("custody");
    const subs = data.claims.flatMap((c) => c.subclaims.map((s) => ({ c, s })));
    const a = data.audit || {};
    body.innerHTML = `<h3 class="drawer-title">Analyst bench</h3>
      <p class="drawer-note">Deeper drawers in the same room. Everything on this bench stays on this device: nothing is uploaded, nothing is sent.</p>

      <div class="bench-grid">
      <section class="bench-panel" aria-labelledby="b-arch"><h4 id="b-arch">Bring your own archive</h4>
        <p class="small">Files are fingerprinted (SHA-256) here and kept in this browser’s own storage. Originals are never changed; findings are a layer on top.</p>
        <label class="drop" tabindex="0"><input type="file" multiple class="sr" id="b-files"><span>Drop files here, or choose them</span></label>
        <p class="b-say" role="status" aria-live="polite"></p>
        <p class="small"><b>${files.length}</b> file fingerprint${files.length === 1 ? "" : "s"} · <b>${files.reduce((n, f) => n + f.sightings.length, 0)}</b> copies imported. Ten copies of one source count once: independence is counted by fingerprint, never by copies.</p>
        <ul class="ledger-list">${files.map((f) => { const fs = findings(f, files); return `<li><code>${esc(f.sha256.slice(0, 16))}</code> <span>${esc(f.sightings[0].name)}</span>${f.sightings.length > 1 ? ` <em>+${f.sightings.length - 1} identical cop${f.sightings.length > 2 ? "ies" : "y"}: ${esc(f.sightings.slice(1).map((x) => x.name).join(", "))}</em>` : ""}
          ${f.meta ? `<small>${f.meta.pages || "?"} pages${f.meta.created ? ` · created ${f.meta.created.toISOString().slice(0, 10)}` : ""}${f.meta.producer ? ` · ${esc(f.meta.producer)}` : ""}</small>` : ""}
          ${fs.length ? `<ul class="flags">${fs.map(([k, t]) => `<li><b>${esc(k)}</b> ${esc(t)}</li>`).join("")}</ul>` : ""}</li>`; }).join("")}</ul>
      </section>

      <section class="bench-panel" aria-labelledby="b-cust"><h4 id="b-cust">Chain of custody</h4>
        <p class="small">Every action on this bench is written to a hash-chained log: source → original → page → claim → verdict history. If an entry is altered, the chain says where.</p>
        <p class="custody-state ${broken ? "bad" : "good"}">${broken ? `Broken: ${esc(broken)}` : `Whole: ${custody.length} entr${custody.length === 1 ? "y" : "ies"}, each following the last.`}</p>
        <ol class="custody-log">${custody.slice(-8).reverse().map((e) => `<li><code>${esc(e.hash.slice(0, 10))}</code> ${esc(e.action)} · ${esc(day(e.at))}</li>`).join("")}</ol>
        <p class="small">The engine’s own chain: ${data.custody ? (data.custody.ok ? `whole, ${data.custody.entries} entries.` : `BROKEN: ${esc(data.custody.problem)}`) : "not reported."}</p>
      </section>

      <section class="bench-panel" aria-labelledby="b-adm"><h4 id="b-adm">What the engine admits</h4>
        <p class="small">Measured, not claimed. A truth seeker trusts the machine that shows its holes.</p>
        <dl class="adm"><dt>Documented precision on the gold set</dt><dd>${a.documented_precision == null ? "not yet measured" : Math.round(a.documented_precision * 100) + "%"} (floor ${Math.round((a.floor || 0.95) * 100)}%; below it the engine pauses itself)</dd>
          <dt>Gold items scored</dt><dd>${a.scored ?? 0}</dd><dt>Canaries failed</dt><dd>${(a.canaries_failed || []).length ? esc(a.canaries_failed.join(", ")) : "none"}</dd>
          <dt>Last run</dt><dd>${esc(day(data.built))}</dd></dl>
        <ul class="strata-list">${Object.entries(a.strata || {}).map(([k, v]) => `<li><span>${esc(k)}</span><span>${v.right}/${v.predicted}</span></li>`).join("")}</ul>
        <p class="small">Searched here, on these dates: ${(data.searches || []).length} search${(data.searches || []).length === 1 ? "" : "es"} logged (New Finds drawer).</p>
      </section>

      <section class="bench-panel" aria-labelledby="b-chal"><h4 id="b-chal">Challenge a label</h4>
        <p class="small">Dispute a stamp with paper attached. The challenge, its paper and its outcome stay in the record; labels are reversible.</p>
        ${files.length ? `<form class="challenge">
          <fieldset><legend>Which part</legend><div class="pick">${subs.filter(({ s }) => s.label).map(({ c, s }) => `<label><input type="radio" name="sub" value="${esc(s.id)}" required> <span>${esc(s.text)}</span> <b class="ink ${esc(s.label)}">${esc(STAMP[s.label] || "")}</b></label>`).join("")}</div></fieldset>
          <fieldset><legend>Your paper</legend><div class="pick">${files.map((f) => `<label><input type="radio" name="paper" value="${esc(f.sha256)}" required> <code>${esc(f.sha256.slice(0, 12))}</code> ${esc(f.sightings[0].name)}</label>`).join("")}</div></fieldset>
          <label class="arg">What the paper shows, and where (page)<textarea name="arg" rows="3" required></textarea></label>
          <button class="paper-btn" type="submit">File the challenge on this bench</button></form>`
          : `<p class="small">Bring a file onto the bench first: a challenge without paper is not a challenge.</p>`}
        <ul class="ledger-list">${chall.map((c) => `<li><b>#${c.id}</b> ${esc(c.subclaim)} · paper <code>${esc(c.paper.slice(0, 12))}</code> · ${esc(c.outcome)}<br><span class="small">${esc(c.argument)}</span></li>`).join("")}</ul>
        ${chall.length ? `<button class="paper-btn ghost" data-act="export">Save challenges for the engine (JSON)</button>` : ""}
      </section>

      <section class="bench-panel foia" aria-labelledby="b-foia"><h4 id="b-foia">Request a record (FOIA)</h4>
        <div class="warn plate is-brass"><p><b>Read this first.</b> A freedom-of-information request puts <b>your name</b> in front of the agency that holds the record. Lacuna will help you draft one from a gap’s work order, but it will never send or file anything: you review it and file it yourself, if you choose to.</p>
          <label><input type="checkbox" class="foia-ok"> I understand. Show the drafting desk.</label></div>
        <div class="foia-desk" hidden>
          <fieldset><legend>Which missing record</legend><div class="pick">${data.gaps.filter((g) => g.custodian).map((g, i) => `<label><input type="radio" name="gap" value="${i}"> <span>${esc(g.record)}</span></label>`).join("")}</div></fieldset>
          <label class="arg">Draft (edit freely; nothing leaves this page)<textarea class="foia-text" rows="12"></textarea></label>
          <div class="pf-ctl"><button class="paper-btn" data-act="copy">Copy the draft</button><button class="paper-btn" data-act="save">Save as a text file</button></div>
        </div>
      </section>
      </div>`;
    wire(body, data);
  }

  function draft(g) {
    return `[Your name]
[Your address or email]
[Date]

Freedom of Information Act request
To: the FOIA officer responsible for the records of ${g.custodian}

I request a copy of the following record:

  ${g.record}${g.date_range ? `\n  Date: ${g.date_range}` : ""}

${g.cited_in ? `This record is cited in a public document (fingerprint SHA-256 ${g.cited_in.sha256}, page ${g.cited_in.page}), which states that it was ${String(g.where_searched || "").toLowerCase().includes("on file") ? "on file as described above" : "referenced"}. ` : ""}${g.would_close ? `It is sought because: ${g.would_close}` : ""}

If any part is withheld, please release the remainder and cite the exemption for each withheld part. I prefer electronic copies.
[Fee category and any fee-waiver statement, if you choose to include one]

Sincerely,
[Your name]`;
  }

  function wire(body, data) {
    const say = (t) => { const p = $(".b-say", body); p.textContent = t; };
    const input = $("#b-files", body), drop = $(".drop", body);
    const take = async (files) => { if (!files.length) return; await importFiles([...files], say); const msg = $(".b-say", body).textContent; await render(body, data); $(".b-say", body).textContent = msg; };
    input.addEventListener("change", () => take(input.files));
    drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
    ["dragover", "dragenter"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); take(e.dataTransfer.files); });
    const form = $(".challenge", body);
    if (form) form.addEventListener("submit", async (e) => {
      e.preventDefault(); const f = new FormData(form);
      const c = { subclaim: f.get("sub"), paper: f.get("paper"), argument: String(f.get("arg")).trim(), at: new Date().toISOString(), outcome: "open" };
      const id = await put("challenges", c); await log("challenged", { subclaim: c.subclaim, paper: c.paper }); await render(body, data);
    });
    body.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-act]"); if (!b) return;
      if (b.dataset.act === "export") {
        const rows = await all("challenges"), blob = new Blob([JSON.stringify({ challenges: rows }, null, 1)], { type: "application/json" });
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "lacuna-challenges.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }
      if (b.dataset.act === "copy") { const t = $(".foia-text", body); t.select(); try { await navigator.clipboard.writeText(t.value); } catch (err) { document.execCommand("copy"); } }
      if (b.dataset.act === "save") { const blob = new Blob([$(".foia-text", body).value], { type: "text/plain" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "foia-draft.txt"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
    });
    const ok = $(".foia-ok", body), desk = $(".foia-desk", body), gaps = data.gaps.filter((g) => g.custodian);
    ok.addEventListener("change", () => { desk.hidden = !ok.checked; if (!ok.checked) $(".foia-text", body).value = ""; });
    $$('input[name="gap"]', body).forEach((r) => r.addEventListener("change", () => { $(".foia-text", body).value = draft(gaps[+r.value]); }));
  }

  document.addEventListener("lacuna:bench", (e) => render(e.detail.body, e.detail.data));
  window.LacunaBench = { sha256, pdfMeta, findings, verify };
})();
