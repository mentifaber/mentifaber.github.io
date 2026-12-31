// Lacuna's paper: every sheet, folder and plate in the vault is a real HTML element (its text readable, selectable and
// read aloud) dressed in CC0 scans (tex/), and lit by the same examination light as the stone. Each scan has two relief
// maps made from its own surface normals (light from +x, light from +y); a surface weighs them by the light's direction
// from its centre, inverting them for light from the other side, so creases and fibres rake the way the stone does.
// Burnt edges are drawn per sheet from a seed: an irregular burnt-away margin, a char band, a thin ember line in places,
// ash flakes and thin spots; nothing is a repeated image.
(() => {
  "use strict";
  const surfaces = new Set(); let L = { x: innerWidth * 0.5, y: innerHeight * 0.25, glow: 1 }, queued = false;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const vis = new IntersectionObserver((es) => es.forEach((e) => { e.target.__seen = e.isIntersecting; if (e.isIntersecting) lightOne(e.target); }), { rootMargin: "120px" });
  function lightOne(el) {
    const r = el.getBoundingClientRect(); if (!r.width) return;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, dx = L.x - cx, dy = L.y - cy, d = Math.hypot(dx, dy) || 1;
    // the light's height over the table: close papers take it steeply, far ones at a raking angle
    const z = 520, len = Math.hypot(d, z), lx = dx / len, ly = -dy / len, near = Math.max(0.18, Math.min(1, 1 / (1 + Math.pow(d / (0.75 * Math.max(innerWidth, innerHeight)), 2) * 3)));
    const s = el.style;
    s.setProperty("--lx", lx.toFixed(3)); s.setProperty("--ly", ly.toFixed(3));
    s.setProperty("--rx", Math.abs(lx).toFixed(3)); s.setProperty("--ry", Math.abs(ly).toFixed(3));
    s.setProperty("--ix", lx < 0 ? 1 : 0); s.setProperty("--iy", ly < 0 ? 1 : 0);
    s.setProperty("--lit", (near * L.glow).toFixed(3));
    // where on the sheet the light's hot spot falls, for the sheen
    s.setProperty("--hx", (((L.x - r.left) / r.width) * 100).toFixed(1) + "%"); s.setProperty("--hy", (((L.y - r.top) / r.height) * 100).toFixed(1) + "%");
  }
  function lightAll() { queued = false; for (const el of surfaces) if (el.__seen !== false) lightOne(el); }
  window.LacunaLight = { set(x, y, glow) { L = { x, y, glow }; if (!queued) { queued = true; requestAnimationFrame(lightAll); } }, get: () => L, refresh: () => lightAll() };
  addEventListener("scroll", () => window.LacunaLight.set(L.x, L.y, L.glow), { passive: true });
  addEventListener("resize", () => window.LacunaLight.set(L.x, L.y, L.glow));

  // seeded randomness, so a sheet looks the same every time it is drawn but no two sheets match
  const rng = (seed) => { let s = (Math.abs(Math.floor(seed * 2654435761)) % 2147483646) + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
  const hash = (str) => { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };

  // ── the burnt edge: a mask (what of the sheet is left) and a char overlay, drawn at the sheet's own size ──
  function burn(el, seed, amount) {
    const r = el.getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, 1.5), W = Math.max(40, Math.round(r.width * k)), H = Math.max(40, Math.round(r.height * k));
    const R = rng(seed), noise = valueNoise(R);
    const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d"); const id = x.createImageData(W, H), d = id.data; const keep = new Uint8ClampedArray(W * H);
    const reach = amount * Math.min(W, H) * 0.16, sc = 1 / (38 * k);
    // which edges burned: always some, never all evenly
    const side = [R() * 1.2, R() * 1.2, R() * 1.2, R() * 1.2].map((v, i) => (i === Math.floor(R() * 4) ? 1.2 : v));
    for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
      const dl = xx / reach / Math.max(0.05, side[0]), dr = (W - 1 - xx) / reach / Math.max(0.05, side[1]), dt = y / reach / Math.max(0.05, side[2]), db = (H - 1 - y) / reach / Math.max(0.05, side[3]);
      const e = Math.min(dl, dr, dt, db); // 0 at the edge, 1 a burn's depth in
      const n = noise(xx * sc * 0.45, y * sc * 0.45) * 0.45 + noise(xx * sc, y * sc) * 0.35 + noise(xx * sc * 4.1, y * sc * 4.1) * 0.20;
      const v = e + (n - 0.5) * 1.6; // the burn line wanders, and bites deep in places
      const i = (y * W + xx) * 4;
      keep[y * W + xx] = Math.round(255 * Math.min(1, Math.max(0, (v - 0.095) / 0.03))); // feathered, not stepped
      if (v < 0.12) { d[i] = 10; d[i + 1] = 6; d[i + 2] = 3; d[i + 3] = keep[y * W + xx]; continue; } // the very lip, going to nothing
      // a black singed lip at the line, then scorch: dark umber to golden brown fading into the sheet
      const t = Math.min(1, (v - 0.12) / 0.6);
      const lip = Math.max(0, 1 - (v - 0.12) / 0.05);
      const scorch = Math.pow(1 - t, 1.35);
      const ember = v < 0.15 && n > 0.6 ? Math.min(1, (0.15 - v) / 0.025) * (n - 0.6) / 0.4 : 0;
      const rr = 12 + 150 * (1 - scorch) * (0.6 + 0.4 * t), gg = 8 + 92 * (1 - scorch) * (0.55 + 0.45 * t), bb = 4 + 34 * (1 - scorch);
      d[i] = Math.min(255, rr * (1 - lip) + 230 * ember); d[i + 1] = Math.min(255, gg * (1 - lip) + 96 * ember); d[i + 2] = bb * (1 - lip) + 20 * ember;
      d[i + 3] = Math.round(255 * Math.min(1, Math.max(lip, scorch * 0.92, ember)));
    }
    x.putImageData(id, 0, 0);
    // ash flakes and thin spots, inside the char band
    for (let i = 0; i < 18 * amount; i++) { const a = R() * W, b = R() * H; const nearEdge = Math.min(a, W - a, b, H - b) < reach * 1.2; if (!nearEdge) continue;
      x.fillStyle = `rgba(${150 + R() * 60},${145 + R() * 55},${135 + R() * 50},${0.35 + R() * 0.4})`; x.beginPath(); x.ellipse(a, b, 0.6 + R() * 2.2 * k, 0.4 + R() * 1.2 * k, R() * 3, 0, 7); x.fill(); }
    const mask = document.createElement("canvas"); mask.width = W; mask.height = H; const m = mask.getContext("2d"); const md = m.createImageData(W, H);
    for (let i = 0; i < keep.length; i++) md.data[i * 4 + 3] = keep[i];
    m.putImageData(md, 0, 0);
    return { char: c, mask: mask.toDataURL("image/png") };
  }
  function valueNoise(R) {
    const P = new Float32Array(512); for (let i = 0; i < 512; i++) P[i] = R();
    const h = (i, j) => P[(i * 73 + j * 151) & 511];
    return (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
      return (h(i, j) * (1 - su) + h(i + 1, j) * su) * (1 - sv) + (h(i, j + 1) * (1 - su) + h(i + 1, j + 1) * su) * sv; };
  }

  // ── dress a sheet: offset its stock so no two show the same grain, then burn, pin, staple and tape it as asked ──
  function sheet(el) {
    if (el.__dressed) return; el.__dressed = true;
    const seed = hash(el.dataset.seed || el.textContent.slice(0, 60) || Math.random());
    const R = rng(seed + 0.17);
    el.style.setProperty("--gx", Math.round(R() * 900) + "px"); el.style.setProperty("--gy", Math.round(R() * 900) + "px");
    el.style.setProperty("--tilt", ((R() - 0.5) * (el.dataset.tilt ? +el.dataset.tilt : 1.6)).toFixed(2) + "deg");
    el.style.setProperty("--age", (0.2 + R() * 0.5).toFixed(2));
    const burnt = parseFloat(el.dataset.burnt || "0");
    if (burnt > 0) {
      const go = () => { const b = burn(el, seed, burnt); el.style.webkitMaskImage = el.style.maskImage = `url(${b.mask})`; el.style.webkitMaskSize = el.style.maskSize = "100% 100%";
        b.char.className = "char"; b.char.setAttribute("aria-hidden", "true"); el.appendChild(b.char); };
      requestAnimationFrame(go);
    }
    for (const kind of (el.dataset.marks || "").split(/\s+/).filter(Boolean)) {
      const m = document.createElement("i"); m.className = "mark " + kind; m.setAttribute("aria-hidden", "true");
      m.style.setProperty("--mx", (8 + R() * 70).toFixed(1) + "%"); m.style.setProperty("--mr", ((R() - 0.5) * 14).toFixed(1) + "deg"); el.appendChild(m);
    }
    surfaces.add(el); vis.observe(el); lightOne(el);
  }
  function surface(el) { if (el.__dressed) return; el.__dressed = true; surfaces.add(el); vis.observe(el); lightOne(el); }
  window.LacunaPaper = { sheet, surface, dressAll(root = document) {
    root.querySelectorAll(".sheet").forEach(sheet); root.querySelectorAll(".folder, .plate, .brass, .steel").forEach(surface); } };
  const ready = () => window.LacunaPaper.dressAll();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready); else ready();
  if (reduce) document.documentElement.classList.add("reduce");
})();
