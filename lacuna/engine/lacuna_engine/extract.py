"""Reason, part 1: models propose. Two small local model families read each page independently and propose entities,
dates, numbers, program names and relations, each with the exact span it rests on.

Rules then decide what survives:
  - the span must appear in the page's own text (any kept reading), whitespace-normalised: otherwise it is discarded
    and the discard is logged; an extraction cannot invent words
  - where the two families extract overlapping spans and disagree on a load-bearing token (name, date, number,
    negation, program code), the span is blocked and goes to adjudication; nothing built on it moves until a person rules
With no model server running, a deterministic rule extractor (agencies, dates, program codewords, citations) stands
in, marked family "rules", so the pipeline still works on one quiet machine.
"""
import json, re
from . import db, models, read, store

KINDS = ("person", "agency", "program", "date", "number", "place", "document", "funds", "employs", "supersedes")
PROMPT = """You are extracting facts from one page of a public record. Return ONLY a JSON array. Each item:
{"kind": one of %s, "value": the normalised value, "span": the exact words copied from the page that state it}
Rules: copy spans character for character from the page; never paraphrase; never add facts not on the page;
for funds/employs/supersedes, value is "A -> B". If nothing qualifies, return [].
PAGE:
""" % "|".join(KINDS)

AGENCIES = ["Joint Chiefs of Staff", "Secretary of Defense", "Department of Defense", "Department of State", "Central Intelligence Agency",
            "CIA", "National Security Agency", "NSA", "Federal Bureau of Investigation", "FBI", "US Navy", "Navy", "Army", "Air Force",
            "Office of the Director of National Intelligence", "ODNI", "National Academies", "Department of Energy", "Atomic Energy Commission",
            "Federal Trade Commission", "Food and Drug Administration", "Public Health Service", "Joint Secretariat", "United Nations"]
MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December"
DATE = re.compile(rf"\b(\d{{1,2}} (?:{MONTHS}) (?:19|20)\d\d|(?:{MONTHS}) \d{{1,2}}, (?:19|20)\d\d)\b")
CODEWORD = re.compile(r"\b(?:Operation|Project|Program|Task)\s+[\"“]?([A-Z][A-Z0-9-]{2,}(?:\s[A-Z0-9-]{2,})?)\b|\"([A-Z]{4,})\"")
NUMBERED = re.compile(r"\b(JCS \d{3,4}/\d{1,4}|DOD DIR \d{4}\.\d+|MKULTRA|MK-ULTRA)\b")

def norm(t): return re.sub(r"\s+", " ", t).strip().lower()

def rules_extract(text):
    out = []
    for a in AGENCIES:
        for m in re.finditer(r"\b" + re.escape(a) + r"\b", text): out.append(dict(kind="agency", value=a, span=m.group(0)))
    for m in DATE.finditer(text): out.append(dict(kind="date", value=m.group(1), span=m.group(0)))
    for m in CODEWORD.finditer(text):
        v = m.group(1) or m.group(2)
        if v and not v.isdigit(): out.append(dict(kind="program", value=v.strip(), span=m.group(0)))
    for m in NUMBERED.finditer(text): out.append(dict(kind="document", value=m.group(1), span=m.group(0)))
    return out

def model_extract(m, text):
    raw = models.chat(m, PROMPT + text[:12000], max_tokens=3000)
    s = raw[raw.find("["): raw.rfind("]") + 1] if "[" in raw else "[]"
    try: items = json.loads(s)
    except json.JSONDecodeError: return []
    return [i for i in items if isinstance(i, dict) and i.get("kind") in KINDS and isinstance(i.get("span"), str) and i.get("value")]

def verify_span(span, texts):
    s = norm(span); return bool(s) and any(s in norm(t) for t in texts)

def run(say=print):
    try: live = models.running("text")
    except models.NotLocal as e: say(f"  extract: {e}"); live = []
    fams = {}
    for m in live: fams.setdefault(m["family"], m)
    pool = list(fams.values())[:2]
    if len(pool) < 2: say(f"  extract: {len(pool)} local model famil{'y' if len(pool) == 1 else 'ies'} running; rule extractor stands in" + (" alongside" if pool else ""))
    done = 0
    for p in db.q("SELECT sha256, n FROM pages WHERE (sha256, n) NOT IN (SELECT sha256, n FROM extractions)"):
        _, readings = read.page(p["sha256"], p["n"]); texts = [r["text"] for r in readings]
        if not texts: continue
        best = texts[0]
        per = {}
        for m in pool:
            read.yield_to_weaver(say)
            try: per[m["family"]] = (m["name"], model_extract(m, best))
            except Exception as e: say(f"  extract {m['name']}: {e}")
        if len(per) < 2: per["rules"] = ("rules", rules_extract(best))
        kept = {}
        for fam, (name, items) in per.items():
            for it in items:
                ok = verify_span(it["span"], texts)
                cur = db.x("INSERT INTO extractions(sha256, n, model, family, kind, value, span, verified, at) VALUES(?,?,?,?,?,?,?,?,?)",
                           p["sha256"], p["n"], name, fam, it["kind"], str(it["value"]), it["span"], int(ok), store.now())
                if not ok: store.log("discarded", sha256=p["sha256"], page=p["n"], model=name, span=it["span"][:200], why="span not on the page")
                else: kept.setdefault(fam, []).append((cur.lastrowid, it))
        if len(kept) >= 2: _disagreements(p["sha256"], p["n"], kept)
        for fam, items in kept.items():
            for _, it in items:
                if it["kind"] in ("person", "agency", "program", "place", "document"):
                    db.x("INSERT OR IGNORE INTO entities(kind, name) VALUES(?,?)", it["kind"], str(it["value"]))
                    e = db.one("SELECT id FROM entities WHERE kind=? AND name=?", it["kind"], str(it["value"]))
                    db.x("INSERT INTO mentions(entity, sha256, n, span) VALUES(?,?,?,?)", e["id"], p["sha256"], p["n"], it["span"])
        done += 1
    say(f"extract: {done} page(s)"); return done

def _disagreements(sha, n, kept):
    fams = list(kept)
    a, b = kept[fams[0]], kept[fams[1]]
    for ida, ia in a:
        for idb, ib in b:
            sa, sb = norm(ia["span"]), norm(ib["span"])
            if not (sa in sb or sb in sa) or ia["kind"] != ib["kind"]: continue
            if norm(str(ia["value"])) == norm(str(ib["value"])): continue
            la, lb = set(read.load_bearing(str(ia["value"]))), set(read.load_bearing(str(ib["value"])))
            if la != lb or ia["kind"] in ("person", "date", "number", "program"):
                db.x("UPDATE extractions SET blocked=1 WHERE id IN (?,?)", ida, idb)
                db.x("INSERT INTO adjudications(sha256, n, span, reason, readings, at) VALUES(?,?,?,?,?,?)", sha, n, ia["span"],
                     f"{fams[0]} read {ia['value']!r}, {fams[1]} read {ib['value']!r}", json.dumps([ia, ib]), store.now())
