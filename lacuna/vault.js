// Lacuna, Phase 1: the private visual vault (unlisted). The black page is charcoal rock drawn once per session from a
// seed, never a tile: a bake pass writes albedo + height for the whole viewport into a texture, and a light pass rakes
// one cold examination light across it every frame it moves. LACUNA is cut through the rock, and the record (aged
// paper with typed lines) shows in the cut, recessed, lit by the same light. Reduced motion: no sweep, a still light that
// follows keyboard focus. No WebGL: a plain charcoal page and the same words.
(() => {
  "use strict";
  const cv = document.getElementById("rock");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const gl = cv.getContext("webgl", { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: "high-performance" });
  if (!gl) { document.documentElement.classList.add("no-gl"); return; }
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  const SEED = Number(sessionStorageGet("lacuna-seed")) || (Math.random() * 1000 + 17);
  sessionStorageSet("lacuna-seed", String(SEED));
  function sessionStorageGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function sessionStorageSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }

  const VERT = "attribute vec2 p; varying vec2 uv; void main(){ uv = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }";
  // Bake: albedo in rgb, crack height in a. The stone is a photographed rock face (CC0 scan, Poly Haven "rock_face_03":
  // R = albedo, G/B = its surface normal), turned and mirrored per session and fitted to the viewport once, so it never
  // tiles; sparse procedural ash seams are laid over it so no two visits break the same way.
  const BAKE = `precision highp float; varying vec2 uv; uniform vec2 res; uniform float seed; uniform sampler2D photo; uniform mat2 R; uniform vec3 fit;
  float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)+seed*0.013); p += dot(p,p+45.32); return fract(p.x*p.y); }
  vec2 h22(vec2 p){ float n = h21(p); return vec2(n, h21(p+n+3.7)); }
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
    return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
  float fbm(vec2 p){ float s=0., a=.5; mat2 m = mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<5;i++){ s+=a*vn(p); p=m*p; a*=.5; } return s; }
  float edge(vec2 p){ vec2 i=floor(p), f=fract(p); float d1=8., d2=8.;
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 r=g+h22(i+g)-f; float d=dot(r,r); if(d<d1){ d2=d1; d1=d; } else if(d<d2) d2=d; }
    return sqrt(d2)-sqrt(d1); }
  void main(){
    vec2 px = uv*res; vec2 pu = R*((px - 0.5*res)/fit.z) + 0.5 + fit.xy;
    float a = texture2D(photo, pu).r;
    // charcoal: the scan's own light and dark, pressed down into near-black stone with a faint cold-grey cast
    vec3 col = mix(vec3(0.030,0.029,0.028), vec3(0.205,0.200,0.192), a);
    vec2 p = px/520.0 + seed; vec2 q = p + 1.3*(vec2(fbm(p*1.2+4.1), fbm(p*1.2-7.7))-0.5);
    float seam = (1.0 - smoothstep(0.0, 0.03 + 0.03*fbm(q*8.), edge(q*1.8))) * smoothstep(.55,.75, fbm(p*0.6+2.0));
    vec3 ash = vec3(0.33,0.32,0.30) * (0.45 + 0.55*fbm(q*16.));
    col = mix(col, ash*0.6, seam*0.6);
    gl_FragColor = vec4(col, 1.0 - seam*0.8); }`;
  // Light: normals from the baked height; one cold light that rakes; the title cut shows the paper underneath.
  const LIGHT = `precision highp float; varying vec2 uv; uniform sampler2D rock, paper, cut, photo; uniform vec2 res; uniform vec3 L; uniform float glow; uniform mat2 R; uniform vec3 fit; uniform float scrollY;
  void main(){
    vec2 t = 1.0/res; vec4 r = texture2D(rock, uv);
    float hx = texture2D(rock, uv+vec2(t.x,0.)).a - texture2D(rock, uv-vec2(t.x,0.)).a;
    float hy = texture2D(rock, uv+vec2(0.,t.y)).a - texture2D(rock, uv-vec2(0.,t.y)).a;
    vec2 pu = R*((uv*res - 0.5*res)/fit.z) + 0.5 + fit.xy;
    vec2 sn = texture2D(photo, pu).gb*2.0 - 1.0;        // the scan's normal, in its own frame
    sn = sn * R;                                         // back into the screen's frame (R is orthogonal: R^T = R^-1)
    vec3 n = normalize(vec3(sn*1.35 - vec2(hx, hy)*10.0, 1.0));
    vec2 px = uv*res; vec3 lp = vec3(L.xy, L.z); vec3 ld = lp - vec3(px, 0.0); float dist = length(ld.xy);
    vec3 l = normalize(ld);
    float fall = glow / (1.0 + pow(dist / (0.55*max(res.x,res.y)), 2.0) * 6.0);
    float diff = max(dot(n,l),0.0);
    float spec = pow(max(dot(reflect(-l,n), vec3(0,0,1)),0.0), 48.0) * smoothstep(0.10, 0.22, r.r) * 0.5;
    vec3 coldL = vec3(0.86,0.92,1.0);
    float rake = pow(diff, 1.6); vec3 col = r.rgb * (0.07 + 2.1*rake*fall*coldL) + spec*fall*0.35*coldL;
    // the cut: where LACUNA is, the rock is gone and the record shows, recessed; its walls shadow on the light's side
    // the cut belongs to the page, so it scrolls away with the title while the stone (the vault wall) stays put
    vec2 cuv = uv - vec2(0.0, scrollY / res.y);
    float m = cuv.y >= 0.0 ? texture2D(cut, cuv).r : 0.0;
    if (m > 0.0) {
      vec2 toL = normalize(lp.xy - px) * t * 7.0;
      float wall = texture2D(cut, cuv + toL).r; // inside, near the edge facing the light: the wall casts shade
      vec3 pap = texture2D(paper, cuv).rgb;
      float shade = 0.35 + 0.65*wall;
      vec3 p = pap * (0.18 + 1.25*fall*shade) * coldL;
      float rim = smoothstep(0.0,1.0,m) - smoothstep(0.0,1.0,texture2D(cut, cuv - toL*0.6).r);
      col = mix(col, p, m) + rim*0.10*fall;
    }
    // a little film of grain so dark areas never band
    float g = fract(sin(dot(px, vec2(12.9898,78.233)))*43758.5453);
    col += (g-0.5)/255.0*2.0;
    gl_FragColor = vec4(col, 1.0); }`;

  function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  function prog(fs) { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; }
  let bakeP, lightP;
  try { bakeP = prog(BAKE); lightP = prog(LIGHT); } catch (e) { console.warn("lacuna: shader", e); document.documentElement.classList.add("no-gl"); return; }
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  function quad(p) { const a = gl.getAttribLocation(p, "p"); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
  function tex(w, h, src) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return t; }

  let W = 0, H = 0, rockT = null, paperT = null, cutT = null, fb = null, photoT = null;
  // this session's turn of the stone: one of eight quarter-turns and mirrors, a slight zoom and offset
  let sr = SEED * 48271; const srnd = () => (sr = (sr * 16807) % 2147483647) / 2147483647;
  const turn = Math.floor(srnd() * 4) * Math.PI / 2, mirror = srnd() < 0.5 ? -1 : 1, zoom = 1.0 + srnd() * 0.12;
  const Rm = [Math.cos(turn) * mirror, Math.sin(turn), -Math.sin(turn) * mirror, Math.cos(turn)]; // column-major mat2
  const off = [(srnd() - 0.5) * 0.08, (srnd() - 0.5) * 0.08];
  function place(p) { gl.uniformMatrix2fv(gl.getUniformLocation(p, "R"), false, new Float32Array(Rm));
    gl.uniform3f(gl.getUniformLocation(p, "fit"), off[0], off[1], Math.max(W, H) * zoom);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, photoT); gl.uniform1i(gl.getUniformLocation(p, "photo"), 3); }
  function loadPhoto() {
    const big = Math.max(innerWidth, innerHeight) * DPR > 2200;
    return new Promise((ok, no) => { const im = new Image(); im.decoding = "async"; im.onload = () => ok(im); im.onerror = no; im.src = "tex/rock-" + (big ? "3k" : "2k") + ".webp"; }).then((im) => {
      photoT = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, photoT); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      const pot = (im.width & (im.width - 1)) === 0;
      if (pot) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, pot ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); });
  }
  const light = { x: 0, y: 0, z: 520, glow: 0, tx: 0, ty: 0, held: false };

  // the record behind the cut: aged paper with typed lines (drawn in 2D once per bake)
  function paperCanvas(w, h) {
    const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#d9c9a3"); g.addColorStop(1, "#bda97f"); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const id = x.getImageData(0, 0, w, h), d = id.data; let s = SEED * 9301;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * 22; d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.8; }
    x.putImageData(id, 0, 0);
    // fibres and stains
    for (let i = 0; i < w * h / 900; i++) { x.strokeStyle = `rgba(90,70,40,${0.05 + rnd() * 0.08})`; x.lineWidth = 0.6 * DPR; x.beginPath(); const a = rnd() * w, b = rnd() * h; x.moveTo(a, b); x.lineTo(a + (rnd() - 0.5) * 18 * DPR, b + (rnd() - 0.5) * 6 * DPR); x.stroke(); }
    for (let i = 0; i < 9; i++) { const r = (30 + rnd() * 120) * DPR, a = rnd() * w, b = rnd() * h; const sg = x.createRadialGradient(a, b, 0, a, b, r); sg.addColorStop(0, "rgba(110,80,40,0.18)"); sg.addColorStop(1, "rgba(110,80,40,0)"); x.fillStyle = sg; x.fillRect(a - r, b - r, r * 2, r * 2); }
    // typed record lines: typewriter glyphs set as random letters in word-length runs, so it reads as a typed page
    // without putting invented words into anyone's record
    const fs = 10.5 * DPR, lh = 15.5 * DPR, cw = fs * 0.6; x.font = `${fs}px "Courier New", Courier, monospace`; x.textBaseline = "alphabetic";
    const abc = "etaoinshrdlucmfwypvbgkqjxz";
    for (let y = 24 * DPR; y < h; y += lh) { let xx = 16 * DPR + rnd() * 8 * DPR; const end = w - (16 + rnd() * 160) * DPR; const lineInk = 0.6 + rnd() * 0.35;
      if (rnd() < 0.08) continue; // a blank line between paragraphs
      while (xx < end) { const word = 1 + Math.floor(rnd() * 9); for (let k = 0; k < word && xx < end; k++) {
          const ch = abc[Math.floor(Math.pow(rnd(), 1.8) * abc.length)]; x.globalAlpha = lineInk * (0.55 + rnd() * 0.45) * 0.17;   // a deliberate faint watermark of typing, never a muddy fragment (Idris, 31 Dec)
          x.fillStyle = "rgba(26,20,14,1)"; x.fillText(rnd() < 0.05 ? ch.toUpperCase() : ch, xx, y + (rnd() - 0.5) * 0.9 * DPR); xx += cw; }
        xx += cw * (rnd() < 0.1 ? 2 : 1); } }
    x.globalAlpha = 1; return c;
  }
  // the cut itself: LACUNA in a heavy serif, positioned where the page's title sits
  function cutCanvas(w, h) {
    const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
    const el = document.getElementById("title"); if (!el) return c; const r = el.getBoundingClientRect();
    const size = r.height * 0.92 * DPR; x.fillStyle = "#fff"; x.textBaseline = "alphabetic"; x.textAlign = "center";
    x.font = `700 ${size}px ${getComputedStyle(el).fontFamily}`;
    const cx = (r.left + r.width / 2) * DPR, base = (r.top + r.height * 0.84) * DPR;
    // letter-spacing by hand, to match the CSS
    const word = "LACUNA", sp = size * 0.12; const widths = [...word].map((ch) => x.measureText(ch).width); const total = widths.reduce((a, b) => a + b, 0) + sp * (word.length - 1);
    let xx = cx - total / 2; x.textAlign = "left";
    [...word].forEach((ch, i) => { x.fillText(ch, xx, base); xx += widths[i] + sp; });
    // chipped edges: the rock broke irregularly around the cut
    const id = x.getImageData(0, 0, w, h), d = id.data; let s = SEED * 77;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 0 && d[i] < 255) d[i] = d[i + 1] = d[i + 2] = d[i] * (0.6 + rnd() * 0.8);
    x.putImageData(id, 0, 0);
    return c;
  }

  function bake() {
    const t0 = performance.now();
    W = Math.round(innerWidth * DPR); H = Math.round(Math.max(innerHeight, document.documentElement.clientHeight) * DPR);
    cv.width = W; cv.height = H; gl.viewport(0, 0, W, H);
    [rockT, paperT, cutT].forEach((t) => t && gl.deleteTexture(t)); if (fb) gl.deleteFramebuffer(fb);
    rockT = tex(W, H); fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rockT, 0);
    gl.useProgram(bakeP); gl.uniform2f(gl.getUniformLocation(bakeP, "res"), W, H); gl.uniform1f(gl.getUniformLocation(bakeP, "seed"), SEED); place(bakeP); quad(bakeP);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    paperT = tex(W, H, paperCanvas(W, H)); cutT = tex(W, H, cutCanvas(W, H)); bakedScroll = scrollY;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    dirty = true;
    gl.finish(); window.__lacunaBake = Math.round(performance.now() - t0);   // the bake budget: under 400 ms phone, 200 ms PC
  }
  let dirty = true, bakedScroll = 0;
  function draw() {
    gl.useProgram(lightP);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, rockT); gl.uniform1i(gl.getUniformLocation(lightP, "rock"), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, paperT); gl.uniform1i(gl.getUniformLocation(lightP, "paper"), 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, cutT); gl.uniform1i(gl.getUniformLocation(lightP, "cut"), 2);
    gl.uniform2f(gl.getUniformLocation(lightP, "res"), W, H);
    gl.uniform3f(gl.getUniformLocation(lightP, "L"), light.x * DPR, H - light.y * DPR, light.z * DPR);
    gl.uniform1f(gl.getUniformLocation(lightP, "glow"), light.glow); place(lightP);
    gl.uniform1f(gl.getUniformLocation(lightP, "scrollY"), (scrollY - bakedScroll) * DPR);
    quad(lightP); dirty = false;
  }

  // ── the light: the machine sweeps once, then the person holds it; grabbing mid-sweep hands it over at once ──
  let sweep = null;
  function startSweep() {
    if (reduce) { light.x = innerWidth * 0.5; light.y = innerHeight * 0.28; light.glow = 1; dirty = true; return; }
    const t0 = performance.now(), dur = 2600;
    sweep = (now) => { const k = Math.min(1, (now - t0) / dur), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      light.x = innerWidth * (-0.1 + 1.0 * e) ; light.y = innerHeight * (0.12 + 0.18 * Math.sin(e * Math.PI));
      light.glow = Math.min(1, k * 2.2); light.tx = light.x; light.ty = light.y; dirty = true; if (k >= 1) sweep = null; };
  }
  let guideDone = null;
  function hold(x, y) { sweep = null; light.held = true; light.tx = x; light.ty = y; light.glow = 1; if (guideDone) { guideDone(); guideDone = null; } }
  // the machine carries the light to a paper (a new claim, a stamp, a pulled string); it settles, never snaps, and a
  // person's grab takes it back at once (the promise resolves either way, so nothing waits on the machine)
  function guide(x, y, dur) {
    if (guideDone) { guideDone(); guideDone = null; }
    if (reduce) { light.x = light.tx = x; light.y = light.ty = y; light.glow = 1; dirty = true; return Promise.resolve(); }
    const x0 = light.x, y0 = light.y, t0 = performance.now(), d = dur || 1100; light.held = false;
    return new Promise((res) => { guideDone = res;
      sweep = (now) => { const k = Math.min(1, (now - t0) / d), e = 1 - Math.pow(1 - k, 3);
        light.x = x0 + (x - x0) * e; light.y = y0 + (y - y0) * e; light.tx = light.x; light.ty = light.y; light.glow = 1; dirty = true;
        if (k >= 1) { sweep = null; light.held = true; if (guideDone) { guideDone(); guideDone = null; } } }; });
  }
  window.LacunaVault = { guide, guideTo(el, dur) { const r = el.getBoundingClientRect(); return guide(r.left + r.width / 2, r.top + Math.min(r.height / 2, 140) - 30, dur); } };
  addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" || e.buttons) hold(e.clientX, e.clientY); }, { passive: true });
  addEventListener("pointerdown", (e) => hold(e.clientX, e.clientY), { passive: true });
  document.addEventListener("focusin", (e) => { const r = e.target.getBoundingClientRect && e.target.getBoundingClientRect(); if (r && r.width) hold(r.left + r.width / 2, r.top + r.height / 2 - 40); });
  addEventListener("scroll", () => { dirty = true; }, { passive: true });

  let raf = 0, last = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (sweep) sweep(now);
    else if (light.held) { const k = reduce ? 1 : 1 - Math.pow(0.0012, Math.min(0.05, (now - last) / 1000)); const nx = light.x + (light.tx - light.x) * k, ny = light.y + (light.ty - light.y) * k;
      if (Math.abs(nx - light.x) + Math.abs(ny - light.y) > 0.2) { light.x = nx; light.y = ny; dirty = true; } }
    last = now; if (dirty) { draw(); if (window.LacunaLight) window.LacunaLight.set(light.x, light.y, light.glow); }
    if (window.__lacunaFrames) window.__lacunaFrames.push(now);
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) raf = requestAnimationFrame(frame); });
  let rt = 0; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { bake(); }, 180); });

  const go = () => { bake(); startSweep(); raf = requestAnimationFrame(frame); document.documentElement.classList.add("lit"); };
  Promise.all([document.fonts && document.fonts.ready ? document.fonts.ready : null, loadPhoto()]).then(go, (e) => { console.warn("lacuna: stone", e); document.documentElement.classList.add("no-gl"); });
})();
