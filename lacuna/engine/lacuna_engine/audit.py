"""Audit: Anders is editor, not reviewer of everything (bible 08).

  gold set     known-label subclaims (gold/*.json): the engine's labels are measured against them, per label, source
               layer and OCR tier. Vendor benchmarks are marketing; the gold set is truth.
  canaries     seeded items with known answers, mixed into every run; one wrong canary is drift
  the gate     Documented precision below the floor (starting bar 95%) auto-pauses the reason stage and quarantines
               every label written since the last passing audit; export refuses while paused
  samples      a stratified, blind random sample (page image + claim, one-tap verdict) for the analyst bench; verdicts
               feed the same precision measures
"""
import json, random
from collections import defaultdict
from . import config, db, store

def gold():
    out = []
    for p in sorted((config.ENGINE / "gold").glob("*.json")): out += json.loads(p.read_text("utf-8"))["items"]
    return out

def latest_labels():
    run = db.one("SELECT MAX(run) r FROM labels")["r"]
    return {r["subclaim"]: r for r in db.q("SELECT * FROM labels WHERE run=?", run)} if run else {}, run

def measure(say=print):
    labels, run = latest_labels(); g = gold()
    by = defaultdict(lambda: [0, 0])  # stratum -> [right, predicted]
    canary_bad, scored = [], 0
    for item in g:
        lab = labels.get(item["subclaim"])
        if not lab: continue
        got = lab["label"] or "gap"; want = item.get("accept") or [item["label"]]; scored += 1
        ev = json.loads(lab["evidence"] or "[]"); tier = min((e["tier"] for e in ev), default=None)
        layer = ",".join(sorted({l["layer"] for l in json.loads(lab["searched"] or "{}").get("layers", [])})) or "none"
        for stratum in (f"label:{got}", f"label:{got}|layer:{layer}", f"label:{got}|tier:{tier}"):
            by[stratum][1] += 1; by[stratum][0] += int(got in want)
        if item.get("canary") and got not in want: canary_bad.append(item["subclaim"])
    for s in db.q("SELECT s.verdict, l.label FROM samples s JOIN labels l ON l.id=s.label_id WHERE s.verdict IS NOT NULL"):
        k = f"label:{s['label'] or 'gap'}|sampled"; by[k][1] += 1; by[k][0] += int(s["verdict"] == "right")
    prec = {k: dict(right=v[0], predicted=v[1], precision=round(v[0] / v[1], 3)) for k, v in sorted(by.items()) if v[1]}
    d = [v for k, v in by.items() if k in ("label:documented", "label:documented|sampled")]
    right, pred = sum(v[0] for v in d), sum(v[1] for v in d)
    doc_prec = right / pred if pred else None
    paused = bool((doc_prec is not None and doc_prec < config.DOCUMENTED_PRECISION_FLOOR) or canary_bad)
    report = dict(run=run, scored=scored, documented_precision=doc_prec, floor=config.DOCUMENTED_PRECISION_FLOOR, canaries_failed=canary_bad, strata=prec, paused=paused)
    db.x("INSERT INTO audits(at, run, report, paused) VALUES(?,?,?,?)", store.now(), run, json.dumps(report), int(paused))
    if paused:
        last_ok = db.one("SELECT MAX(run) r FROM audits WHERE paused=0")["r"] or 0
        db.x("UPDATE labels SET quarantined=1 WHERE run>?", last_ok)
        config.var("PAUSED").write_text(json.dumps(report, indent=1), "utf-8")
        store.log("paused", run=run, documented_precision=doc_prec, canaries_failed=canary_bad)
        say(f"audit: PAUSED. Documented precision {doc_prec if doc_prec is None else round(doc_prec, 3)} (floor {config.DOCUMENTED_PRECISION_FLOOR}); canaries failed: {canary_bad or 'none'}. Output since run {last_ok} quarantined.")
    else:
        p = config.var("PAUSED")
        if p.exists(): p.unlink()
        store.log("audited", run=run, documented_precision=doc_prec)
        say(f"audit: passed. Documented precision {'n/a (no Documented gold yet)' if doc_prec is None else round(doc_prec, 3)} over {scored} gold item(s).")
    return report

def paused(): return config.var("PAUSED").exists()

def sample(k=20, seed=None):
    """A stratified blind sample of the latest labels for one-tap review: equal draws per label."""
    labels, _ = latest_labels(); rng = random.Random(seed); strata = defaultdict(list)
    for l in labels.values(): strata[l["label"] or "gap"].append(l)
    picks = []
    per = max(1, k // max(1, len(strata)))
    for lab, ls in strata.items(): picks += rng.sample(ls, min(per, len(ls)))
    rng.shuffle(picks)
    for l in picks: db.x("INSERT INTO samples(label_id, stratum, at) VALUES(?,?,?)", l["id"], l["label"] or "gap", store.now())
    # blind: the reviewer sees the claim and the page, not the engine's label
    return [dict(sample=r["id"], claim=l["text"], evidence=[dict(sha256=e["sha256"], page=e["page"], quote=e["quote"]) for e in json.loads(l["evidence"] or "[]")])
            for r, l in zip(db.q("SELECT id FROM samples ORDER BY id DESC LIMIT ?", len(picks))[::-1], picks)]

def verdict(sample_id, right: bool):
    db.x("UPDATE samples SET verdict=? WHERE id=?", "right" if right else "wrong", sample_id)
