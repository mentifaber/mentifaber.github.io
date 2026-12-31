"""Intake: questions people feed the vault reach the crawler automatically, without ever becoming its targets.

The site's Worker keeps a queue of claims people sent (`/api/lacuna/...`, built in GPT's lane). This machine pulls from
it; nothing on the internet can reach the engine. For each question:

  1. it is checked again here: claim text only, 12-400 characters, no links, emails or phone numbers, nothing aimed at
     a private person's details; anything else is refused with a reason
  2. it is split into parts: local models propose the parts and the words their paper must contain (when two families
     are running and agree); otherwise the deterministic splitter and the claim's own distinctive words stand in
  3. the crawler searches its FIXED source list only (the bible's hard line: no stranger's targets): the question becomes
     search words for archive APIs already in sources.json, never an address, and every run is capped
  4. the same label rules and the same audit gate apply; a machine-split claim says so until a person reviews it
  5. the stamped result goes back to the Worker for the asker, and into the next export
Daily caps keep it a small, slow footprint whatever the queue holds.
"""
import json, re, urllib.request, urllib.error
from . import acquire, audit, config, db, discover, extract, mapper, models, read, reason, store

import os
INTAKE_URL = os.environ.get("LACUNA_INTAKE_URL", "https://mentifaber.org/api/lacuna")
TOKEN_ENV = "LACUNA_INTAKE_TOKEN"            # set on the engine machine only; never in the repo
MAX_PER_RUN = int(os.environ.get("LACUNA_INTAKE_PER_RUN", 5))
MAX_PER_DAY = int(os.environ.get("LACUNA_INTAKE_PER_DAY", 40))
DOCS_PER_QUESTION = 5
# the archives a question may be searched in: API sources already on the fixed list (never a URL from the asker)
SEARCH_IN = ("archive_org",)

URL = re.compile(r"(https?://|www\.|\b[a-z0-9-]+\.(com|org|net|gov|io|info|ru|cn)\b)", re.I)
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
PHONE = re.compile(r"(\+?\d[\d\s().-]{7,}\d)")
PRIVATE = re.compile(r"\b(my (neighbou?r|boss|ex|wife|husband|friend|teacher|coworker)|home address|lives at|social security|date of birth)\b", re.I)
STOP = reason.STOP | set("government secret secretly really actually people they them true false whether".split())

def check(text):
    """(ok, reason). Claim text only; nothing that would make the crawler a tool against a person or a site."""
    t = (text or "").strip()
    if not 12 <= len(t) <= 400: return False, "A claim is 12 to 400 characters."
    if URL.search(t): return False, "Lacuna takes a claim, not an address: it only searches its own list of public archives."
    if EMAIL.search(t) or PHONE.search(t): return False, "No contact details: Lacuna searches public records, never people's details."
    if PRIVATE.search(t): return False, "Lacuna checks claims about public matters, not private people."
    return True, None

def distinctive(text, n=6):
    """The claim's own rarest-looking words: what the paper must mention. Longer, capitalised and numeric words first."""
    words = re.findall(r"[A-Za-z][A-Za-z0-9'-]+|\d{4}", text)
    seen, out = set(), []
    for w in sorted(words, key=lambda w: (-(w[0].isupper()), -w.isdigit(), -len(w))):
        k = w.lower().strip("'")
        if k in STOP or len(k) < 4 and not k.isdigit() or k in seen: continue
        seen.add(k); out.append(k)
    return out[:n]

PROMPT = """Split this claim into its separate testable parts, the way an archivist would: who did what, when, and with what
result are separate parts. For each part give the words a record would have to contain to state it, as groups of
alternatives (synonyms an official document might use). Return ONLY JSON:
[{"text": "...", "asserts": "exists" | "happened", "match": [["word", "synonym"], ["word"]]}]
At most 5 parts and 4 groups per part. Claim: """

def split(text):
    """Parts and match groups. Two local model families must propose the same number of parts; else the rules stand in."""
    try: live = models.running("text")
    except models.NotLocal: live = []
    fams = {}
    for m in live: fams.setdefault(m["family"], m)
    props = []
    for m in list(fams.values())[:2]:
        try:
            raw = models.chat(m, PROMPT + text, max_tokens=1200); s = raw[raw.find("["): raw.rfind("]") + 1]
            parts = [p for p in json.loads(s) if isinstance(p, dict) and p.get("text") and isinstance(p.get("match"), list)]
            props.append([dict(text=str(p["text"])[:240], asserts=p.get("asserts") if p.get("asserts") in ("exists", "happened") else reason.default_asserts(p["text"]),
                               match=[[str(a).lower()[:40] for a in g if str(a).strip()][:6] for g in p["match"] if isinstance(g, list) and g][:4]) for p in parts][:5])
        except Exception: props.append(None)
    if len(props) == 2 and props[0] and props[1] and len(props[0]) == len(props[1]):
        return props[0], "models"      # both families saw the same parts; the first family's wording is kept
    parts = []
    for t in reason.split_claim(text):
        ws = distinctive(t, 4)
        if ws: parts.append(dict(text=t, asserts=reason.default_asserts(t), match=[[w] for w in ws]))
    return parts, "rules"

# ── the queue, on the site's Worker ──
def _call(method, path, body=None):
    token = os.environ.get(TOKEN_ENV)
    if not token: raise RuntimeError(f"{TOKEN_ENV} is not set on this machine")
    req = urllib.request.Request(INTAKE_URL.rstrip("/") + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "User-Agent": config.USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as r: return json.loads(r.read() or b"null")

def _today_count():
    day = store.now()[:10]
    return db.one("SELECT COUNT(*) c FROM custody WHERE action='asked' AND at LIKE ?", day + "%")["c"]

def claim_dir(): return config.var("claims-auto", "x").parent

def handle(q, fetcher=None, say=print):
    """One queued question: check, split, search the fixed archives, read, label, gate, and return the result."""
    ticket, text = q["ticket"], q["claim"]
    ok, why = check(text)
    if not ok: return dict(state="refused", note=why)
    parts, how = split(text)
    if not parts: return dict(state="refused", note="Nothing in this claim names something a record could state.")
    cid = "q-" + re.sub(r"[^a-z0-9]", "", ticket.lower())[:12]
    terms = sorted({a for p in parts for g in p["match"] for a in g[:1]})[:6]
    src = dict(id="intake-" + cid, custodian="Internet Archive (user uploads)", layer="api", kind="secondary", discover="archive_org",
               rows=DOCS_PER_QUESTION, query="(" + " AND ".join(f'"{t}"' if " " in t else t for t in terms) + ") AND mediatype:texts",
               hosts=["archive.org", ".archive.org"], cannot_see="Only what this archive's search finds for these words; other archives are not searched for asked claims yet.")
    claim = dict(id=cid, category="asked", drawer="asked", heard=text, text=text, sources=[src["id"]], auto=how,
                 split="Machine-split from the question as asked; a person has not reviewed these parts yet." if how else None,
                 subclaims=[dict(p, gap=dict(record="A public record that states this part", state="not-yet-searched",
                                             would_close="A primary document from the agency or body the claim names.")) for p in parts])
    (claim_dir() / f"{cid}.json").write_text(json.dumps({"claims": [claim]}, indent=1, ensure_ascii=False), "utf-8")
    store.log("asked", ticket=ticket, claim=cid, split=how)
    f = fetcher or acquire.Fetcher(sources={"archive_hosts": config.sources().get("archive_hosts", []), "sources": config.sources()["sources"] + [src]})
    if src["id"] not in {s["id"] for s in f.sources["sources"]}: f.sources["sources"].append(src)
    for h in src["hosts"]: f.allowed.add(h)
    discover.run(f, only=[src["id"]], say=say)
    for row in db.q("SELECT url FROM frontier WHERE source=? AND state='new' LIMIT ?", src["id"], DOCS_PER_QUESTION):
        try: sha, _ = f.fetch(row["url"], src); db.x("UPDATE frontier SET state='acquired', note=? WHERE url=?", sha[:12], row["url"])
        except acquire.Refused as e: db.x("UPDATE frontier SET state='refused', note=? WHERE url=?", str(e), row["url"])
    read.run(say); extract.run(say); reason.run(say); rep = audit.measure(say)
    if audit.paused(): return dict(state="held", note="The audit gate is paused; nothing is published until it passes.")
    data = mapper.build()
    mine = [c for c in data["claims"] if c["id"] == cid]
    docs = {s: d for s, d in data["documents"].items() if any(e["sha256"] == s for c in mine for sc in c["subclaims"] for e in sc["evidence"])}
    docs = {k: dict(v, pages=_inline(v.get("pages") or {})) for k, v in docs.items()}
    return dict(state="done", claim_id=cid, result=dict(claims=mine, documents=docs, gaps=[g for g in data["gaps"] if (g.get("claim") or "").startswith(cid + ".")],
                                                       custody=data["custody"], audit=dict(documented_precision=rep.get("documented_precision"), paused=False), built=data["built"]))

def _inline(pages):
    """The cited page images, small enough to travel with the answer (the site has no copy of this machine's files)."""
    import base64, io
    out = {}
    try: from PIL import Image
    except ImportError: return {}
    for n, name in list(pages.items())[:3]:
        if not name: continue
        p = config.export_path().parent / "pages" / name
        if not p.exists(): continue
        im = Image.open(p).convert("L"); im.thumbnail((900, 1200)); b = io.BytesIO(); im.save(b, "WEBP", quality=55)
        out[n] = "data:image/webp;base64," + base64.b64encode(b.getvalue()).decode()
    return out

def run(say=print, fetcher=None):
    """Pull up to MAX_PER_RUN questions (and never past MAX_PER_DAY today), handle each, report back."""
    room = min(MAX_PER_RUN, MAX_PER_DAY - _today_count())
    if room <= 0: say("intake: today's cap reached; the queue waits for tomorrow"); return 0
    try: queue = _call("GET", f"/queue?limit={room}") or []
    except (urllib.error.URLError, RuntimeError) as e: say(f"intake: queue unreachable ({e})"); return 0
    done = 0
    for q in queue[:room]:
        try: out = handle(q, fetcher, say)
        except Exception as e: out = dict(state="failed", note=str(e)[:300])
        try: _call("POST", f"/queue/{q['ticket']}", out)
        except Exception as e: say(f"intake: could not report {q['ticket']} ({e})")
        say(f"intake: {q['ticket']} {out['state']}" + (f" ({out.get('note')})" if out.get("note") else "")); done += 1
    return done
