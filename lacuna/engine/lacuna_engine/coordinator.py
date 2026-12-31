"""Coordinating the workers. Each plane is a role; a machine runs the roles it is given (bible 09):

  Machine 4  discover, acquire      the only machine that talks to the internet
  Machine 3  read-cpu, extract      CPU OCR, preprocessing, dedup, entity batches
  Main       read-gpu, adjudicate   GPU OCR/extraction (Weaver keeps priority)
  Machine 2  reason, map, audit     the library: vault, database, search
One-computer starter: `lacuna run` does every role in order on one machine. Scaling moves roles, never rewrites code.
Jobs live in the vault database, so a worker on another machine picks up where one stopped.
"""
import json, socket, time
from . import acquire, audit, db, discover, extract, intake, mapper, read, reason, store

ROLES = ("discover", "acquire", "read", "extract", "reason", "audit", "map")
EXTRA = ("intake",)  # questions from the site: pulled on its own loop (`lacuna intake --every 10`)

def enqueue(role, payload=None):
    db.x("INSERT INTO jobs(role, payload, at) VALUES(?,?,?)", role, json.dumps(payload or {}), store.now())

def _do(role, payload, fetcher, say):
    if role == "discover": return discover.run(fetcher, payload.get("only"), say)
    if role == "acquire": return acquire.run(fetcher, say, payload.get("limit"))
    if role == "read": return read.run(say)
    if role == "extract": return extract.run(say)
    if role == "reason": return reason.run(say)
    if role == "audit": return audit.measure(say)
    if role == "map": return mapper.export(say)
    if role == "intake": return intake.run(say, fetcher)
    raise ValueError(role)

def work(roles, say=print, once=False, fetcher=None):
    """Take queued jobs for these roles, one at a time, until the queue is empty (once) or forever."""
    me = socket.gethostname(); f = None
    while True:
        if acquire.stopped(): say("worker: kill switch set; stopping"); return
        j = db.one(f"SELECT * FROM jobs WHERE state='queued' AND role IN ({','.join('?' * len(roles))}) ORDER BY id LIMIT 1", *roles)
        if not j:
            if once: return
            time.sleep(20); continue
        if db.x("UPDATE jobs SET state='running', worker=? WHERE id=? AND state='queued'", me, j["id"]).rowcount != 1: continue
        if j["role"] in ("discover", "acquire") and f is None: f = fetcher or acquire.Fetcher()
        try:
            r = _do(j["role"], json.loads(j["payload"] or "{}"), f, say)
            db.x("UPDATE jobs SET state='done', done_at=?, note=? WHERE id=?", store.now(), str(r)[:200] if not isinstance(r, dict) else "ok", j["id"])
        except Exception as e:
            db.x("UPDATE jobs SET state='failed', done_at=?, note=? WHERE id=?", store.now(), str(e)[:500], j["id"]); say(f"worker: {j['role']} failed: {e}")

def run_all(say=print, fetcher=None, only=None):
    for role in ROLES: enqueue(role, {"only": only} if role == "discover" and only else None)
    work(ROLES, say, once=True, fetcher=fetcher)
