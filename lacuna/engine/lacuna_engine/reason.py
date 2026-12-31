"""Reason, part 2: rules decide. Claims are split into subclaims, the paper for each is found, and deterministic rules
assign the label. No model output is ever a label, and model self-confidence is never a factor.

THE FOUR LABELS (bible 02), applied in this order; the first that fits wins:
  GAP          unlabeled on purpose: nothing listed for it has been read (not searched); or the only paper is unreadable
               (tier 3, not agreed); or the span it rests on is blocked awaiting adjudication; or it rests on a ghost
               citation (a record cited but not held)
  DISPUTED     primary sources conflict, or a primary source contradicts the (repeated) claim
  DOCUMENTED   a primary source states it: page-cited, OCR-agreed (every name, date, number and negation in the quoted
               span reads the same in both independent readings), and no primary contradiction. For an act ("happened")
               the passage must report the act, not plan it
  PROPOSED     proposed, planned or funded, but no paper shows it done; or only secondary sources say it
  NO EVIDENCE  the named layers were searched on named dates and nothing says it. The search is the citation.
               Never "disproven"
A subclaim says what the paper must contain as groups of alternatives (`match`): every group must appear in one
passage (up to three sentences). `against` lists the words of a contradiction.
"""
import json, re
from . import config, db, read, store

STOP = set("a an the of to in on for by with and or as at is are was were be been being it its this that these those from into than then there their they them he she his her we our you your i do does did has have had which who whom whose what when where why how all any some such can could would should may might will shall about over under after before up down out off again further once only own same so too very just also per via".split())

def stem(w):
    w = w.lower()
    for suf in ("ings", "ing", "edly", "ed", "es", "s"):
        if len(w) > len(suf) + 2 and w.endswith(suf): return w[: -len(suf)]
    return w

def words(text): return [stem(w) for w in re.findall(r"[A-Za-z0-9]+", text)]
def toks(text): return " " + " ".join(words(text)) + " "
def has(phrase, tk): p = " ".join(words(phrase)); return bool(p) and (" " + p + " ") in tk

PROPOSAL = re.compile(r"\b(could|would|should|might|propos\w*|suggest\w*|recommend\w*|plann?\w*|draft|consider\w*|contemplat\w*|pretexts?|courses? of action|is assumed|be developed|fund(?:s|ed|ing)?)\b", re.I)
EXECUTION = re.compile(r"\b(?:was|were|has been|have been) (?:carried out|conducted|performed|executed|released|sprayed|tested|implemented|completed|exposed|sunk|launched|used|administered|approved)\b|\b(?:took place|carried out|occurred|admitted|acknowledged|agreed to pay|settled)\b", re.I)
CITATION_ONLY = re.compile(r"^\s*\*|\bon file in\b|\bnot reproduced\b", re.I)

def split_claim(text):
    """Deterministic: split on semicolons, ', and', ', but', ', which', ', so', ' and then', ' so that'; short pieces rejoin."""
    parts = re.split(r";|,\s*(?:and|but|which|so)\s+|\s+and then\s+|\s+so that\s+", text.strip().rstrip("."))
    out = []
    for p in (x.strip() for x in parts if x and x.strip()):
        if out and len(p.split()) < 4: out[-1] += " " + p
        else: out.append(p)
    return out or [text.strip()]

def default_match(text): return [[w] for w in dict.fromkeys(t for t in re.findall(r"[A-Za-z0-9]+", text.lower()) if t not in STOP and len(t) > 2)]
def default_asserts(text):
    return "exists" if re.search(r"\b(wrote|proposed|planned|recommended|said|says|stated|assessed|concluded|found|reported|memo|document|record|plan|study|report)\b", text, re.I) else "happened"

def sentences(text):
    t = re.sub(r"-\n\s*", "", text); t = re.sub(r"\s+", " ", t)
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+(?=[\"'(A-Z0-9])", t) if s.strip()]

def passages(text, size=3):
    ss = sentences(text)
    for i in range(len(ss)): yield " ".join(ss[i:i + size])

def full(groups, psg):
    tk = toks(psg); return all(any(has(a, tk) for a in g) for g in groups)

def clip(q, n=420):
    q = re.sub(r"\s+", " ", q).strip(); return q if len(q) <= n else q[: n - 1].rsplit(" ", 1)[0] + "…"

def tighten(groups, psg):
    """The quote: the shortest run of words holding every group, widened to its own sentence (at most a few words
    each way). Running headers, stamps and page furniture that OCR glues onto a sentence are left out, so they can't
    decide whether two readings agree, and they never appear in the quote."""
    ss = sentences(psg); best = psg
    for i in range(len(ss)):
        for j in range(i + 1, len(ss) + 1):
            c = " ".join(ss[i:j])
            if len(c) < len(best) and full(groups, c): best = c
    w = best.split()
    span = None
    for i in range(len(w)):
        if not any(any(has(a, toks(w[i])) for a in g) for g in groups): continue   # a window starts on a matched word
        for j in range(i + 1, min(len(w), i + 80) + 1):
            if full(groups, " ".join(w[i:j])):
                if span is None or j - i < span[1] - span[0]: span = (i, j)
                break
    if not span: return best
    i, j = span
    for _ in range(14):                                   # back to the sentence's start (a capital after a full stop)
        if i == 0 or re.search(r"[.!?:;]$", w[i - 1]) or (w[i - 1].isupper() and len(w[i - 1]) > 3): break
        i -= 1
    for _ in range(24):                                   # on to its full stop
        if j >= len(w) or re.search(r"[.!?]$", w[j - 1]): break
        j += 1
    return " ".join(w[i:j])

def _two(readings):
    fams = {}
    for r in readings: fams.setdefault(r["family"], r["text"])
    return list(fams.values())[:2]

QUESTION = re.compile(r"\?\s*['\")\]]?\s*$|^\s*(?:does|did|is|was|were|are|can|could|will|would|has|have|who|what|why|how|when|where)\b[^.!]*\?", re.I)
DENIES = re.compile(r"\b(?:does|did|do|is|was|were|are|has|have|had)\s+not\b|\b(?:doesn't|didn't|isn't|wasn't|weren't|hasn't|haven't|cannot|can't|never|neither|nor)\b|\bno\s+(?:evidence|proof|basis|indication|sign|record|connection|link)\b|\bnot\s+(?:established|proven|supported|found|true|confirmed)\b|\b(?:debunked|unfounded|false claim|myth|hoax)\b", re.I)

def states_it(quote):
    """A passage supports a part only if it asserts it: not a question about it, not a sentence denying it."""
    words = re.sub(r"https?://\S+|www\.\S+", " ", quote)
    if len(re.findall(r"[A-Za-z]{3,}", words)) < 5: return False   # a bare address or a fragment asserts nothing
    return not QUESTION.search(quote.strip()) and not DENIES.search(quote)

def ocr_agreed_span(span, readings, tier, groups=()):
    """Tier 0 is its own text. Otherwise two independent readings must hold every load-bearing token of the span
    exactly (names, dates, numbers, negations, program codes), and every word the subclaim matched on, up to the
    standard OCR confusion classes."""
    if tier == 0: return True
    two = _two(readings)
    if len(two) < 2: return False
    lb = [" " + " ".join(read.load_bearing(t)) + " " for t in two]
    if not all(all((" " + tok + " ") in t for t in lb) for tok in read.load_bearing(span)): return False
    cw = [" " + " ".join(read.wordlist(t)) + " " for t in two]
    tk = toks(span)
    for g in groups:
        hit = [a for a in g if has(a, tk)]
        if not hit: continue
        if not any(all((" " + " ".join(read.cnorm(w) for w in re.findall(r"[A-Za-z0-9]+", a)) + " ") in t or
                       (" " + " ".join(read.cnorm(stem(w)) for w in re.findall(r"[A-Za-z0-9]+", a))) in t for t in cw) for a in hit):
            return False
    return True

def blocked(sha, n, span):
    for a in db.q("SELECT span FROM adjudications WHERE sha256=? AND n=? AND state='open' AND span IS NOT NULL", sha, n):
        s = a["span"].lower()
        if s and s in span.lower(): return True
    return False

def corpus(source_ids):
    """(documents, pages) to search for a subclaim: every read document sighted from its sources (all, if none named)."""
    if source_ids:
        marks = ",".join("?" * len(source_ids))
        shas = [r["sha256"] for r in db.q(f"SELECT DISTINCT sha256 FROM sightings WHERE source IN ({marks})", *source_ids)]
    else:
        shas = [r["sha256"] for r in db.q("SELECT DISTINCT sha256 FROM sightings")]
    shas = [s for s in shas if db.one("SELECT 1 FROM pages WHERE sha256=?", s)]
    return shas

def find(groups, shas, against=None):
    sup, con = [], []
    for sha in shas:
        doc = db.one("SELECT * FROM documents WHERE sha256=?", sha)
        for pg in db.q("SELECT * FROM pages WHERE sha256=? ORDER BY n", sha):
            _, readings = read.page(sha, pg["n"])
            if not readings: continue
            best = deny = None; src = None
            for rd in readings:  # every reading is searched; agreement between them is checked on the span afterwards
                for psg in passages(rd["text"]):
                    if not full(groups, psg): continue
                    if against and any(has(a, toks(psg)) for a in against): deny = deny or psg; continue
                    c = tighten(groups, psg)
                    if not states_it(c): continue   # a question, or a sentence denying its own words, never supports
                    if best is None or len(c) < len(best): best, src = c, rd["family"]
                if best: break
            base = dict(sha256=sha, page=pg["n"], tier=pg["tier"], agreed=bool(pg["agreed"]), kind=doc["kind"], title=doc["title"],
                        custodians=store.custodians(sha), url=store.urls(sha)[0], readings=readings)
            if best: sup.append(dict(base, quote=best, family=src))
            if deny: con.append(dict(base, quote=deny))
    return sup, con

def evidence_view(e, role):
    return dict(role=role, sha256=e["sha256"], page=e["page"], tier=e["tier"], ocr_agreed=e["agreed"], kind=e["kind"], title=e["title"],
                custodians=e["custodians"], url=e["url"], quote=clip(e["quote"]),
                readings=[r["engine"] for r in e["readings"]],
                variants=_variants(e))

def _variants(e):
    """The quote against the other engine family's reading of the same page."""
    if not e["tier"]: return []
    other = next((r["text"] for r in e["readings"] if r["family"] != e.get("family")), None)
    return read.variants(e["quote"], other) if other else []

def searched_layers(source_ids):
    rows = db.q("SELECT source, layer, at, found, cannot_see FROM searches" + (f" WHERE source IN ({','.join('?' * len(source_ids))})" if source_ids else "") + " ORDER BY at", *(source_ids or []))
    return [dict(r) for r in rows]

def judge(sub, source_ids, custody_ok=True):
    groups = sub.get("match") or default_match(sub["text"]); asserts = sub.get("asserts") or default_asserts(sub["text"])
    shas = corpus(source_ids)
    pages = sum(db.one("SELECT COUNT(*) c FROM pages WHERE sha256=?", s)["c"] for s in shas)
    searched = dict(documents=len(shas), pages=pages, layers=searched_layers(source_ids))
    if not shas:
        return dict(label=None, rule="gap:not-searched", why="This folder has not been searched yet. That is a gap in our work, not evidence for or against the claim.", searched=searched, evidence=[])
    sup, con = find(groups, shas, sub.get("against"))
    for e in sup + con:
        e["span_agreed"] = ocr_agreed_span(e["quote"], e["readings"], e["tier"], groups); e["blocked"] = blocked(e["sha256"], e["page"], e["quote"])
        e["proposal"] = bool(PROPOSAL.search(e["quote"])); e["executed"] = bool(EXECUTION.search(e["quote"])); e["cite_only"] = bool(CITATION_ONLY.search(e["quote"]))
    usable = lambda e: e["span_agreed"] and not e["blocked"]
    sup_u, con_u = [e for e in sup if usable(e)], [e for e in con if usable(e)]
    if (sup or con) and not (sup_u or con_u):
        why = "The paper that matches is blocked awaiting a person's ruling." if any(e["blocked"] for e in sup + con) else \
              "Paper matches, but the readings of it do not agree on its names, dates or numbers yet (OCR not agreed)."
        return dict(label=None, rule="gap:unreadable", why=why, searched=searched, evidence=[evidence_view(e, "unreadable") for e in (sup + con)[:3]])
    prim_con = [e for e in con_u if e["kind"] == "primary"]
    if prim_con:
        ev = [evidence_view(e, "supports") for e in sup_u[:3]] + [evidence_view(e, "contradicts") for e in prim_con[:3]]
        why = (f"{len({e['sha256'] for e in sup_u})} record(s) support it; {len({e['sha256'] for e in prim_con})} primary record(s) say otherwise."
               if sup_u else "A primary record contradicts it.")
        return _done("disputed", "disputed", why, searched, ev, sup_u, prim_con, custody_ok)
    def states(e):
        if e["kind"] != "primary" or e["cite_only"]: return False
        if asserts == "exists": return not (sub.get("strict") and e["proposal"])   # a plan's existence is stated by the plan itself
        return e["executed"] and not e["proposal"]                                   # an act must be reported done, not planned
    docd = [e for e in sup_u if states(e)]
    if docd:
        why = "A primary record states it, page-cited, and its readings agree." if asserts == "exists" else "A primary record reports it done, page-cited, and its readings agree."
        return _done("documented", "documented", why, searched, [evidence_view(e, "supports") for e in docd[:4]], sup_u, [], custody_ok)
    if sup_u:
        only_secondary = all(e["kind"] != "primary" for e in sup_u)
        why = "Only secondary sources say it." if only_secondary else "The paper shows it proposed, planned or funded. Intent is not execution: no paper we hold shows it done."
        return _done("proposed", "proposed:secondary-only" if only_secondary else "proposed:intent", why, searched, [evidence_view(e, "supports") for e in sup_u[:4]], sup_u, [], custody_ok)
    unread = sum(db.one("SELECT COUNT(*) c FROM pages WHERE sha256=? AND tier=3 AND agreed=0", s)["c"] for s in shas)
    searched["unreadable_pages"] = unread
    if unread:
        return dict(label=None, rule="gap:not-fully-searched", searched=searched, evidence=[],
                    why=f"Nothing legible says this, but {unread} of {pages} page(s) could not be read reliably yet, so the search is not complete.")
    return dict(label="none", rule="none", searched=searched, evidence=[],
                why=f"Searched {len(shas)} record(s), {pages} page(s), in the layers listed below: nothing says this. Not disproven; not found.")

def _done(label, rule, why, searched, ev, sup, con, custody_ok):
    return dict(label=label, rule=rule, why=why, searched=searched, evidence=ev, confidence=score(ev, sup, con, custody_ok))

def score(ev, sup, con, custody_ok, open_gaps=0):
    """The six visible factors (bible 08), each 0-1; a coarse percentage (steps of 10), a range when they conflict, or
    'insufficient paper to score'."""
    agreed = [e for e in sup + con if e["span_agreed"]]
    if not agreed: return dict(percent=None, note="insufficient paper to score", factors={})
    tier = min(e["tier"] for e in agreed)
    cust = {c for e in sup for c in e["custodians"]}
    f = {
        "scan/OCR quality": {0: 1.0, 1: 0.9, 2: 0.75}.get(tier, 0.3),
        "source provenance": (1.0 if any(e["kind"] == "primary" for e in sup or con) else 0.5) * (1.0 if custody_ok else 0.0),
        "independence of sources": {0: 0.0, 1: 0.5, 2: 0.8}.get(len(cust), 1.0),
        "agreement": len(sup) / (len(sup) + len(con)) if (sup or con) else 0.0,
        "completeness": 1.0 / (1 + open_gaps),
        "extraction certainty": 1.0 if all(not e["blocked"] for e in agreed) else 0.0,
    }
    if len({e["sha256"] for e in agreed}) == 1 and tier >= 2: return dict(percent=None, note="insufficient paper to score", factors=_r(f))
    pct = sum(f.values()) / len(f) * 100
    lo, hi = min(f.values()), max(f.values())
    step = lambda v: int(round(v / 10.0) * 10)
    out = dict(percent=step(pct), factors=_r(f))
    if hi - lo > 0.5: out["range"] = [max(0, step(pct) - 10), min(100, step(pct) + 10)]
    out["weakest"] = min(f, key=f.get)
    return out

def _r(f): return {k: round(v, 2) for k, v in f.items()}

# ── gaps the paper itself points at ──
MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December"
CITE = re.compile(r"Memorandum\s+(?:for|to)\s+(?P<to>[^\"“*]{3,80}?)(?:,?\s*from\s+(?:\w{1,3}\s+)?(?P<frm>[^\"“]{3,80}?))?,?\s*subje\w{1,3}:?\s*[,.]?\s*[\"“'](?P<subj>[^\"”]{3,160})[\"”'],?\s*dat\w{1,2}\W{0,4}(?P<date>\d{1,2}\s+(?:%s)\s+[l1I\d]\s?[\dg]{3}),?\s*on file in (?P<where>[^.]{3,80}?)(?:'|’)?\$?s?\s*off\w+" % MONTHS, re.I | re.S)
NOTREPRO = re.compile(r"\*\s*Not reproduced herewith;\s*on file in ((?:the )?[A-Z][a-z]+(?: [A-Z][a-z]+){0,3})")
REDACT = re.compile(r"\[(?:redacted|deleted)\]|\(b\)\s*\(\d\)|\bsanitized\b", re.I)

def find_gaps(say=print):
    """Referenced-but-absent records and redactions, found in the pages themselves. Each becomes a work order."""
    made = 0
    for pg in db.q("SELECT sha256, n FROM pages"):
        _, rs = read.page(pg["sha256"], pg["n"])
        if not rs: continue
        for m in (m for r in rs for m in CITE.finditer(re.sub(r"\s+", " ", r["text"]))):  # every reading, best first: one engine's slip is another's catch
            subj = re.sub(r"\(Ts\)", "(TS)", m.group("subj").strip()); date = re.sub(r"[lI]\s?g?", "1", m.group("date")).replace("g", "9")
            where = re.sub(r"\s+", " ", m.group("where")).strip().rstrip("'’$s").strip() + "'s office"
            held = db.one("SELECT 1 FROM page_text WHERE page_text MATCH ? AND sha256 != ? LIMIT 1", '"' + re.sub(r'["()]', " ", subj) + '"', pg["sha256"])  # held elsewhere, not just cited here
            gid = "cite:" + re.sub(r"\W+", "-", subj.lower())[:60] + ":" + date.replace(" ", "")
            frm = re.sub(r"\s+", " ", m.group("frm")).strip() if m.group("frm") else None
            made += _gap(gid, "referenced-but-absent" if not held else "referenced-held", f"Memorandum for {re.sub(chr(92)+'s+', ' ', m.group('to')).strip(' -')}" + (f" from {frm}" if frm else "") + f", subject “{subj}”, dated {date}",
                         where, date, "not-yet-searched" if not held else "held",
                         f"Cited on page {pg['n']} as on file in {where}; the vault does not hold it." if not held else "Held in the vault.",
                         "The memorandum itself: a declassification release or a reading-room copy of it.", pg)
        t = " ".join(re.sub(r"\s+", " ", r["text"]) for r in rs)
        for m in NOTREPRO.finditer(t):
            gid = f"notrepro:{pg['sha256'][:12]}:{pg['n']}"
            made += _gap(gid, "referenced-but-absent", f"The report the note on page {pg['n']} refers to (“not reproduced herewith”)", m.group(1).strip(), None,
                         "not-yet-searched", f"Page {pg['n']} says it was not reproduced in this copy.", f"The full report from {m.group(1).strip()}'s files.", pg)
        if REDACT.search(t):
            made += _gap(f"redact:{pg['sha256'][:12]}:{pg['n']}", "redacted", f"Withheld text on page {pg['n']}", None, None, "withheld",
                         "Redaction marks on the page.", "A less-redacted release (mandatory declassification review).", pg)
    say(f"gaps: {made} new work order(s) from the paper"); return made

def _gap(gid, kind, record, custodian, dates, state, where, would, pg):
    if db.one("SELECT 1 FROM gaps WHERE id=?", gid): return 0
    db.x("INSERT INTO gaps(id, kind, record, custodian, date_range, state, where_searched, would_close, cited_in, at) VALUES(?,?,?,?,?,?,?,?,?,?)",
         gid, kind, record, custodian, dates, state, where, would, json.dumps(dict(sha256=pg["sha256"], page=pg["n"])), store.now())
    if kind != "referenced-held":
        db.x("INSERT INTO edges(src, dst, kind, sha256, n, span) VALUES(?,?,?,?,?,?)", "doc:" + pg["sha256"], "gap:" + gid, "cites" if kind != "redacted" else "redacts", pg["sha256"], pg["n"], record)
    return 1

def load_claims():
    """The hand-written claim pack, then claims people asked on the site (machine-split, kept in the vault, not the repo)."""
    out = []
    for p in sorted((config.ENGINE / "claims").glob("*.json")): out += json.loads(p.read_text("utf-8"))["claims"]
    auto = config.var("claims-auto", "x").parent
    for p in sorted(auto.glob("*.json")): out += json.loads(p.read_text("utf-8"))["claims"]
    return out

def run(say=print):
    ok, problem = store.verify()
    if not ok: say(f"reason: custody chain broken ({problem}); provenance scores 0 until it is repaired")
    find_gaps(say)
    run_id = db.x("INSERT INTO runs(at, note) VALUES(?,?)", store.now(), "reason").lastrowid
    for c in load_claims():
        subs = c.get("subclaims") or [{"text": t} for t in split_claim(c["text"])]
        for i, s in enumerate(subs):
            j = judge(s, s.get("sources") or c.get("sources"), ok)
            sid = f"{c['id']}.{i + 1}"
            db.x("""INSERT INTO labels(subclaim, claim, text, label, rule, why, evidence, confidence, searched, at, run) VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                 sid, c["id"], s["text"], j["label"], j["rule"], j["why"], json.dumps(j["evidence"]), json.dumps(j.get("confidence")), json.dumps(j["searched"]), store.now(), run_id)
            for e in j["evidence"]:
                db.x("INSERT INTO edges(src, dst, kind, sha256, n, span, run) VALUES(?,?,?,?,?,?,?)", "doc:" + e["sha256"], "sub:" + sid,
                     "contradicts" if e["role"] == "contradicts" else "supports", e["sha256"], e["page"], e["quote"], run_id)
            if j["label"] != "documented" and s.get("gap"):
                g = s["gap"]; gid = "claim:" + sid
                if not db.one("SELECT 1 FROM gaps WHERE id=?", gid):
                    db.x("INSERT INTO gaps(id, kind, record, custodian, date_range, state, where_searched, would_close, claim, at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                         gid, g.get("kind", "not-yet-searched"), g["record"], g.get("custodian"), g.get("dates"), g.get("state", "not-yet-searched"),
                         json.dumps(j["searched"]["layers"]), g.get("would_close"), sid, store.now())
            conf = j.get("confidence") or {}
            say(f"  {sid:<14} {(j['label'] or 'gap').upper():<11} {str(conf.get('percent') or conf.get('note') or ''):>4}  {s['text'][:72]}")
    store.log("reasoned", run=run_id)
    return run_id
