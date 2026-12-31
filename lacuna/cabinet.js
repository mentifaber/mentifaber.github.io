// Lacuna's drawers: steel fronts, brass label frames, pulled one at a time. The Gap Register holds every work order and
// every parked part; New Finds holds what the engine acquired most recently and what each layer searched; the trust
// test holds the hard public examples, split, with no thumb on the scale. The analyst bench is the deepest drawer
// (bench.js). Everything is read from the engine's export.
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cab = $("#cabinet"), door = $("#to-board"); if (!cab) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const day = (iso) => { const d = new Date(iso); return isNaN(d) ? (iso || "") : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); };
  const STAMP = { documented: "Documented", proposed: "Proposed", disputed: "Disputed", none: "No evidence" };
  const STATE = { "not-yet-searched": "not yet searched", withheld: "withheld", destroyed: "destroyed", "never-created": "never created", missing: "missing", held: "held" };
  let data = null;
  const load = async () => data || (data = window.LacunaXray ? await window.LacunaXray.load() : await (await fetch("data/vault.json")).json());

  const where = (w) => typeof w === "string" ? w : (w || []).map((l) => `${l.source} (${l.layer}, ${day(l.at)})`).join("; ");
  function gaps(d) {
    const parked = d.claims.flatMap((c) => c.subclaims.filter((s) => !s.label).map((s) => ({ c, s })));
    return `<h3 class="drawer-title">Gap Register</h3>
      <p class="drawer-note">A gap is a work order, not a shrug. Each names the record that would settle it, who likely holds it, the dates, and where Lacuna already looked. Shown to everyone; requests are drafted only on the analyst bench.</p>
      <ul class="cards">${d.gaps.map((g) => `<li class="index-card"><b class="ic-kind">${esc(g.kind.replace(/-/g, " "))}${g.state && g.state !== g.kind ? ` · ${esc(STATE[g.state] || g.state)}` : ""}</b>
        <p class="ic-record">${esc(g.record)}</p><dl>${g.custodian ? `<dt>Likely held by</dt><dd>${esc(g.custodian)}</dd>` : ""}${g.date_range ? `<dt>Dates</dt><dd>${esc(g.date_range)}</dd>` : ""}
        <dt>Where searched</dt><dd>${esc(where(g.where_searched))}</dd>${g.would_close ? `<dt>Would settle it</dt><dd>${esc(g.would_close)}</dd>` : ""}
        ${g.cited_in ? `<dt>Found in</dt><dd>page ${g.cited_in.page} of <code>${esc(g.cited_in.sha256.slice(0, 12))}</code></dd>` : ""}${g.claim ? `<dt>For</dt><dd>${esc(g.claim)}</dd>` : ""}</dl></li>`).join("")}</ul>
      <h4 class="drawer-sub">Parked parts: not stamped, waiting for paper</h4>
      <ul class="cards">${parked.map(({ c, s }) => `<li class="index-card parked"><b class="ic-kind">${esc(c.id)} · ${esc(s.rule.replace("gap:", "").replace(/-/g, " "))}</b><p class="ic-record">${esc(s.text)}</p><p class="ic-why">${esc(s.why)}</p>
        <button class="ic-open" data-claim="${esc(c.id)}">Open the folder</button></li>`).join("")}</ul>`;
  }
  function finds(d) {
    const docs = d.new_finds || [];
    return `<h3 class="drawer-title">New Finds</h3>
      <p class="drawer-note">What the engine acquired most recently, by fingerprint, and every search it ran: where, when, what it found, and what that layer cannot see. “No result in this reading room” is recorded as exactly that.</p>
      <ul class="cards">${docs.map((f) => { const doc = d.documents[f.sha256] || {}; const pg = doc.pages && Object.values(doc.pages)[0];
        return `<li class="index-card find">${pg ? `<img src="${pg.startsWith("data:") ? pg : "data/pages/" + esc(pg)}" alt="" loading="lazy">` : ""}<b class="ic-kind">acquired ${esc(day(f.first_seen))}</b><p class="ic-record">${esc(f.title || doc.title || "A record")} · ${esc(f.custodian)}</p>
          <dl><dt>Fingerprint</dt><dd><code>${esc(f.sha256.slice(0, 24))}…</code></dd><dt>From</dt><dd><a href="${esc(f.url)}" rel="noopener noreferrer" target="_blank">${esc(f.url.replace(/^https?:\/\//, ""))}</a></dd>${doc.read ? `<dt>Read</dt><dd>${doc.read.length} pages; ${doc.read.filter((p) => p.agreed).length} with two readings agreed</dd>` : ""}</dl></li>`; }).join("") || `<li class="index-card"><p>Nothing acquired yet.</p></li>`}</ul>
      <h4 class="drawer-sub">The search log</h4>
      <table class="ledger"><caption class="sr">Every search the engine ran</caption><thead><tr><th scope="col">Source</th><th scope="col">Layer</th><th scope="col">When</th><th scope="col">Found</th><th scope="col">Cannot see</th></tr></thead>
        <tbody>${(d.searches || []).map((s) => `<tr><td>${esc(s.source)}</td><td>${esc(s.layer)}</td><td>${esc(day(s.at))}</td><td>${s.found}</td><td>${esc(s.cannot_see || "")}</td></tr>`).join("")}</tbody></table>`;
  }
  function trust(d) {
    const cs = d.claims.filter((c) => c.drawer === "trust-test");
    return `<h3 class="drawer-title">Trust test</h3>
      <p class="drawer-note">Hard examples, split into parts. No thumb on the scale. A documented part does not carry the rest, and a missing part does not erase the paper that exists. A folder Lacuna has not searched says so.</p>
      <ul class="folders">${cs.map((c) => { const n = (k) => c.subclaims.filter((s) => (s.label || "gap") === k).length;
        const tally = [["documented", "Documented"], ["proposed", "Proposed"], ["disputed", "Disputed"], ["none", "No evidence"], ["gap", "Gaps"]].filter(([k]) => n(k)).map(([k, w]) => `<span class="t ${k}">${w} ${n(k)}</span>`).join("");
        const searched = c.subclaims.some((s) => s.rule !== "gap:not-searched");
        return `<li><button class="tt" data-claim="${esc(c.id)}"><span class="folder-mini"><span class="tab">${esc(c.id.replace(/-/g, " "))}</span></span><span class="tt-heard">“${esc(c.heard || c.text)}”</span>${c.split ? `<span class="tt-split">${esc(c.split)}</span>` : ""}<span class="tt-tally">${searched ? tally : '<span class="t gap">Not searched yet. No stamp.</span>'}</span></button></li>`; }).join("")}</ul>`;
  }
  const FILL = { gaps, finds, trust };

  async function pull(name) {
    const d = await load();
    const front = $(`.drawer-front[data-drawer="${name}"]`, cab), body = $(`.drawer-body[data-drawer="${name}"]`, cab), open = front.getAttribute("aria-expanded") === "true";
    $$(".drawer-front", cab).forEach((f) => f.setAttribute("aria-expanded", "false")); $$(".drawer-body", cab).forEach((b) => { b.hidden = true; b.classList.remove("out"); });
    if (open) return;
    front.setAttribute("aria-expanded", "true");
    if (FILL[name]) body.innerHTML = FILL[name](d); else document.dispatchEvent(new CustomEvent("lacuna:bench", { detail: { body, data: d } }));
    body.hidden = false; if (window.LacunaPaper) window.LacunaPaper.dressAll(body);
    requestAnimationFrame(() => requestAnimationFrame(() => body.classList.add("out")));
    if (window.LacunaVault) window.LacunaVault.guideTo(body, 1200);
    if (window.LacunaSound) window.LacunaSound.play("drawer");
  }
  $$(".drawer-front", cab).forEach((f) => f.addEventListener("click", () => pull(f.dataset.drawer)));
  cab.addEventListener("click", (e) => { const b = e.target.closest("[data-claim].ic-open, .tt"); if (b && window.LacunaXray) window.LacunaXray.show(b.dataset.claim); });

  async function show() {
    const d = await load(); cab.hidden = false;
    const n = { gaps: d.gaps.length + d.claims.flatMap((c) => c.subclaims).filter((s) => !s.label).length, finds: (d.new_finds || []).length, trust: d.claims.filter((c) => c.drawer === "trust-test").length };
    $$(".drawer-front", cab).forEach((f) => { if (n[f.dataset.drawer] != null) $(".count", f).textContent = n[f.dataset.drawer]; });
  }
  door.addEventListener("click", show);
  window.LacunaCabinet = { pull, show };
})();
