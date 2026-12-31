"""lacuna: the engine's command line.

  python -m lacuna_engine run [--only SOURCE ...]   every plane in order (one-computer starter)
  python -m lacuna_engine discover|acquire|read|extract|reason|audit|map
  python -m lacuna_engine worker --roles acquire,discover    a long-running worker for some roles (multi-machine)
  python -m lacuna_engine status                     what the vault holds, what is queued, the gate
  python -m lacuna_engine search "words"             full-text search over every reading (a finding aid)
  python -m lacuna_engine stop | resume              the global kill switch
  python -m lacuna_engine halt HOST|SOURCE "why"     stop one host or source (an owner complaint) until Anders lifts it
  python -m lacuna_engine lift HOST|SOURCE
  python -m lacuna_engine verify                     check the chain of custody and every original's fingerprint
  python -m lacuna_engine adjudicate                 list open adjudications (spans blocked on disagreement)
  python -m lacuna_engine sample [K] / verdict ID right|wrong     blind audit samples
  python -m lacuna_engine intake [--every MIN]       pull claims people asked on the site, search, label, report back (loop with --every)
  python -m lacuna_engine challenges FILE            take in challenges saved from the analyst bench (lacuna-challenges.json)
  python -m lacuna_engine rule ID upheld|rejected "why"     rule on a challenge; it stays in the record either way
"""
import argparse, json, sys
from . import acquire, audit, config, coordinator, db, mapper, read, reason, store, extract, discover, intake

def main(argv=None):
    ap = argparse.ArgumentParser(prog="lacuna", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd"); ap.add_argument("args", nargs="*"); ap.add_argument("--only", nargs="*"); ap.add_argument("--roles"); ap.add_argument("--every", type=float)
    a = ap.parse_args(argv)
    c = a.cmd
    if c == "run": coordinator.run_all(only=a.only)
    elif c in coordinator.ROLES: coordinator.enqueue(c, {"only": a.only} if a.only else None); coordinator.work([c], once=True)
    elif c == "intake":
        import time
        from . import intake
        while True:
            if acquire.stopped(): print("intake: kill switch set; stopping"); break
            intake.run()
            if not a.every: break
            time.sleep(a.every * 60)
    elif c == "worker": coordinator.work((a.roles or ",".join(coordinator.ROLES)).split(","))
    elif c == "status":
        print(json.dumps(dict(
            documents=db.one("SELECT COUNT(*) c FROM documents")["c"], pages=db.one("SELECT COUNT(*) c FROM pages")["c"],
            tiers={str(r["tier"]): r["c"] for r in db.q("SELECT tier, COUNT(*) c FROM pages GROUP BY tier")},
            frontier={r["state"]: r["c"] for r in db.q("SELECT state, COUNT(*) c FROM frontier GROUP BY state")},
            jobs={r["state"]: r["c"] for r in db.q("SELECT state, COUNT(*) c FROM jobs GROUP BY state")},
            open_adjudications=db.one("SELECT COUNT(*) c FROM adjudications WHERE state='open'")["c"],
            gaps=db.one("SELECT COUNT(*) c FROM gaps")["c"], paused=audit.paused(), stopped=acquire.stopped(),
            custody=store.verify()), indent=1))
    elif c == "search": [print(f"{r['sha256'][:12]} p{r['page']}: {r['snippet']}") for r in mapper.search(" ".join(a.args))]
    elif c == "stop": config.var("STOP").write_text(store.now(), "utf-8"); store.log("stop"); print("stopped")
    elif c == "resume":
        p = config.var("STOP")
        if p.exists(): p.unlink()
        store.log("resume"); print("resumed")
    elif c == "halt":
        t, why = a.args[0], " ".join(a.args[1:]) or "halted by hand"
        (acquire.halt_source if db.one("SELECT 1 FROM sources WHERE id=?", t) else acquire.halt_host)(t, why); print(f"halted {t}")
    elif c == "lift":
        t = a.args[0]; db.x("UPDATE sources SET halted=NULL WHERE id=?", t); db.x("UPDATE hosts SET halted=NULL WHERE host=?", t); store.log("lifted", target=t); print(f"lifted {t}")
    elif c == "verify": ok, p = store.verify(); print("custody: whole" if ok else f"custody: BROKEN, {p}"); sys.exit(0 if ok else 1)
    elif c == "adjudicate":
        for r in db.q("SELECT id, sha256, n, span, reason FROM adjudications WHERE state='open'"): print(f"#{r['id']} {r['sha256'][:12]} p{r['n']}: {r['reason']}  {r['span'] or ''}")
    elif c == "sample": print(json.dumps(audit.sample(int(a.args[0]) if a.args else 20), indent=1))
    elif c == "verdict": audit.verdict(int(a.args[0]), a.args[1] == "right"); print("noted")
    elif c == "challenges":
        n = 0
        for ch in json.load(open(a.args[0], encoding="utf-8"))["challenges"]:
            if not (ch.get("subclaim") and ch.get("paper") and ch.get("argument")): continue   # no paper, no challenge
            cur = db.x("INSERT OR IGNORE INTO challenges(subclaim, paper, argument, filed_at) VALUES(?,?,?,?)", ch["subclaim"], ch["paper"], ch["argument"], ch.get("at") or store.now())
            if cur.rowcount: n += 1; store.log("challenged", subclaim=ch["subclaim"], paper=ch["paper"])
        print(f"{n} challenge(s) taken in")
    elif c == "rule":
        cid, outcome, why = int(a.args[0]), a.args[1], " ".join(a.args[2:])
        if outcome not in ("upheld", "rejected"): ap.error("outcome is upheld or rejected")
        db.x("UPDATE challenges SET outcome=?, ruling=?, ruled_at=? WHERE id=?", outcome, why, store.now(), cid); store.log("ruled", challenge=cid, outcome=outcome); print(f"challenge {cid}: {outcome}")
    else: ap.error(f"unknown command {c}")

if __name__ == "__main__": main()
