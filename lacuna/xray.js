// Lacuna's claim x-ray. A fed claim is matched against what the engine has actually checked (data/vault.json, written
// by the engine after its audit gate passed). If the engine has paper on it, the claim splits into subclaim slips and a
// stamp lands on each, after the cold light settles on that slip. If not, the honest slip says so and nothing is
// stamped. The vault stays quiet while it looks: no spinner, no busy theatre.
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const strip = $("#strip"), slip = $("#slip"), xray = $("#xray"), slips = $(".slips", xray), dlg = $("#paper");
  if (!strip) return;
  // the example claim must never clip mid-phrase: phones get a shorter one that fits their strip
  const fitPlaceholder = () => { strip.claim.placeholder = matchMedia("(max-width: 560px)").matches ? "“Phones slowed on purpose.”" : "“Updates slow old phones on purpose.”"; };
  fitPlaceholder(); matchMedia("(max-width: 560px)").addEventListener("change", fitPlaceholder);
  let data = null, current = null, mode = "quiet", run = 0;
  const STAMP = { documented: "Documented", proposed: "Proposed", disputed: "Disputed", none: "No evidence" };
  const wait = (ms) => new Promise((r) => setTimeout(r, reduce ? 0 : ms));
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const day = (iso) => { if (!iso) return ""; const d = new Date(iso); return isNaN(d) ? iso : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); };

  async function load() {
    if (data) return data;
    const r = await fetch("data/vault.json", { cache: "no-cache" });
    if (!r.ok) throw new Error("no export");
    return (data = await r.json());
  }

  // ── matching: which checked claim (if any) is the one fed in. Shared content words, weighted by rarity. ──
  const STOP = new Set("a an the of to in on for by with and or as at is are was were be been it its this that they them their there what when who how did does do has have had not no but so if than then from into about over just also very".split(" "));
  const words = (t) => (t.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => !STOP.has(w) && w.length > 2).map((w) => w.replace(/(ing|ed|es|s)$/, ""));
  function match(q, d) {
    const qw = new Set(words(q)); if (!qw.size) return null;
    const df = {}; const docs = d.claims.map((c) => { const ws = new Set(words([c.heard, c.text, ...c.subclaims.map((s) => s.text)].join(" "))); ws.forEach((w) => (df[w] = (df[w] || 0) + 1)); return ws; });
    let best = null;
    d.claims.forEach((c, i) => {
      let s = 0, hits = 0; qw.forEach((w) => { if (docs[i].has(w)) { s += 1 / df[w]; hits++; } });
      const score = s / Math.sqrt(qw.size);
      // most of what was said must be about this claim: one shared rare word ("phone") is not a match
      if (hits >= 2 && hits / qw.size >= 0.5 && score > 0.45 && (!best || score > best.score)) best = { c, score };
    });
    return best && best.c;
  }

  const stamp = (label) => window.LacunaStamp(label);

  function confText(c) {
    if (!c) return "";
    if (c.percent == null) return c.note || "insufficient paper to score";
    return c.range ? `${c.range[0]}–${c.range[1]}%` : `${c.percent}%`;
  }
  const FACTORS = ["scan/OCR quality", "source provenance", "independence of sources", "agreement", "completeness", "extraction certainty"];
  function factors(c) {
    if (!c || !c.factors || !Object.keys(c.factors).length) return `<p class="typed small">Insufficient paper to score; no factors to show.</p>`;
    return `<ul class="factors" aria-label="What the percentage is made of">${FACTORS.map((k) => { const v = c.factors[k] ?? 0;
      return `<li${k === c.weakest ? ' class="weak"' : ""}><span>${esc(k)}${k === c.weakest ? " (weakest)" : ""}</span><i style="--v:${v}"><b></b></i><em>${Math.round(v * 100)}</em></li>`; }).join("")}</ul>`;
  }

  function searchedLine(s) {
    const L = (s.searched && s.searched.layers) || [], at = L.length ? day(L[L.length - 1].at) : "";
    const n = s.searched ? `${s.searched.documents} record${s.searched.documents === 1 ? "" : "s"}, ${s.searched.pages} page${s.searched.pages === 1 ? "" : "s"}` : "";
    return `Rule: ${esc((s.rule || "").replace(":", " · "))}${at ? ` · searched ${at}` : ""}${n ? ` · ${n}` : ""}`;
  }

  function slipHTML(s, i, n) {
    const gap = !s.label;
    const ev = s.evidence || [];
    const supports = ev.filter((e) => e.role !== "contradicts"), against = ev.filter((e) => e.role === "contradicts");
    const fault = s.label === "disputed" && against.length ? `<div class="fault" aria-label="Where the papers disagree">
        <div class="side"><b>Says so</b>${supports.slice(0, 1).map((e) => `<q>${esc(e.quote)}</q><cite>${esc(e.custodians[0])}, p. ${e.page}</cite>`).join("") || "<q>The claim as repeated.</q>"}</div>
        <svg class="crack" viewBox="0 0 24 200" preserveAspectRatio="none" aria-hidden="true"><path d="M12 0 L7 30 L15 58 L8 92 L16 128 L9 160 L13 200"/></svg>
        <div class="side"><b>Says otherwise</b>${against.slice(0, 1).map((e) => `<q>${esc(e.quote)}</q><cite>${esc(e.custodians[0])}, p. ${e.page}</cite>`).join("")}</div></div>` : "";
    return `<li><article class="sheet slip${gap ? " is-gap" : ""}" data-seed="${esc(s.id)}" data-burnt="${(0.25 + (i % 3) * 0.18).toFixed(2)}" data-marks="${i % 2 ? "staple" : "pin"}" data-tilt="1.8" tabindex="-1" aria-labelledby="h-${esc(s.id)}">
      <i class="tone" aria-hidden="true"></i>
      <span class="part typed">Part ${i + 1} of ${n}</span>
      <h3 class="typed" id="h-${esc(s.id)}">${esc(s.text)}</h3>
      <div class="verdict">${gap ? `<span class="gap-tag">Not stamped · parked in the Gap Register</span>` : `<div class="stamp ${s.label}">${stamp(s.label)}</div><span class="conf" title="Rates the paper under the stamp; never overrides it">${esc(confText(s.confidence))}</span>`}</div>
      <p class="typed why">${esc(s.why)}</p>
      ${fault}
      <p class="rule">${searchedLine(s)}</p>
      <div class="prove-only">${gap ? "" : factors(s.confidence)}</div>
      ${ev.length ? `<div class="papers">${ev.map((e, k) => `<button class="paper-btn" data-sub="${esc(s.id)}" data-ev="${k}">${e.role === "contradicts" ? "Show the paper against it" : e.role === "unreadable" ? "Show the unreadable paper" : "Show me the paper"} · p. ${e.page}</button>`).join("")}</div>` : ""}
    </article></li>`;
  }

  function gapsFor(c) {
    const docs = new Set(c.subclaims.flatMap((s) => (s.evidence || []).map((e) => e.sha256)));
    return (data.gaps || []).filter((g) => (g.claim && g.claim.startsWith(c.id + ".")) || (g.cited_in && docs.has(g.cited_in.sha256)));
  }
  const STATE = { "not-yet-searched": "not yet searched", withheld: "withheld", destroyed: "destroyed", "never-created": "never created", missing: "missing" };
  function tagHTML(g) {
    return `<li class="tag plate"><i class="rivet" style="left:7px;top:7px"></i><i class="rivet" style="right:7px;top:7px"></i>
      <b class="engraved">${esc(g.kind.replace(/-/g, " "))}${g.state && g.state !== g.kind ? ` · ${esc(STATE[g.state] || g.state)}` : ""}</b>
      <p>${esc(g.record)}</p>
      <dl>${g.custodian ? `<dt>Likely held by</dt><dd>${esc(g.custodian)}</dd>` : ""}${g.date_range ? `<dt>Dates</dt><dd>${esc(g.date_range)}</dd>` : ""}
      <dt>Where searched</dt><dd>${esc(typeof g.where_searched === "string" ? g.where_searched : (g.where_searched || []).map((l) => `${l.source} (${l.layer}), ${day(l.at)}`).join("; "))}</dd>
      ${g.would_close ? `<dt>Would settle it</dt><dd>${esc(g.would_close)}</dd>` : ""}</dl></li>`;
  }

  // ── feeding a claim ──
  async function feed(q) {
    const my = ++run;
    slip.hidden = true;
    let d; try { d = await load(); } catch (e) { d = null; }
    const c = d && match(q, d);
    if (my !== run) return;
    if (!c) {
      xray.hidden = true; slip.hidden = false; $("[data-claim]", slip).textContent = q;
      ask.offer(q);
      if (window.LacunaPaper) window.LacunaPaper.sheet(slip);
      showSamples(); return;
    }
    current = c; render(c, q); await reveal(my);
  }

  function render(c, q) {
    $(".heard", xray).textContent = c.heard || c.text;
    const fed = $(".fed", xray); const same = q && words(q).join(" ") === words(c.heard || "").join(" ");
    fed.hidden = !q || same; if (!same && q) fed.textContent = `You fed: “${q}”. The engine has checked the claim above; this is its paper.`;
    $(".splitnote", xray).textContent = c.split || "Each part is stamped on its own paper; this slip never carries one verdict for all of them.";
    $(".partcount", xray).textContent = `${c.subclaims.length} parts, each stamped on its own paper.`;
    slips.innerHTML = c.subclaims.map((s, i) => slipHTML(s, i, c.subclaims.length)).join("");
    const gaps = gapsFor(c), miss = $(".missing", xray);
    miss.hidden = !gaps.length; $(".tags", miss).innerHTML = gaps.map(tagHTML).join("");
    xray.hidden = false; xray.classList.toggle("prove", mode === "prove");
    if (window.LacunaPaper) window.LacunaPaper.dressAll(xray);
  }

  async function reveal(my) {
    const claimSlip = $(".claim-slip", xray), items = $$(".slips > li", xray);
    xray.classList.remove("settled"); items.forEach((li) => li.classList.add("held"));
    claimSlip.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    await wait(450);
    if (window.LacunaVault) await window.LacunaVault.guideTo(claimSlip, 1300); // the machine sweeps the light first
    for (const [i, li] of items.entries()) {                                     // the claim splits: slips come off it one by one
      if (my !== run) return;
      li.classList.remove("held"); await wait(140);
    }
    await wait(500);
    for (const li of items) {                                                    // each stamp lands after the light settles on its slip
      if (my !== run) return;
      const sheet = $(".slip", li), st = $(".stamp, .gap-tag", li);
      const r = sheet.getBoundingClientRect(); if (r.top > innerHeight * 0.7 || r.bottom < 0) { sheet.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" }); await wait(380); }
      if (window.LacunaVault) await window.LacunaVault.guideTo(sheet, 900);
      await wait(160);
      if (st) { st.classList.add("landed"); sheet.classList.add("pressed"); if (window.LacunaSound && st.classList.contains("stamp")) window.LacunaSound.play("stamp"); }
      await wait(520);
    }
    xray.classList.add("settled");
    if (mode === "prove") narrate.start();
  }

  // ── asking the crawler: a claim nobody has searched goes to the queue; the engine (on its owner's machine) pulls it,
  //    searches only its fixed list of public archives, and the stamped answer comes back here. Tickets live in this
  //    browser only. Nothing is pretended while it waits. ──
  const ask = (() => {
    const API = "/api/lacuna", KEY = "lacuna-asked";
    const list = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { return []; } };
    const save = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l.slice(-20))); } catch (e) {} };
    const box = () => $(".ask-box", slip);
    function say(html) { box().innerHTML = html; }
    function offer(q) {
      const mine = list().find((t) => t.claim.trim().toLowerCase() === q.trim().toLowerCase());
      if (mine) return status(mine);
      say(`<button class="paper-btn" data-ask>Send it to the crawler</button><p class="typed small">It searches public archives only, never people, and never an address you give it. An answer can take hours; this page checks back on its own.</p><p class="typed small disclose">Your claim waits in a queue on this site for the crawler on Anders’s machine, and is deleted after 30 days. Sending sets one cookie, only to count today’s asks.</p>`);
      $("[data-ask]", slip).onclick = () => send(q);
    }
    async function send(q) {
      say(`<p class="typed small">Handing the claim to the queue…</p>`);
      let r; try { r = await fetch(`${API}/ask`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ claim: q }) }); } catch (e) { r = null; }
      if (!r || r.status === 404 || r.status === 501) return say(`<p class="typed small"><b>The crawler’s intake isn’t connected yet.</b> Nothing was sent; the claim stays unsearched.</p>`);
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) return say(`<p class="typed small"><b>Today’s questions are full.</b> The crawler keeps a small, slow footprint; try again tomorrow.</p>`);
      if (!r.ok) return say(`<p class="typed small"><b>Not sent.</b> ${esc(j.note || j.error || "The queue refused it.")}</p>`);
      const t = { ticket: j.ticket, claim: q, at: Date.now(), state: j.state || "queued" }; save([...list().filter((x) => x.ticket !== t.ticket), t]); status(t); watch();
    }
    function status(t) {
      const S = { queued: "Queued for the crawler.", searching: "The crawler is searching the record now.", held: "Searched, but held: the audit gate is paused, so nothing is published yet.", refused: "The crawler would not take it.", failed: "The search failed; it will not be stamped." };
      if (t.state === "done") return say(`<p class="typed small"><b>Searched.</b> <button class="paper-btn" data-open="${esc(t.ticket)}">Open the answer</button></p>`), ($("[data-open]", slip).onclick = () => openAnswer(t.ticket));
      say(`<p class="typed small"><b>${S[t.state] || S.queued}</b>${t.note ? " " + esc(t.note) : ""}</p><p class="typed small">Ticket <code>${esc(String(t.ticket).slice(0, 10))}</code> · kept in this browser only.</p>`);
    }
    async function poll() {
      const l = list(); let changed = false;
      for (const t of l.filter((x) => !["done", "refused", "failed"].includes(x.state))) {
        try { const r = await fetch(`${API}/ask/${encodeURIComponent(t.ticket)}`); if (!r.ok) continue; const j = await r.json(); if (j.state && j.state !== t.state) { Object.assign(t, j); changed = true; } } catch (e) {}
      }
      if (changed) { save(l); const shown = list().find((x) => x.claim === $("[data-claim]", slip).textContent); if (shown && !slip.hidden) status(shown); }
      return l.some((x) => !["done", "refused", "failed"].includes(x.state));
    }
    let timer = 0; function watch() { clearInterval(timer); timer = setInterval(async () => { if (!(await poll())) clearInterval(timer); }, 60000); }
    async function openAnswer(ticket) {
      const t = list().find((x) => x.ticket === ticket); if (!t) return;
      let res = t.result;
      if (!res) { try { const r = await fetch(`${API}/ask/${encodeURIComponent(ticket)}`); const j = await r.json(); res = j.result; } catch (e) {} }
      if (!res || !res.claims || !res.claims.length) return say(`<p class="typed small">The answer could not be fetched just now.</p>`);
      const d = await load();
      for (const c of res.claims) if (!d.claims.some((x) => x.id === c.id)) d.claims.push(c);
      Object.assign(d.documents, res.documents || {}); d.gaps = [...(d.gaps || []), ...(res.gaps || []).filter((g) => !(d.gaps || []).some((x) => x.id === g.id))];
      const my = ++run; current = res.claims[0]; slip.hidden = true; render(current, t.claim); await reveal(my);
    }
    if (list().some((x) => !["done", "refused", "failed"].includes(x.state))) { poll(); watch(); }
    return { offer, list, openAnswer };
  })();

  // ── Show me the paper ──
  function openPaper(subId, k) {
    const s = current.subclaims.find((x) => x.id === subId), e = s.evidence[k], doc = data.documents[e.sha256] || {};
    const img = $(".scan img", dlg), file = doc.pages && doc.pages[String(e.page)];
    img.src = file ? (file.startsWith("data:") ? file : "data/pages/" + file) : ""; img.alt = `Page ${e.page} of the record held by ${e.custodians[0]}${file ? "" : " (no image exported)"}`;
    $(".hl", dlg).innerHTML = (e.highlight || []).map(([x, y, w, h]) => `<i style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%"></i>`).join("");
    const pages = doc.read ? doc.read.length : null;
    $("figcaption", dlg).textContent = `Page ${e.page}${pages ? ` of ${pages}` : ""} · ${e.tier ? `read by two engines (tier ${e.tier}${e.ocr_agreed ? ", agreed" : ", not agreed"})` : "the file's own text"}`;
    $("#paper-title").textContent = e.role === "contradicts" ? "The paper against it" : e.role === "unreadable" ? "Paper that cannot be read reliably yet" : "The paper";
    $(".quote", dlg).textContent = e.quote;
    $(".variants", dlg).innerHTML = (e.variants && e.variants.length) ? `<p class="typed small">Where the two readings differ, verbatim (this reading · the other):</p><ul>${e.variants.map(([a, b]) => `<li><span>${esc(a)}</span> · <span>${esc(b) || "(missing)"}</span></li>`).join("")}</ul>` : (e.tier ? `<p class="typed small">The two readings agree on every word of this passage.</p>` : "");
    const ret = (doc.retrieved || [])[0] || {};
    $(".custody", dlg).innerHTML = [
      ["Held by", esc((doc.custodians || e.custodians).join("; "))],
      ["Archive copy", `<a href="${esc(e.url)}" rel="noopener noreferrer" target="_blank">${esc(e.url.replace(/^https?:\/\//, ""))}</a>`],
      ["Retrieved", `${esc(day(ret.at))}${ret.via ? ` (${esc(ret.via)})` : ""}`],
      ["SHA-256", `<code>${esc(e.sha256)}</code>`], ["SHA-1", `<code>${esc(doc.sha1 || "")}</code>`],
      ["Read by", esc((doc.engines || e.readings || []).join(", "))],
      ["Chain", `source → original <code>${esc(e.sha256.slice(0, 12))}</code> → page ${e.page} → this part → ${esc(STAMP[s.label] || "not stamped")} (${esc(s.rule)})`],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
    // evidence strata: the core sample, newest on top, so a retelling, a later release and the original never blur
    const M = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
    const when = (v) => { const m = v.match(/(\d{1,2})?\s*([A-Za-z]+)\s*(\d{1,2})?,?\s*(\d{4})/); return m ? Date.UTC(+m[4], M[m[2].toLowerCase()] ?? 0, +(m[1] || m[3] || 1)) : 0; };
    const dates = (doc.dates || []).slice().sort((a, b) => when(a) - when(b));
    const layers = [
      ["Heard", current.heard || current.text, "today"],
      ["This copy", `Retrieved from ${ret.custodian || e.custodians[0]}`, day(ret.at)],
      ["The record", doc.title || "The original document", dates.length ? (dates.length > 1 ? `${dates[0]} – ${dates[dates.length - 1]}` : dates[0]) : (doc.era ? `${doc.era}s` : "date unread")],
    ];
    $(".strata", dlg).innerHTML = `<h3 class="typed small">Evidence strata</h3><ol>${layers.map(([k, t, d], i) => `<li class="layer l${i}"><b>${esc(k)}</b><span>${esc(t)}</span><em>${esc(d)}</em></li>`).join("")}</ol>`;
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute("open", "");
    if (window.LacunaSound) window.LacunaSound.play("rustle");
    $(".close", dlg).focus();
  }
  $(".close", dlg).addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (ev) => { if (ev.target === dlg) dlg.close(); });
  xray.addEventListener("click", (ev) => { const b = ev.target.closest(".paper-btn"); if (b) openPaper(b.dataset.sub, +b.dataset.ev); });

  // ── quiet or prove-it: a lever, not a toggle chip ──
  const narrate = (() => {
    const box = $(".narrator", xray), text = $(".narr-text", box); let steps = [], at = 0;
    function build() {
      const c = current, s = [];
      s.push([$(".claim-slip", xray), `The claim, as heard: “${(c.heard || c.text).replace(/[.?!]$/, "")}.” Lacuna splits it into ${c.subclaims.length} parts that can each be true or false on their own.`]);
      $$(".slips .slip", xray).forEach((el, i) => { const sc = c.subclaims[i];
        s.push([el, `Part ${i + 1}: ${sc.label ? `stamped ${STAMP[sc.label]}` : "not stamped, parked as a gap"}. ${sc.why}`]);
        if (sc.evidence && sc.evidence.length) s.push([el, `The paper: “${sc.evidence[0].quote.slice(0, 180)}${sc.evidence[0].quote.length > 180 ? "…" : ""}” (${sc.evidence[0].custodians[0]}, page ${sc.evidence[0].page}). Open it with “Show me the paper”.`]);
        if (sc.label === "disputed") s.push([el, "The fault line: both papers are cited side by side; neither is hidden."]);
        if (sc.confidence && sc.confidence.factors && Object.keys(sc.confidence.factors).length) s.push([el, `The percentage beside the stamp rates the paper, not the claim. Weakest factor here: ${sc.confidence.weakest}.`]);
      });
      const m = $(".missing", xray); if (!m.hidden) s.push([m, "What is missing: each gap names the record that would settle it, who likely holds it, and where Lacuna already looked."]);
      return s;
    }
    function show() { const [el, t] = steps[at]; text.textContent = t; $$(".narrating", xray).forEach((x) => x.classList.remove("narrating")); el.classList.add("narrating");
      el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" }); if (window.LacunaVault) window.LacunaVault.guideTo(el, 800); $(".narr-next", box).textContent = at < steps.length - 1 ? "Next" : "Done"; }
    return {
      start() { steps = build(); at = 0; box.hidden = false; show(); },
      next() { if (at < steps.length - 1) { at++; show(); } else this.stop(); },
      stop() { box.hidden = true; $$(".narrating", xray).forEach((x) => x.classList.remove("narrating")); setMode("quiet"); },
    };
  })();
  $(".narr-next", xray).addEventListener("click", () => narrate.next());
  $(".narr-stop", xray).addEventListener("click", () => narrate.stop());
  function setMode(m) {
    mode = m; xray.classList.toggle("prove", m === "prove");
    $$(".lever-pos", xray).forEach((b) => b.setAttribute("aria-checked", String(b.dataset.mode === m)));
    $(".lever-pair", xray).dataset.mode = m;
  }
  $$(".lever-pos", xray).forEach((b) => b.addEventListener("click", () => { setMode(b.dataset.mode); if (b.dataset.mode === "prove" && current && xray.classList.contains("settled")) narrate.start(); if (b.dataset.mode === "quiet") $(".narrator", xray).hidden = true; }));
  $(".lever-pair", xray).addEventListener("keydown", (ev) => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(ev.key)) { ev.preventDefault(); const m = mode === "quiet" ? "prove" : "quiet"; $(`.lever-pos[data-mode="${m}"]`, xray).click(); $(`.lever-pos[data-mode="${m}"]`, xray).focus(); } });

  // ── sample slips: training wheels, not the boundary ──
  async function showSamples() {
    let d; try { d = await load(); } catch (e) { return; }
    const box = $("#samples"), row = $(".sample-row", box);
    if (!d.claims.length) return;
    row.innerHTML = d.claims.map((c) => `<button class="sample sheet" data-seed="sample-${esc(c.id)}" data-tilt="2.4" data-q="${esc(c.heard || c.text)}"><i class="tone" aria-hidden="true"></i><span class="typed">“${esc(c.heard || c.text)}”</span></button>`).join("");
    box.hidden = false; if (window.LacunaPaper) window.LacunaPaper.dressAll(box);
  }
  $("#samples").addEventListener("click", (ev) => { const b = ev.target.closest(".sample"); if (!b) return; strip.claim.value = b.dataset.q; feed(b.dataset.q); });

  strip.addEventListener("submit", (e) => { e.preventDefault(); const q = strip.claim.value.trim(); if (!q) { strip.claim.focus(); return; } feed(q); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !dlg.open && current) { run++; $$(".slips > li", xray).forEach((li) => li.classList.remove("held")); $$(".stamp, .gap-tag", xray).forEach((s) => s.classList.add("landed")); xray.classList.add("settled"); } });
  showSamples();
  window.LacunaXray = {
    feed, load, match: (q) => data && match(q, data),
    // the board walks here: open a claim's folder (its x-ray) or one paper, without re-matching text
    async show(claimId) { const d = await load(); const c = d.claims.find((x) => x.id === claimId); if (!c) return; const my = ++run; current = c; slip.hidden = true; render(c, null); await reveal(my); },
    async paper(claimId, subId, k) { const d = await load(); current = d.claims.find((x) => x.id === claimId) || current; openPaper(subId, k); },
  };
})();
