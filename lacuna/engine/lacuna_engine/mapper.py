"""Map (plane 5): the claim graph, the gap register, search, and the export the vault reads.

Graph nodes are claims, subclaims, documents, entities and gaps; edges are supports, contradicts, cites, funds,
employs, supersedes, redacts, and every edge carries its page. On the board a supporting edge is a string whose
tension is the label: documented = taut, proposed = sagging, disputed = frayed; a gap ends at a black void.

export() writes lacuna/data/vault.json, the only thing that leaves the engine. It refuses while the audit gate is
paused, carries only labels from the latest unquarantined run, quotes at most a short span per page, and holds only
public records (every document in it was fetched from a public address in sources.json).
"""
import io, json, re, subprocess, tempfile, os
from collections import Counter
from . import audit, config, db, read, store

TENSION = {"documented": "taut", "proposed": "sagging", "disputed": "frayed"}

def search(query, limit=20):
    """Full-text search over every reading of every page. A finding aid, never evidence."""
    rows = db.q("SELECT sha256, n, snippet(page_text, 2, '[', ']', '…', 14) s FROM page_text WHERE page_text MATCH ? LIMIT ?", query, limit)
    return [dict(sha256=r["sha256"], page=r["n"], snippet=r["s"]) for r in rows]

MONTHS = {m: i for i, m in enumerate("january february march april may june july august september october november december".split(), 1)}
def _date_key(v):
    """A date string as it appears on the paper ('13 March 1962', 'March 13, 1962') to a sortable (y, m, d)."""
    m = re.search(r"(\d{1,2})?\s*([A-Za-z]+)\s*(\d{1,2})?,?\s*(\d{4})", v)
    if not m: return (9999, 0, 0)
    return (int(m.group(4)), MONTHS.get(m.group(2).lower(), 0), int(m.group(1) or m.group(3) or 0))

def _years(text): return [int(y) for y in re.findall(r"\b(19[0-9]{2}|20[0-4][0-9])\b", text)]

def _page_image(sha, n, out_dir):
    """A small public image of an evidence page for 'Show me the paper'."""
    name = f"{sha[:16]}-p{n}.webp"; dst = out_dir / name
    if dst.exists(): return name
    data = store.get(sha); doc = db.one("SELECT content_type FROM documents WHERE sha256=?", sha)
    try:
        from PIL import Image
    except ImportError: return None
    if (doc["content_type"] or "").startswith("application/pdf") or data[:5] == b"%PDF-":
        with tempfile.TemporaryDirectory() as d:
            f = os.path.join(d, "d.pdf"); open(f, "wb").write(data)
            subprocess.run(["pdftoppm", "-r", "110", "-f", str(n), "-l", str(n), "-png", f, os.path.join(d, "p")], check=True, timeout=120)
            png = [x for x in os.listdir(d) if x.startswith("p") and x.endswith(".png")][0]
            im = Image.open(os.path.join(d, png)).convert("L")
    elif (doc["content_type"] or "").startswith("image/"):
        im = Image.open(io.BytesIO(data)).convert("L")
    else:
        return None
    im.thumbnail((1100, 1500)); out_dir.mkdir(parents=True, exist_ok=True); im.save(dst, "WEBP", quality=72)
    return name

def _highlight(sha, n, quote, family=None):
    """Where the quoted words sit on the page, as rectangles in fractions of the page (one per line), from the word
    boxes of the reading the quote came from. The highlight is the engine's own reading, not a guess."""
    import difflib
    rs = db.q("SELECT engine, family, boxes FROM readings WHERE sha256=? AND n=? AND engine NOT LIKE '%+cleaned' ORDER BY id DESC", sha, n)
    rs = sorted(rs, key=lambda r: r["engine"] != "tesseract")  # Tesseract gives word boxes; PP-OCR gives line boxes
    for r in rs:
        boxes = json.loads(r["boxes"] or "[]")
        if not boxes: continue
        W = max(b[0] + b[2] for b in boxes); H = max(b[1] + b[3] for b in boxes)
        page_w = config.OCR_DPI * 8.6; page_h = config.OCR_DPI * 11.08  # US letter scan (619 x 797 pt); refined below from the page itself
        info = _page_size(sha, n)
        if info: page_w, page_h = info
        bw = [read.cnorm(re.sub(r"[^\w]", "", b[4])) for b in boxes]
        qw = [read.cnorm(re.sub(r"[^\w]", "", w)) for w in quote.split()]
        sm = difflib.SequenceMatcher(None, bw, qw, autojunk=False)
        blocks = [m for m in sm.get_matching_blocks() if m.size]
        if not blocks or sum(m.size for m in blocks) < 0.6 * len(qw): continue
        i0 = blocks[0].a; i1 = blocks[-1].a + blocks[-1].size
        lines = []
        for b in sorted(boxes[i0:i1], key=lambda b: b[1]):
            cy = b[1] + b[3] / 2
            for l in lines:
                if l[1] <= cy <= l[3]:
                    l[0] = min(l[0], b[0]); l[2] = max(l[2], b[0] + b[2]); l[1] = min(l[1], b[1]); l[3] = max(l[3], b[1] + b[3]); break
            else:
                lines.append([b[0], b[1], b[0] + b[2], b[1] + b[3]])
        lines = [l for l in lines if l[3] - l[1] < 0.05 * page_h]  # drop stray tall boxes (stamps, margins)
        return [[round(l[0] / page_w, 4), round(l[1] / page_h, 4), round((l[2] - l[0]) / page_w, 4), round((l[3] - l[1]) / page_h, 4)] for l in sorted(lines, key=lambda v: v[1])]
    return []

def _page_size(sha, n):
    """The page's size in pixels at OCR_DPI, from the PDF itself."""
    data = store.get(sha)
    if data[:5] != b"%PDF-": return None
    with tempfile.TemporaryDirectory() as d:
        f = os.path.join(d, "d.pdf"); open(f, "wb").write(data)
        out = subprocess.run(["pdfinfo", "-f", str(n), "-l", str(n), f], capture_output=True, encoding="utf-8", errors="replace", timeout=60).stdout
    m = re.search(r"Page\s+%d size:\s+([\d.]+) x ([\d.]+)" % n, out) or re.search(r"Page size:\s+([\d.]+) x ([\d.]+)", out)
    return (float(m.group(1)) * config.OCR_DPI / 72, float(m.group(2)) * config.OCR_DPI / 72) if m else None

def build(include_images=True):
    labels, run = audit.latest_labels()
    out_dir = config.export_path().parent / "pages"
    claims, docs_used, gaps_used = {}, {}, []
    for c in __import__("lacuna_engine.reason", fromlist=["load_claims"]).load_claims():
        claims[c["id"]] = dict(id=c["id"], text=c["text"], category=c.get("category"), heard=c.get("heard"), split=c.get("split"), drawer=c.get("drawer"), auto=c.get("auto"), subclaims=[])
    for sid, l in sorted(labels.items()):
        if l["quarantined"] or l["claim"] not in claims: continue
        ev = json.loads(l["evidence"] or "[]")
        for e in ev:
            if include_images and e["tier"]: e["highlight"] = _highlight(e["sha256"], e["page"], e["quote"])
            elif include_images: e["highlight"] = []
            d = docs_used.setdefault(e["sha256"], dict(sha256=e["sha256"], title=e.get("title"), custodians=e["custodians"], url=e["url"], kind=e["kind"], pages={}))
            if include_images and e["page"] not in d["pages"]: d["pages"][e["page"]] = _page_image(e["sha256"], e["page"], out_dir)
        chal = [dict(id=r["id"], paper=r["paper"], argument=r["argument"], filed_at=r["filed_at"], outcome=r["outcome"], ruling=r["ruling"])
                for r in db.q("SELECT * FROM challenges WHERE subclaim=? ORDER BY id", sid)]
        claims[l["claim"]]["subclaims"].append(dict(id=sid, text=l["text"], label=l["label"], rule=l["rule"], why=l["why"], evidence=ev, challenges=chal,
                                                  confidence=json.loads(l["confidence"] or "null"), searched=json.loads(l["searched"] or "{}")))
    for g in db.q("SELECT * FROM gaps WHERE kind != 'referenced-held' ORDER BY at"):
        gaps_used.append({k: g[k] for k in g.keys()} | dict(cited_in=json.loads(g["cited_in"]) if g["cited_in"] else None,
                                                           where_searched=json.loads(g["where_searched"]) if (g["where_searched"] or "").startswith("[") else g["where_searched"]))
    # levers: era and agency per document, from its own pages
    for sha, d in docs_used.items():
        text = " ".join(r["text"] for r in db.q("SELECT text FROM page_text WHERE sha256=?", sha))
        dates = [r["value"] for r in db.q("SELECT DISTINCT value FROM extractions WHERE sha256=? AND kind='date' AND verified=1", sha)]
        d["dates"] = sorted(dates, key=_date_key)[:12]
        d["retrieved"] = [dict(at=r["fetched_at"], via=r["via"], url=r["url"], custodian=r["custodian"]) for r in db.q("SELECT fetched_at, via, url, custodian FROM sightings WHERE sha256=? ORDER BY id", sha)]
        d["read"] = [dict(n=r["n"], tier=r["tier"], agreed=bool(r["agreed"])) for r in db.q("SELECT n, tier, agreed FROM pages WHERE sha256=? ORDER BY n", sha)]
        d["engines"] = sorted({r["engine"] for r in db.q("SELECT DISTINCT engine FROM readings WHERE sha256=?", sha)})
        ys = _years(text); d["era"] = (Counter(y // 10 * 10 for y in ys).most_common(1)[0][0]) if ys else None
        d["agencies"] = [r["name"] for r in db.q("""SELECT e.name, COUNT(*) c FROM mentions m JOIN entities e ON e.id=m.entity
                          WHERE m.sha256=? AND e.kind='agency' GROUP BY e.name ORDER BY c DESC LIMIT 4""", sha)]
        d["held_at"] = sorted({r["via"] for r in db.q("SELECT via FROM sightings WHERE sha256=?", sha)})
        d["sha1"] = db.one("SELECT sha1 FROM documents WHERE sha256=?", sha)["sha1"]
        d["pages"] = {str(k): v for k, v in d["pages"].items()}
    # strings for the board
    strings = []
    for c in claims.values():
        for s in c["subclaims"]:
            if s["label"] in TENSION:
                for e in s["evidence"]:
                    strings.append(dict(subclaim=s["id"], doc=e["sha256"], page=e["page"], tension="frayed" if e["role"] == "contradicts" else TENSION[s["label"]]))
            else:
                strings.append(dict(subclaim=s["id"], doc=None, page=None, tension="void"))
    for g in gaps_used:
        if g.get("cited_in"): strings.append(dict(gap=g["id"], doc=g["cited_in"]["sha256"], page=g["cited_in"]["page"], tension="void"))
    newest = [dict(sha256=r["sha256"], title=r["title"], custodian=r["custodian"], url=r["url"], first_seen=r["first_seen"])
              for r in db.q("""SELECT d.sha256, d.title, d.first_seen, s.custodian, s.url FROM documents d JOIN sightings s ON s.sha256=d.sha256
                               GROUP BY d.sha256 ORDER BY d.first_seen DESC LIMIT 12""")]
    ok, problem = store.verify()
    return dict(engine="lacuna-engine", version=__import__("lacuna_engine").__version__, built=store.now(), run=run,
                custody=dict(ok=ok, problem=problem, entries=db.one("SELECT COUNT(*) c FROM custody")["c"]),
                audit=json.loads((db.one("SELECT report FROM audits ORDER BY id DESC LIMIT 1") or {"report": "null"})["report"]),
                claims=[c for c in claims.values() if c["subclaims"]], documents=docs_used, gaps=gaps_used, strings=strings, new_finds=newest,
                searches=[dict(r) for r in db.q("SELECT source, layer, query, at, found, cannot_see FROM searches ORDER BY at")])

def export(say=print):
    if audit.paused(): say("export: refused, the audit gate is paused (see var/PAUSED)"); return None
    if not db.one("SELECT 1 FROM audits"): say("export: refused, no audit has run on this output yet"); return None
    data = build(); p = config.export_path(); p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data, indent=1, ensure_ascii=False), "utf-8")
    store.log("exported", path=str(p.name), claims=len(data["claims"]), documents=len(data["documents"]))
    say(f"export: {len(data['claims'])} claim(s), {len(data['documents'])} document(s), {len(data['gaps'])} gap(s) → {p}"); return p
