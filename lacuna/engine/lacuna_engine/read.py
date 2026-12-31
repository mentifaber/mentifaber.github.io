"""Read (plane 3): every page, tiered by difficulty. Every reading is kept, with its engine, confidence and boxes.

Tier 0  native text   the file's own text layer, validated so a garbage layer is not trusted
Tier 1  clean scan    two cheap, independent readings: Tesseract and PP-OCR (RapidOCR, Apache-2.0). Kept if they agree
Tier 2  hard scan     a PaddleOCR-VL-class model on the GPU (local server); without one, both engines re-read a cleaned
                      image (greyscale, despeckle, contrast, threshold) and must agree
Tier 3  brutal        a second VLM reading, and the page is cropped for a person; disagreement is kept verbatim
A page is OCR-agreed when two independent readings agree (tier 0 counts as agreed). Only agreed pages can make a claim
Documented, and span by span the reason plane checks that names, dates and numbers read the same in both.
Hostile-document hygiene: parsing happens in subprocesses with timeouts; nothing in a file is ever executed.
Weaver keeps priority: GPU work yields while a YIELD_TO process runs or var/YIELD exists.
"""
import difflib, io, json, os, re, shutil, subprocess, sys, tempfile, time
from . import config, db, store, models

def _nice():
    try: os.nice(10)
    except (AttributeError, OSError): pass

def _running(names):
    names = [n.lower() for n in names]
    try:
        if sys.platform.startswith("win"):
            out = subprocess.run(["tasklist", "/fo", "csv", "/nh"], capture_output=True, encoding="utf-8", errors="replace", timeout=20).stdout.lower()
            return any(f'"{n}' in out for n in names)
        for pid in os.listdir("/proc"):
            if pid.isdigit():
                try:
                    if any(open(f"/proc/{pid}/comm").read().strip().lower().startswith(n) for n in names): return True
                except OSError: pass
    except Exception: return False
    return False

def yield_to_weaver(say=print, sleep=time.sleep):
    told = False
    while config.var("YIELD").exists() or _running(config.YIELD_TO):
        if not told: say("  read: Weaver has the GPU; waiting"); told = True
        sleep(30)

def have(tool): return shutil.which(tool) is not None

# ── readers ──
WORD = re.compile(r"[A-Za-z]{3,}")
def plausible(text):
    """A text layer worth trusting: enough real words, and mostly words rather than symbol soup."""
    w = WORD.findall(text); body = re.sub(r"\s", "", text)
    return len(w) >= 15 and sum(map(len, w)) >= 0.5 * max(1, len(body))

def tesseract(png):
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "p.png"); open(p, "wb").write(png)
        tsv = subprocess.run(["tesseract", p, "stdout", "--psm", "4", "tsv"], capture_output=True, encoding="utf-8", errors="replace", timeout=300).stdout
    lines, boxes, tot, wsum = {}, [], 0.0, 0
    for row in tsv.splitlines()[1:]:
        c = row.split("\t")
        if len(c) < 12 or not c[11].strip(): continue
        lines.setdefault((int(c[2]), int(c[3]), int(c[4])), []).append(c[11])
        conf = float(c[10]); boxes.append([int(c[6]), int(c[7]), int(c[8]), int(c[9]), c[11], round(conf, 1)])
        if conf >= 0: tot += conf * len(c[11]); wsum += len(c[11])
    return dict(engine="tesseract", family="tesseract", text="\n".join(" ".join(v) for _, v in sorted(lines.items())), conf=tot / wsum if wsum else 0.0, boxes=boxes)

_rapid = None
def ppocr(png):
    global _rapid
    try:
        from rapidocr_onnxruntime import RapidOCR
    except ImportError: return None
    if _rapid is None: _rapid = RapidOCR()
    res, _ = _rapid(png)
    if not res: return dict(engine="pp-ocr", family="paddle", text="", conf=0.0, boxes=[])
    res = sorted(res, key=lambda r: (round(r[0][0][1] / 18), r[0][0][0]))
    rows, cur, y = [], [], None
    for box, t, s in res:
        yy = round(box[0][1] / 18)
        if y is not None and yy != y: rows.append(" ".join(cur)); cur = []
        cur.append(t); y = yy
    if cur: rows.append(" ".join(cur))
    tot = sum(float(s) * len(t) for _, t, s in res); n = sum(len(t) for _, t, _ in res)
    return dict(engine="pp-ocr", family="paddle", text="\n".join(rows), conf=100 * tot / n if n else 0.0,
                boxes=[[int(b[0][0]), int(b[0][1]), int(b[2][0] - b[0][0]), int(b[2][1] - b[0][1]), t, round(100 * float(s), 1)] for b, t, s in res])

def vlm(m, png):
    t = models.chat(m, "Transcribe every word on this scanned page exactly as printed, line by line. Do not correct, "
                       "summarise or add anything. Write [illegible] where a word cannot be read.", image_png=png, max_tokens=4096)
    return dict(engine=m["name"], family=m["family"], text=t, conf=None, boxes=[])

def clean(png):
    try: from PIL import Image, ImageFilter, ImageOps
    except ImportError: return None
    im = Image.open(io.BytesIO(png)).convert("L").filter(ImageFilter.MedianFilter(3))
    im = ImageOps.autocontrast(im, cutoff=2).point(lambda v: 255 if v > 150 else 0)
    b = io.BytesIO(); im.save(b, "PNG"); return b.getvalue()

# ── agreement ──
def norm(t): return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", "", t.lower())).strip()

def cnorm(w):
    """A word under the standard OCR confusion classes (l/i/1/|/!, rn/m, vv/w, O/0 inside words). Digits-only tokens
    are left alone: numbers are load-bearing and must read exactly."""
    w = w.lower()
    if w.isdigit(): return w
    w = w.replace("rn", "m").replace("vv", "w")
    return w.translate(str.maketrans({"i": "l", "1": "l", "|": "l", "!": "l", "0": "o"}))

def wordlist(t): return [cnorm(x) for x in re.findall(r"[A-Za-z0-9|!]+", t) if len(x) > 1 or x.isdigit()]

def agreement(a, b):
    """Share of the shorter reading's words that the other reading has, in the same order (confusion classes allowed)."""
    wa, wb = wordlist(a or ""), wordlist(b or "")
    if not wa or not wb: return 0.0
    sm = difflib.SequenceMatcher(None, wa, wb, autojunk=False)
    return sum(m.size for m in sm.get_matching_blocks()) / min(len(wa), len(wb))

def variants(span, other):
    """Where another reading differs from this span, word for word: [[this, other], ...]. Disagreement kept verbatim."""
    raw = re.findall(r"[A-Za-z0-9'’-]+", span); wo_raw = re.findall(r"[A-Za-z0-9'’-]+", other or "")
    if not raw or not wo_raw: return []
    a = [cnorm(x) for x in raw]; b = [cnorm(x) for x in wo_raw]
    sm = difflib.SequenceMatcher(None, b, a, autojunk=False)
    best = max(sm.get_matching_blocks(), key=lambda m: m.size)
    lo = max(0, best.a - best.b - 3); hi = min(len(b), lo + len(a) + 6)
    sm2 = difflib.SequenceMatcher(None, a, b[lo:hi], autojunk=False); out = []
    for tag, i1, i2, j1, j2 in sm2.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                if raw[i1 + k].lower() != wo_raw[lo + j1 + k].lower(): out.append([raw[i1 + k], wo_raw[lo + j1 + k]])
        elif tag == "replace": out.append([" ".join(raw[i1:i2]), " ".join(wo_raw[lo + j1: lo + j2])])
        elif tag == "delete": out.append([" ".join(raw[i1:i2]), ""])
    return out[:12]

LOAD = re.compile(r"\b(\d[\d,./-]*\d|\d|(?:19|20)\d\d|not|no|never|none|nor|without|[A-Z]{2,}[-\s]?\d+[A-Z]?|[A-Z][A-Z]{3,})\b")
def load_bearing(text):
    """Names, dates, numbers, negations and program codes: the tokens a disagreement on may not pass."""
    return [m.group(0).lower() for m in LOAD.finditer(text)]

# ── one page ──
def read_page(png, say=print):
    """Returns (tier, agreed, readings, needs_eyes)."""
    t1 = tesseract(png) if have("tesseract") else None
    p1 = ppocr(png)
    got = [r for r in (t1, p1) if r]
    if len(got) == 2:
        a = agreement(t1["text"], p1["text"])
        if a >= config.TIER1_AGREE and min(t1["conf"], p1["conf"]) >= config.TIER1_MIN_CONF: return 1, True, got, False
        for r in got: r["agreement"] = round(a, 3)
    # tier 2: a VLM on the GPU if one is running, else both engines on a cleaned scan
    vl = []
    try: vl = models.running("vlm")
    except models.NotLocal as e: say(f"  read: {e}")
    if vl:
        yield_to_weaver(say); r2 = vlm(vl[0], png); got.append(r2)
        best_ocr = max((r for r in (t1, p1) if r), key=lambda r: r["conf"], default=None)
        if best_ocr and agreement(r2["text"], best_ocr["text"]) >= config.TIER1_AGREE: return 2, True, got, False
    else:
        c = clean(png)
        if c:
            t2 = tesseract(c) if have("tesseract") else None; p2 = ppocr(c)
            for r in (t2, p2):
                if r: r["engine"] += "+cleaned"; got.append(r)
            if t2 and p2 and agreement(t2["text"], p2["text"]) >= config.TIER1_AGREE and min(t2["conf"], p2["conf"]) >= config.TIER2_MIN_CONF:
                return 2, True, got, False
    # tier 3: second VLM if there is one; a person gets the crop either way
    if len(vl) > 1:
        yield_to_weaver(say); r3 = vlm(vl[1], png); got.append(r3)
        if agreement(r3["text"], got[-2]["text"]) >= config.TIER1_AGREE: return 3, True, got, True
    return 3, False, got, True

def _pdf_pages(data):
    with tempfile.TemporaryDirectory() as d:
        f = os.path.join(d, "doc.pdf"); open(f, "wb").write(data)
        info = subprocess.run(["pdfinfo", f], capture_output=True, encoding="utf-8", errors="replace", timeout=60).stdout
        n = int(re.search(r"Pages:\s+(\d+)", info).group(1)) if "Pages:" in info else 0
        for i in range(1, n + 1):
            native = subprocess.run(["pdftotext", "-enc", "UTF-8", "-layout", "-f", str(i), "-l", str(i), f, "-"], capture_output=True, encoding="utf-8", errors="replace", timeout=120).stdout
            subprocess.run(["pdftoppm", "-r", str(config.OCR_DPI), "-f", str(i), "-l", str(i), "-png", "-gray", f, os.path.join(d, "pg")], check=True, timeout=300)
            png_name = sorted(x for x in os.listdir(d) if x.startswith("pg"))[-1]
            png = open(os.path.join(d, png_name), "rb").read(); os.remove(os.path.join(d, png_name))
            yield i, native, png

class _HTMLText(__import__("html.parser").parser.HTMLParser):
    SKIP = ("script", "style", "noscript", "nav", "footer", "header", "form")
    def __init__(self): super().__init__(); self.out, self.skip, self.title, self._t = [], 0, "", False
    def handle_starttag(self, tag, a):
        if tag in self.SKIP: self.skip += 1
        if tag == "title": self._t = True
        if tag in ("p", "br", "div", "li", "h1", "h2", "h3", "tr", "section", "article"): self.out.append("\n")
    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip: self.skip -= 1
        if tag == "title": self._t = False
    def handle_data(self, d):
        if self._t: self.title += d
        elif not self.skip: self.out.append(d)

def _keep(sha, n, tier, agreed, readings, needs_eyes, png=None):
    ids = []
    for r in readings:
        cur = db.x("INSERT INTO readings(sha256, n, engine, family, tier, conf, text, boxes, at) VALUES(?,?,?,?,?,?,?,?,?)",
                   sha, n, r["engine"], r["family"], tier, r["conf"], r["text"], json.dumps(r.get("boxes", [])), store.now())
        ids.append(cur.lastrowid)
    best = ids[0]
    if readings and readings[0].get("conf") is not None:
        best = ids[max(range(len(readings)), key=lambda i: readings[i]["conf"] or 0)]
    db.x("INSERT OR REPLACE INTO pages(sha256, n, tier, agreed, best_reading, needs_eyes) VALUES(?,?,?,?,?,?)", sha, n, tier, int(agreed), best, int(needs_eyes))
    db.x("DELETE FROM page_text WHERE sha256=? AND n=?", sha, n)
    db.x("INSERT INTO page_text(sha256, n, text) VALUES(?,?,?)", sha, n, "\n".join(r["text"] for r in readings))
    if needs_eyes and png is not None:
        config.var("crops", sha[:12], f"p{n}.png").write_bytes(png)
        db.x("INSERT INTO adjudications(sha256, n, span, reason, readings, at) VALUES(?,?,?,?,?,?)", sha, n, None,
             "page unreadable by machine: human reading needed", json.dumps([r["text"][:4000] for r in readings]), store.now())

def read_doc(sha, say=print):
    doc = db.one("SELECT * FROM documents WHERE sha256=?", sha); data = store.get(sha); ct = doc["content_type"] or ""
    tiers = []
    if ct == "application/pdf" or data[:5] == b"%PDF-":
        if not have("pdftotext"): raise RuntimeError("poppler (pdftotext/pdftoppm) is not installed")
        for n, native, png in _pdf_pages(data):
            if plausible(native):
                _keep(sha, n, 0, True, [dict(engine="pdf-text", family="native", text=native, conf=100.0, boxes=[])], False); tiers.append(0); continue
            tier, agreed, readings, eyes = read_page(png, say)
            _keep(sha, n, tier, agreed, readings, eyes, png); tiers.append(tier)
    elif ct.startswith("text/html"):
        p = _HTMLText(); p.feed(data.decode("utf-8", "replace"))
        import html as h; t = h.unescape(p.title).strip()
        if t: db.x("UPDATE documents SET title=? WHERE sha256=?", t, sha)
        _keep(sha, 1, 0, True, [dict(engine="html-text", family="native", text=re.sub(r"\n\s*\n+", "\n\n", "".join(p.out)).strip(), conf=100.0)], False); tiers.append(0)
    elif ct.startswith("text/"):
        _keep(sha, 1, 0, True, [dict(engine="plain-text", family="native", text=data.decode("utf-8", "replace"), conf=100.0)], False); tiers.append(0)
    elif ct.startswith("image/"):
        tier, agreed, readings, eyes = read_page(data, say); _keep(sha, 1, tier, agreed, readings, eyes, data); tiers.append(tier)
    else:
        raise RuntimeError(f"can't read {ct}")
    store.log("read", sha256=sha, pages=len(tiers), tiers={str(t): tiers.count(t) for t in sorted(set(tiers))})
    return tiers

def run(say=print):
    _nice(); done = 0
    for r in db.q("SELECT sha256 FROM documents WHERE sha256 NOT IN (SELECT DISTINCT sha256 FROM pages)"):
        try:
            tiers = read_doc(r["sha256"], say); done += 1
            say(f"  read {r['sha256'][:12]}: {len(tiers)} page(s); tiers " + ", ".join(f"{t}×{tiers.count(t)}" for t in sorted(set(tiers))))
        except Exception as e:
            say(f"  read {r['sha256'][:12]}: {e}")
    say(f"read: {done} document(s)"); return done

def page(sha, n):
    """The page's readings, best first."""
    p = db.one("SELECT * FROM pages WHERE sha256=? AND n=?", sha, n)
    rs = db.q("SELECT * FROM readings WHERE sha256=? AND n=? ORDER BY id DESC", sha, n)
    latest = {}
    for r in rs: latest.setdefault(r["engine"], r)  # the newest reading per engine
    return p, sorted(latest.values(), key=lambda r: (r["id"] != (p["best_reading"] if p else None), -(r["conf"] or 0)))
