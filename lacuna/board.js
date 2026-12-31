// Lacuna's investigation board (bible §06): a charcoal slate deeper in the vault. Folders (claims), slips (their parts),
// record papers and black voids, pinned up; strings between them carry their proof status in their tension:
// taut = documented, sagging = proposed, frayed = disputed, a string into a void = a gap. Tap a paper and its strings
// light; tap a string and the paper that proves it opens right there, while the light settles onto it. A brass lever
// with four detents re-pins the same vault by category, era, agency or evidence label; strings follow their papers and
// voids stay voids. Everything here comes from the engine's export; nothing is drawn that the paper does not hold.
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const board = $("#board"), door = $("#to-board"); if (!board || !door) return;
  const slate = $(".slate", board), pins = $(".pins", board), svg = $(".strings", board), plates = $(".plates", board), proof = $(".proof", board), wrap = $(".slate-wrap", board);
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const NS = "http://www.w3.org/2000/svg";
  const STAMP = { documented: "Documented", proposed: "Proposed", disputed: "Disputed", none: "No evidence", gap: "Gap" };
  const SECTORS = [["secret-projects", "01", "Secret Projects"], ["medicine-injections", "02", "Medicine & Injections"], ["sound-frequency", "03", "Sound & Frequency"]];
  const LATER = "Later, empty until earned: Paranormal · Aliens/UAP · Technology · History · Local";
  const QUESTION = { category: "What lives in this room of the vault?", era: "What was happening at the same time?", agency: "Who keeps showing up?", label: "How much of this is actually paper?" };
  const ORDER = { documented: 0, proposed: 1, disputed: 2, none: 3, gap: 4 };
  let data = null, items = [], strings = [], sort = "category", anims = [], loop = 0, built = false;

  // ── the model: every item and string comes from the export ──
  function model(d) {
    const I = new Map(), S = [];
    const add = (o) => { I.set(o.id, o); return o; };
    const docCat = {}, docBest = {};
    for (const c of d.claims) {
      add({ id: "f:" + c.id, type: "folder", claim: c, cat: c.category, era: "today", agency: null, group: c.id });
      c.subclaims.forEach((s, i) => {
        const ev = s.evidence || [], doc = ev[0] && d.documents[ev[0].sha256];
        add({ id: "s:" + s.id, type: "slip", claim: c, sub: s, n: i + 1, label: s.label || "gap", cat: c.category, era: doc ? doc.era : null, agency: doc && doc.agencies ? doc.agencies[0] : null, group: c.id });
        for (const e of ev) { docCat[e.sha256] = docCat[e.sha256] || c.category; if (s.label && (docBest[e.sha256] == null || ORDER[s.label] < ORDER[docBest[e.sha256]])) docBest[e.sha256] = s.label; }
      });
    }
    for (const [sha, doc] of Object.entries(d.documents)) {
      const owner = d.claims.find((c) => c.subclaims.some((s) => (s.evidence || []).some((e) => e.sha256 === sha)));
      add({ id: "d:" + sha, type: "record", doc, sha, cat: docCat[sha], era: doc.era, agency: (doc.agencies || [])[0] || null, label: docBest[sha] || "gap", group: owner ? owner.id : sha });
    }
    for (const g of d.gaps || []) {
      const claimId = g.claim ? g.claim.split(".")[0] : null, c = claimId && d.claims.find((x) => x.id === claimId);
      const fromDoc = g.cited_in && I.get("d:" + g.cited_in.sha256);
      const y = (String(g.date_range || "").match(/(1[89]|20)\d\d/) || [])[0];
      add({ id: "v:" + g.id, type: "void", gap: g, cat: c ? c.category : fromDoc ? fromDoc.cat : null, era: y ? Math.floor(+y / 10) * 10 : null, agency: null, label: "gap", group: c ? c.id : fromDoc ? fromDoc.group : "gaps" });
    }
    for (const st of d.strings || []) {
      if (st.subclaim && st.doc) {
        const sub = I.get("s:" + st.subclaim), k = sub ? (sub.sub.evidence || []).findIndex((e) => e.sha256 === st.doc && e.page === st.page) : -1;
        if (sub && I.get("d:" + st.doc)) S.push({ id: `${st.subclaim}>${st.doc.slice(0, 8)}:${st.page}`, a: "s:" + st.subclaim, b: "d:" + st.doc, tension: st.tension, sub, k });
      } else if (st.subclaim) {
        const sub = I.get("s:" + st.subclaim); if (!sub) continue;
        let v = I.get("v:claim:" + st.subclaim);
        if (!v) v = add({ id: "v:sub:" + st.subclaim, type: "void", gap: null, unsearched: sub.sub, cat: sub.cat, era: null, agency: null, label: "gap", group: sub.group });
        S.push({ id: st.subclaim + ">void", a: sub.id, b: v.id, tension: "void", sub });
      } else if (st.gap && st.doc) {
        if (I.get("d:" + st.doc) && I.get("v:" + st.gap)) S.push({ id: `${st.gap}<${st.doc.slice(0, 8)}`, a: "d:" + st.doc, b: "v:" + st.gap, tension: "void", gap: I.get("v:" + st.gap).gap });
      }
    }
    // a work order hung on a subclaim that also has a proving string still needs its own void string
    for (const v of I.values()) if (v.type === "void" && v.gap && v.gap.claim && !S.some((s) => s.b === v.id)) {
      const sub = I.get("s:" + v.gap.claim); if (sub) S.push({ id: v.gap.claim + ">wo", a: sub.id, b: v.id, tension: "void", sub, gap: v.gap });
    }
    return { items: [...I.values()], strings: S };
  }

  // ── papers on the slate ──
  function itemHTML(it) {
    if (it.type === "folder") {
      const c = it.claim, short = (c.id.charAt(0).toUpperCase() + c.id.slice(1)).replace(/-/g, " ");
      return `<div class="folder" data-seed="board-${esc(c.id)}"><div class="face back"></div><div class="inside"><div class="leaf" style="--dx:2%;--dy:-8%;--dr:-1deg"></div><div class="leaf" style="--dx:-2%;--dy:-14%;--dr:1.4deg"></div></div><div class="face tabface"></div><span class="tab-label">${esc(short)}</span><div class="face front"></div><div class="holder"><span>${c.subclaims.length} parts</span></div><i class="sheen" aria-hidden="true"></i></div><p class="pin-cap">${esc(c.heard || c.text)}</p>`;
    }
    if (it.type === "slip") {
      const s = it.sub;
      return `<div class="sheet mini" data-seed="pin-${esc(s.id)}" data-burnt=".3" data-tilt="3"><i class="tone" aria-hidden="true"></i><span class="part typed">${esc(it.claim.id)} · part ${it.n}</span><p class="typed">${esc(s.text.length > 96 ? s.text.slice(0, 94) + "…" : s.text)}</p><b class="ink ${esc(it.label)}">${esc(STAMP[it.label])}</b></div>`;
    }
    if (it.type === "record") {
      const d = it.doc, page = d.pages && Object.keys(d.pages)[0], img = page && d.pages[page];
      const dates = (d.dates || []).length > 1 ? `${d.dates[0]} – ${d.dates[d.dates.length - 1]}` : (d.dates || [])[0] || (d.era ? d.era + "s" : "");
      return `<div class="sheet record" data-seed="rec-${esc(it.sha)}" data-burnt=".2" data-marks="tape" data-tilt="2.5"><i class="tone" aria-hidden="true"></i>${img ? `<img src="${img.startsWith("data:") ? img : "data/pages/" + esc(img)}" alt="" loading="lazy">` : ""}<p class="typed small">${esc(d.title || "Record")}</p><p class="typed small">${esc((d.custodians || [])[0] || "")}${dates ? " · " + esc(dates) : ""}</p><code>${esc(it.sha.slice(0, 12))}</code></div>`;
    }
    const g = it.gap, u = it.unsearched;
    return `<div class="void-tag plate"><b class="engraved">${g ? esc(g.kind.replace(/-/g, " ")) : "not searched yet"}</b><span>${esc(g ? (g.record.length > 80 ? g.record.slice(0, 78) + "…" : g.record) : u.text)}</span></div>`;
  }
  function label(it) {
    if (it.type === "folder") return `Folder: ${it.claim.heard || it.claim.text}`;
    if (it.type === "slip") return `${it.claim.id}, part ${it.n}: ${it.sub.text}. ${STAMP[it.label]}`;
    if (it.type === "record") return `Record: ${it.doc.title || ""} held by ${(it.doc.custodians || [])[0] || "unknown"}`;
    return `Gap: ${it.gap ? it.gap.record : it.unsearched.text}`;
  }

  function render() {
    pins.innerHTML = items.map((it) => `<button class="pin ${it.type}" data-id="${esc(it.id)}" aria-label="${esc(label(it))}" aria-pressed="false">${itemHTML(it)}</button>`).join("");
    for (const it of items) { it.el = $(`.pin[data-id="${CSS.escape(it.id)}"]`, pins); it.w = it.el.offsetWidth; it.h = it.el.offsetHeight; it.r = ((hash(it.id) % 100) / 100 - 0.5) * 3.2; }
    if (window.LacunaPaper) window.LacunaPaper.dressAll(pins);
    svg.innerHTML = `<defs><radialGradient id="pit"><stop offset="0" stop-color="#000"/><stop offset=".62" stop-color="#030303"/><stop offset=".86" stop-color="#151414"/><stop offset="1" stop-color="#2a2826" stop-opacity="0"/></radialGradient></defs>`;
    for (const s of strings) {
      const g = document.createElementNS(NS, "g"); g.setAttribute("class", "string " + s.tension); g.setAttribute("tabindex", "0"); g.setAttribute("role", "button");
      g.setAttribute("aria-label", s.tension === "void" ? `String into a gap: ${s.gap ? s.gap.record : s.sub.sub.text}` : `${STAMP[s.sub.label]} string: ${s.sub.claim.id} part ${s.sub.n} to the record, page ${s.sub.sub.evidence[s.k].page}`);
      g.dataset.id = s.id;
      g.innerHTML = `<path class="hit"/><path class="shadow"/><path class="cord"/><path class="twist"/>${s.tension === "frayed" ? `<path class="cord strand2"/><path class="fibres"/>` : ""}<g class="tag"><rect rx="1.5" width="78" height="15"/><text x="39" y="11" text-anchor="middle">${esc(s.tension === "void" ? "GAP" : STAMP[s.sub.label].toUpperCase())}</text></g>`;
      svg.appendChild(g); s.g = g;
    }
    for (const it of items) if (it.type === "void") { const c = document.createElementNS(NS, "circle"); c.setAttribute("class", "pit"); c.setAttribute("r", "17"); c.setAttribute("fill", "url(#pit)"); svg.appendChild(c); it.pit = c; }
  }
  const hash = (s) => { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

  // ── where everything goes, per lever position ──
  function groupsFor(kind) {
    if (kind === "category") return { dir: "col", groups: SECTORS.map(([k, n, t]) => ({ key: k, title: `${n} · ${t}` })), of: (it) => it.cat };
    if (kind === "label") return { dir: "col", groups: [{ key: "claims", title: "The claims" }, ...["documented", "proposed", "disputed", "none", "gap"].map((k) => ({ key: k, title: STAMP[k] }))], of: (it) => it.type === "folder" ? "claims" : it.label };
    if (kind === "agency") {
      const count = {}; items.forEach((it) => { if (it.agency) count[it.agency] = (count[it.agency] || 0) + 1; });
      const ag = Object.keys(count).sort((a, b) => count[b] - count[a]).slice(0, 4);
      return { dir: "col", groups: [...ag.map((a) => ({ key: a, title: a })), { key: "_none", title: "No agency on the paper" }], of: (it) => ag.includes(it.agency) ? it.agency : "_none" };
    }
    const eras = [...new Set(items.map((it) => it.era).filter((e) => typeof e === "number"))].sort((a, b) => b - a);
    return { dir: "row", groups: [{ key: "today", title: "Heard today" }, ...eras.map((e) => ({ key: e, title: `The ${e}s` })), { key: "_none", title: "Date not on the paper" }], of: (it) => it.era === "today" ? "today" : typeof it.era === "number" ? it.era : "_none" };
  }

  function layout(kind) {
    const W = wrap.clientWidth < 700 ? wrap.clientWidth : Math.max(wrap.clientWidth, 960), pad = 26, head = 64, gap = 22, spec = groupsFor(kind), pos = new Map(), heads = [];
    const ord = (a, b) => (a.group > b.group ? 1 : a.group < b.group ? -1 : 0) || ({ folder: 0, slip: 1, record: 2, void: 3 }[a.type] - { folder: 0, slip: 1, record: 2, void: 3 }[b.type]) || (a.n || 0) - (b.n || 0);
    let H = 0;
    if (spec.dir === "col") {
      // regions weighted by what they hold (an empty sector keeps a narrow plate); inside, each claim is a cluster:
      // folder and slips across the top, the records under them, the voids along the bottom edge.
      // On a phone the regions stack as full-width bands, so nothing runs off the right edge.
      const members = spec.groups.map((g) => items.filter((it) => spec.of(it) === g.key));
      const narrow = W < 700;
      const minW = 230, raw = members.map((m) => (m.length ? Math.max(1, Math.pow(m.length, 0.6)) : 0)), rt = raw.reduce((a, b) => a + b, 0) || 1;
      const empties = raw.filter((v) => !v).length, room = (W - pad * 2) - empties * minW;
      const wts = raw.map((v) => (v ? Math.max(minW, room * v / rt) : minW)), tw = wts.reduce((a, b) => a + b, 0);
      let x0 = pad, yBand = 16;
      spec.groups.forEach((g, i) => {
        const cw = narrow ? W - pad * 2 : (W - pad * 2) * wts[i] / tw, top = narrow ? yBand : 16;
        heads.push({ x: (narrow ? pad : x0) + 6, y: top, w: cw - 12, title: g.title, empty: !members[i].length });
        let y = top + head - 2;
        const clusters = [...new Set(members[i].map((it) => it.group))];
        for (const cl of clusters) {
          const mine = members[i].filter((it) => it.group === cl).sort(ord);
          const bands = [mine.filter((it) => it.type === "folder" || it.type === "slip"), mine.filter((it) => it.type === "record"), mine.filter((it) => it.type === "void")];
          bands.forEach((band, bi) => {
            if (!band.length) return;
            const rows = []; let row = [], rw = 0;
            for (const it of band) { const w = Math.min(it.w, cw - 16); if (row.length && rw + w + gap > cw - 16) { rows.push(row); row = []; rw = 0; } row.push(it); rw += w + gap; }
            if (row.length) rows.push(row);
            for (const r of rows) {
              const total = r.reduce((a, it) => a + Math.min(it.w, cw - 16) + gap, -gap);
              let x = (narrow ? pad : x0) + 8 + (bi === 1 ? Math.max(0, (cw - 16 - total) / 2) : bi === 2 ? Math.max(0, cw - 16 - total) : 0), rh = 0;
              for (const it of r) { const s = Math.min(1, (cw - 16) / it.w); pos.set(it.id, { x: x + (narrow ? 0 : ((hash(it.id + kind) % 13) - 6)), y: y + ((hash(it.id) % 15) - 7), s }); x += it.w * s + gap; rh = Math.max(rh, it.h * s); }
              y += rh + gap + (bi === 0 ? 34 : 18);
            }
            y += bi === 0 ? 40 : 10;
          });
          y += 30;
        }
        if (!members[i].length) y = top + 70;
        H = Math.max(H, y); x0 += cw; yBand = y + 10;
      });
      if (kind === "category") heads.push({ x: pad, y: H + 4, w: W - pad * 2, title: LATER, empty: true, later: true }), H += 64;
    } else {
      let y = 14; const lw = 130;
      for (const g of spec.groups) {
        const row = items.filter((it) => spec.of(it) === g.key).sort(ord);
        heads.push({ x: pad, y: y + 6, w: lw - 10, title: g.title, empty: !row.length, side: true });
        let x = pad + lw, rowH = 90, ry = y;
        for (const it of row) {
          if (x + it.w > W - pad) { x = pad + lw; ry += rowH + gap; rowH = 90; }
          pos.set(it.id, { x, y: ry + ((hash(it.id) % 11) - 5), s: 1 }); x += it.w + gap + 6; rowH = Math.max(rowH, it.h);
        }
        y = ry + rowH + gap + 18;
      }
      H = y;
    }
    return { W, H: H + pad, pos, heads };
  }

  function drawPlates(L) {
    plates.innerHTML = L.heads.map((h) => `<div class="sector plate${h.empty ? " empty" : ""}${h.later ? " later" : ""}${h.side ? " side" : ""}" style="left:${h.x}px;top:${h.y}px;width:${h.w}px"><i class="rivet" style="left:6px;top:50%;margin-top:-3.5px"></i><i class="rivet" style="right:6px;top:50%;margin-top:-3.5px"></i><b class="engraved">${esc(h.title)}</b>${h.empty && !h.later ? `<small>nothing pinned yet</small>` : ""}</div>`).join("");
  }

  function slateTexture(W, H) {
    const c = $(".slate-tex", board), k = Math.min(devicePixelRatio || 1, 1.5); c.width = Math.round(W * k); c.height = Math.round(H * k);
    const x = c.getContext("2d"); x.fillStyle = "#17191a"; x.fillRect(0, 0, c.width, c.height);
    const id = x.getImageData(0, 0, c.width, c.height), d = id.data; let s = 1234567;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n + 1; }
    x.putImageData(id, 0, 0);
    for (let i = 0; i < 26; i++) { const gx = r() * c.width, gy = r() * c.height, rad = (60 + r() * 220) * k; const g = x.createRadialGradient(gx, gy, 0, gx, gy, rad); g.addColorStop(0, `rgba(205,210,214,${0.018 + r() * 0.03})`); g.addColorStop(1, "rgba(205,210,214,0)"); x.fillStyle = g; x.fillRect(gx - rad, gy - rad, rad * 2, rad * 2); }
    x.strokeStyle = "rgba(220,224,228,.05)"; x.lineWidth = k;
    for (let i = 0; i < 70; i++) { const ax = r() * c.width, ay = r() * c.height, l = (10 + r() * 60) * k, a = r() * Math.PI; x.beginPath(); x.moveTo(ax, ay); x.lineTo(ax + Math.cos(a) * l, ay + Math.sin(a) * l); x.stroke(); }
  }

  // ── strings: drawn from where their papers are right now ──
  function anchor(it, toward) {
    // a string leaves from the edge that faces where it is going, never across the paper's own face
    const c = it.cur || { x: -9999, y: -9999, s: 1 }, h = it.h * c.s;
    if (it.type === "void") return { x: c.x + 10 * c.s, y: c.y + h / 2 };
    const below = toward && toward.y > c.y + h * 0.6;
    return { x: c.x + (it.w * c.s) / 2, y: below ? c.y + h - 6 : c.y + Math.min(14, h * 0.08) };
  }
  const centre = (it) => { const c = it.cur || { x: 0, y: 0, s: 1 }; return { x: c.x + it.w * c.s / 2, y: c.y + it.h * c.s / 2 }; };
  function drawStrings() {
    const byId = new Map(items.map((it) => [it.id, it]));
    for (const it of items) if (it.pit) { const p = anchor(it); it.pit.setAttribute("cx", p.x); it.pit.setAttribute("cy", p.y); it.ap = p; }
    for (const s of strings) {
      const ia = byId.get(s.a), ib = byId.get(s.b);
      const A = anchor(ia, centre(ib)), B = ib.ap || anchor(ib, centre(ia));
      const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1;
      const sag = s.tension === "sagging" ? Math.max(34, L * 0.24) : s.tension === "taut" ? L * 0.012 : s.tension === "frayed" ? L * 0.03 : L * 0.08;
      const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2 + sag;
      const d = `M${A.x.toFixed(1)},${A.y.toFixed(1)} Q${mx.toFixed(1)},${(my + sag * 0.9).toFixed(1)} ${B.x.toFixed(1)},${B.y.toFixed(1)}`;
      for (const p of s.g.querySelectorAll(".shadow, .cord:not(.strand2), .twist")) p.setAttribute("d", d);
      // the tap area is the string's middle only (15%-85% along it), so the papers at either end stay tappable
      const cx = mx, cy = my + sag * 0.9, Q = (t) => [(1 - t) * (1 - t) * A.x + 2 * (1 - t) * t * cx + t * t * B.x, (1 - t) * (1 - t) * A.y + 2 * (1 - t) * t * cy + t * t * B.y];
      const [h0x, h0y] = Q(0.15), [h1x, h1y] = Q(0.85), [hcx, hcy] = [(1 - 0.15) * ((1 - 0.85) * A.x + 0.85 * cx) + 0.15 * ((1 - 0.85) * cx + 0.85 * B.x), (1 - 0.15) * ((1 - 0.85) * A.y + 0.85 * cy) + 0.15 * ((1 - 0.85) * cy + 0.85 * B.y)];
      s.g.querySelector(".hit").setAttribute("d", `M${h0x.toFixed(1)},${h0y.toFixed(1)} Q${hcx.toFixed(1)},${hcy.toFixed(1)} ${h1x.toFixed(1)},${h1y.toFixed(1)}`);
      if (s.tension === "frayed") {
        const nx = -dy / L, ny = dx / L, a1 = 0.38, a2 = 0.62, P = (t, o) => [A.x + dx * t + nx * o, A.y + dy * t + ny * o + Math.sin(Math.PI * t) * sag * 1.8];
        const [x1, y1] = P(a1, 0), [x2, y2] = P(a2, 0), [c1x, c1y] = P(0.5, 7), [c2x, c2y] = P(0.5, -7);
        s.g.querySelector(".cord:not(.strand2)").setAttribute("d", `M${A.x},${A.y} L${x1},${y1} Q${c1x},${c1y} ${x2},${y2} L${B.x},${B.y}`);
        s.g.querySelector(".strand2").setAttribute("d", `M${x1},${y1} Q${c2x},${c2y} ${x2},${y2}`);
        const [fx, fy] = P(0.5, 0); s.g.querySelector(".fibres").setAttribute("d", `M${fx},${fy} l6,9 M${fx - 3},${fy + 1} l-5,10 M${fx + 2},${fy - 1} l9,4 M${fx - 1},${fy} l-8,-3`);
      }
      const tx = A.x * 0.25 + mx * 0.5 + B.x * 0.25, ty = A.y * 0.25 + (my + sag * 0.9) * 0.5 + B.y * 0.25;
      s.g.querySelector(".tag").setAttribute("transform", `translate(${(tx - 39).toFixed(1)},${(ty - 7).toFixed(1)})`);
    }
  }

  // ── re-pin: papers lift, travel with mass, settle; strings follow every frame; interruptible ──
  const tf = (it, c, lift) => `translate(${c.x.toFixed(1)}px, ${(c.y - lift).toFixed(1)}px) rotate(${it.r.toFixed(2)}deg) scale(${(c.s * (1 + lift / 400)).toFixed(3)})`;
  function apply(L, animate) {
    slate.style.width = L.W + "px"; slate.style.height = L.H + "px"; svg.setAttribute("width", L.W); svg.setAttribute("height", L.H); svg.setAttribute("viewBox", `0 0 ${L.W} ${L.H}`);
    drawPlates(L); cancelAnimationFrame(loop);
    const to = (it) => L.pos.get(it.id) || { x: -9999, y: -9999, s: 1 };
    if (!animate || reduce || !items.some((it) => it.cur)) {
      for (const it of items) { it.cur = { ...to(it) }; it.el.style.transform = tf(it, it.cur, 0); it.el.classList.remove("lifting"); }
      drawStrings(); return Promise.resolve();
    }
    // papers lift, travel with mass and settle; the strings are drawn from the same numbers each frame (no layout reads)
    const T = 760, t0 = performance.now(); window.__boardFrames = []; window.__boardScript = [];
    const plan = items.map((it, i) => ({ it, from: { ...it.cur }, to: to(it), delay: (i % 7) * 18 }));
    plan.forEach((pl) => pl.it.el.classList.add("lifting")); slate.classList.add("moving");
    return new Promise((done) => {
      const tick = (now) => {
        const s0 = performance.now(); let live = false;
        for (const pl of plan) {
          const k = Math.max(0, Math.min(1, (now - t0 - pl.delay) / T)); if (k < 1) live = true;
          const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2, lift = Math.sin(Math.PI * Math.min(1, k * 1.15)) * 14;
          pl.it.cur = { x: pl.from.x + (pl.to.x - pl.from.x) * e, y: pl.from.y + (pl.to.y - pl.from.y) * e, s: pl.from.s + (pl.to.s - pl.from.s) * e };
          pl.it.el.style.transform = tf(pl.it, pl.it.cur, lift);
        }
        drawStrings(); window.__boardFrames.push(now); window.__boardScript.push(performance.now() - s0);
        if (live) loop = requestAnimationFrame(tick);
        else { plan.forEach((pl) => pl.it.el.classList.remove("lifting")); slate.classList.remove("moving"); readout(); done(); }
      };
      loop = requestAnimationFrame(tick);
    });
  }

  // ?frames on the address shows the last re-pin's frame timings on an engraved plate: the real-device check
  const showFrames = /[?&]frames\b/.test(location.search);
  function readout() {
    if (!showFrames) return;
    const f = window.__boardFrames || [], d = f.slice(1).map((t, i) => t - f[i]).sort((a, b) => a - b); if (!d.length) return;
    const q = (x) => d[Math.min(d.length - 1, Math.floor(d.length * x))].toFixed(1);
    let el = $(".frames", board); if (!el) { el = document.createElement("p"); el.className = "frames plate"; board.querySelector(".board-head").appendChild(el); }
    el.textContent = `Last re-pin: ${d.length} frames · p50 ${q(0.5)} ms · p95 ${q(0.95)} ms · worst ${d[d.length - 1].toFixed(1)} ms · ${innerWidth}×${innerHeight} @${devicePixelRatio}x${window.__lacunaBake != null ? ` · stone bake ${window.__lacunaBake} ms` : ""}`;
  }

  function setSort(kind, animate = true) {
    if (animate && kind !== sort && window.LacunaSound) window.LacunaSound.play("detent");
    sort = kind; closeProof();
    $$(".detent", board).forEach((b, i) => { const on = b.dataset.sort === kind; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; if (on) $(".sel-slot", board).style.setProperty("--at", i); });
    $(".board-q", board).textContent = QUESTION[kind];
    const L = layout(kind); slateTexture(L.W, L.H); return apply(L, animate);
  }

  // ── the lever: drag it between detents, click an engraving, or use the arrow keys ──
  const slot = $(".sel-slot", board), dets = () => $$(".detent", board);
  dets().forEach((b) => b.addEventListener("click", () => setSort(b.dataset.sort)));
  slot.addEventListener("keydown", (e) => {
    const i = dets().findIndex((b) => b.dataset.sort === sort), n = dets().length;
    const j = e.key === "ArrowRight" || e.key === "ArrowDown" ? Math.min(n - 1, i + 1) : e.key === "ArrowLeft" || e.key === "ArrowUp" ? Math.max(0, i - 1) : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (j < 0 || j === i) return; e.preventDefault(); setSort(dets()[j].dataset.sort); dets()[j].focus();
  });
  (() => {
    const handle = $(".handle", board); let drag = null;
    handle.addEventListener("pointerdown", (e) => { drag = { x0: e.clientX, at: +getComputedStyle(slot).getPropertyValue("--at") || 0, w: dets()[0].getBoundingClientRect().width }; handle.setPointerCapture(e.pointerId); slot.classList.add("dragging"); });
    handle.addEventListener("pointermove", (e) => { if (!drag) return; const f = Math.max(0, Math.min(dets().length - 1, drag.at + (e.clientX - drag.x0) / drag.w)); slot.style.setProperty("--drag", f); });
    const end = (e) => { if (!drag) return; slot.classList.remove("dragging"); const f = parseFloat(slot.style.getPropertyValue("--drag")); slot.style.removeProperty("--drag"); drag = null; if (!isNaN(f)) setSort(dets()[Math.round(f)].dataset.sort); };
    handle.addEventListener("pointerup", end); handle.addEventListener("pointercancel", end);
  })();

  // ── tap a paper: its strings light; tap a string: the proof opens on it ──
  pins.addEventListener("click", (e) => {
    const b = e.target.closest(".pin"); if (!b) return;
    const id = b.dataset.id, on = b.getAttribute("aria-pressed") !== "true";
    $$(".pin", pins).forEach((p) => p.setAttribute("aria-pressed", "false")); b.setAttribute("aria-pressed", String(on));
    svg.classList.toggle("focus", on);
    strings.forEach((s) => s.g.classList.toggle("lit", on && (s.a === id || s.b === id)));
    if (on && window.LacunaVault) window.LacunaVault.guideTo(b, 1200);
  });
  svg.addEventListener("click", (e) => { const g = e.target.closest(".string"); if (g) openProof(strings.find((s) => s.id === g.dataset.id), e); });
  svg.addEventListener("keydown", (e) => { if (e.key !== "Enter" && e.key !== " ") return; const g = e.target.closest(".string"); if (!g) return; e.preventDefault(); openProof(strings.find((s) => s.id === g.dataset.id), null); });

  function crop(e, doc) {
    // a window onto the page image, framed on the highlighted passage (page aspect from US letter scans unless known)
    const file = doc && doc.pages && doc.pages[String(e.page)], h = e.highlight || [];
    if (!file || !h.length) return "";
    const A = doc.aspect || 1.288, x = Math.max(0, Math.min(...h.map((r) => r[0])) - 0.02), y = Math.max(0, Math.min(...h.map((r) => r[1])) - 0.012);
    const x2 = Math.min(1, Math.max(...h.map((r) => r[0] + r[2])) + 0.02), y2 = Math.min(1, Math.max(...h.map((r) => r[1] + r[3])) + 0.012);
    const z = 1 / (x2 - x), hh = y2 - y;
    return `<div class="crop" style="padding-top:${(hh * z * A * 100).toFixed(2)}%" role="img" aria-label="The passage on page ${e.page}"><img src="${file.startsWith("data:") ? file : "data/pages/" + esc(file)}" alt="" style="width:${(z * 100).toFixed(2)}%;left:${(-x * z * 100).toFixed(2)}%;top:${(-y / hh * 100).toFixed(2)}%"></div>`;
  }
  function openProof(s, ev) {
    if (!s) return;
    const sr = slate.getBoundingClientRect(); let x, y;
    if (ev) { x = ev.clientX - sr.left; y = ev.clientY - sr.top; } else { const bb = s.g.querySelector(".tag").getBoundingClientRect(); x = bb.left - sr.left + 39; y = bb.top - sr.top + 7; }
    let html;
    if (s.tension === "void") {
      const g = s.gap || (items.find((it) => it.id === s.b) || {}).gap, u = s.sub && s.sub.sub;
      html = g ? `<b class="pf-kind">Gap · ${esc(g.kind.replace(/-/g, " "))}</b><p>${esc(g.record)}</p><dl>${g.custodian ? `<dt>Likely held by</dt><dd>${esc(g.custodian)}</dd>` : ""}<dt>Where searched</dt><dd>${esc(typeof g.where_searched === "string" ? g.where_searched : (g.where_searched || []).map((l) => `${l.source} (${l.layer})`).join("; "))}</dd>${g.would_close ? `<dt>Would settle it</dt><dd>${esc(g.would_close)}</dd>` : ""}</dl>`
        : `<b class="pf-kind">Gap · not searched yet</b><p>${esc(u.text)}</p><p class="small">${esc(u.why)}</p>`;
      html += s.sub ? `<div class="pf-ctl"><button data-act="folder" data-claim="${esc(s.sub.claim.id)}">Open the folder</button></div>` : "";
    } else {
      const e = s.sub.sub.evidence[s.k], doc = data.documents[e.sha256] || {};
      html = `<b class="pf-kind ink ${esc(s.sub.label)}">${esc(STAMP[s.sub.label])}</b><p class="pf-sub">${esc(s.sub.sub.text)}</p>${crop(e, doc)}<blockquote>${esc(e.quote)}</blockquote>
        <dl><dt>Source</dt><dd>${esc(e.custodians[0])}, page ${e.page}</dd><dt>Dates on the paper</dt><dd>${esc((doc.dates || []).length > 1 ? `${doc.dates[0]} – ${doc.dates[doc.dates.length - 1]}` : (doc.dates || [])[0] || (doc.era ? doc.era + "s" : "none read"))}</dd><dt>Proof status</dt><dd>${esc(s.sub.sub.why)}</dd></dl>
        <div class="pf-ctl"><button data-act="paper" data-claim="${esc(s.sub.claim.id)}" data-sub="${esc(s.sub.sub.id)}" data-k="${s.k}">Show me the paper</button><button data-act="folder" data-claim="${esc(s.sub.claim.id)}">Open the folder</button></div>`;
    }
    proof.innerHTML = `<button class="pf-close" aria-label="Close">×</button>${html}`;
    proof.hidden = false;
    const pw = Math.min(360, slate.clientWidth - 20); proof.style.width = pw + "px";
    proof.style.left = Math.max(10, Math.min(slate.clientWidth - pw - 10, x - pw / 2)) + "px"; proof.style.top = Math.max(10, y + 14) + "px";
    strings.forEach((t) => t.g.classList.toggle("lit", t === s)); svg.classList.add("focus");
    // on a phone the slate pans inside its frame: bring the proof to the eye before the light settles on it
    const sheet = getComputedStyle(proof).position === "fixed";  // phones: a sheet at the foot of the screen, the string still lit above it
    const pl = parseFloat(proof.style.left), visL = wrap.scrollLeft, visR = visL + wrap.clientWidth;
    if (!sheet) {
    if (pl < visL || pl + pw > visR) wrap.scrollLeft = Math.max(0, pl - Math.max(10, (wrap.clientWidth - pw) / 2));
    const pr = proof.getBoundingClientRect();
    if (pr.top < 70 || pr.bottom > innerHeight) scrollTo({ top: scrollY + pr.top - Math.max(70, (innerHeight - pr.height) / 2), behavior: "auto" });
    }
    proof.classList.remove("settled"); requestAnimationFrame(() => proof.classList.add("settled")); // the light settles; the text is readable at once
    if (window.LacunaVault) window.LacunaVault.guideTo(proof, 1500);
    if (window.LacunaSound) window.LacunaSound.play("rustle");
    $(".pf-close", proof).focus({ preventScroll: true });
  }
  function closeProof() { if (proof.hidden) return; proof.hidden = true; svg.classList.remove("focus"); strings.forEach((s) => s.g.classList.remove("lit")); }
  proof.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.classList.contains("pf-close")) return closeProof();
    if (b.dataset.act === "paper" && window.LacunaXray) window.LacunaXray.paper(b.dataset.claim, b.dataset.sub, +b.dataset.k);
    if (b.dataset.act === "folder" && window.LacunaXray) { closeProof(); window.LacunaXray.show(b.dataset.claim); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !proof.hidden && !$("#paper").open) closeProof(); });

  // ── the door ──
  async function open() {
    if (!built) {
      data = window.LacunaXray ? await window.LacunaXray.load() : await (await fetch("data/vault.json")).json();
      ({ items, strings } = model(data)); board.hidden = false; render(); built = true;
      await setSort(sort, false);
    } else board.hidden = false;
    door.setAttribute("aria-expanded", "true");
    board.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }
  door.addEventListener("click", open);
  let rt = 0; addEventListener("resize", () => { if (!built || board.hidden) return; clearTimeout(rt); rt = setTimeout(() => setSort(sort, false), 200); });
  window.LacunaBoard = { open, setSort, get sort() { return sort; }, strings: () => strings.map((s) => ({ id: s.id, tension: s.tension, a: s.a, b: s.b })), items: () => items.map((i) => ({ id: i.id, type: i.type })) };
})();
