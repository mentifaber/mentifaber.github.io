"""Content-addressed immutable originals, and the chain of custody.

Every fetched file is kept once, named by its SHA-256, read-only. The same bytes at two addresses are one document seen
twice (two sightings), never two independent sources. The custody log is append-only; each entry carries the hash of
the one before, so an edit, deletion or reordering breaks the chain and verify() names the entry.
Originals are never opened in a desktop reader: only parsed by the read plane's sandboxed subprocesses.
"""
import hashlib, json, os, stat, time
from . import config, db

def now(): return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

def blob_path(sha256): return config.var("originals", sha256[:2], sha256)

def put(data: bytes):
    s256, s1 = hashlib.sha256(data).hexdigest(), hashlib.sha1(data).hexdigest()
    p = blob_path(s256); new = not p.exists()
    if new:
        p.write_bytes(data)
        try: os.chmod(p, stat.S_IRUSR | stat.S_IRGRP)
        except OSError: pass
    return s256, s1, new

def get(sha256) -> bytes:
    data = blob_path(sha256).read_bytes()
    if hashlib.sha256(data).hexdigest() != sha256: raise ValueError(f"original {sha256[:12]} no longer matches its fingerprint")
    return data

def have_bytes(sha256): return blob_path(sha256).exists()

def _canon(e): return json.dumps(e, sort_keys=True, separators=(",", ":"))

def log(action, **body):
    last = db.one("SELECT seq, hash FROM custody ORDER BY seq DESC LIMIT 1")
    seq, prev = (last["seq"] + 1, last["hash"]) if last else (0, "0" * 64)
    at = now(); b = _canon(body)
    h = hashlib.sha256(_canon(dict(seq=seq, at=at, action=action, body=b, prev=prev)).encode()).hexdigest()
    db.x("INSERT INTO custody(seq, at, action, body, prev, hash) VALUES(?,?,?,?,?,?)", seq, at, action, b, prev, h)
    return h

def verify():
    """(ok, problem): the chain is whole, and every acquired original still matches its fingerprint."""
    prev = "0" * 64
    for i, e in enumerate(db.q("SELECT * FROM custody ORDER BY seq")):
        if e["seq"] != i: return False, f"custody entry {i}: sequence broken"
        if e["prev"] != prev: return False, f"custody entry {i}: does not follow the entry before it"
        h = hashlib.sha256(_canon(dict(seq=e["seq"], at=e["at"], action=e["action"], body=e["body"], prev=e["prev"])).encode()).hexdigest()
        if h != e["hash"]: return False, f"custody entry {i}: altered after it was written"
        if e["action"] == "acquired":
            sha = json.loads(e["body"])["sha256"]
            try: get(sha)
            except FileNotFoundError: return False, f"custody entry {i}: original {sha[:12]} is missing"
            except ValueError as err: return False, f"custody entry {i}: {err}"
        prev = e["hash"]
    return True, None

def record(data, *, url, final_url, via, host, status, source, ctype, meta):
    """Keep the bytes, the document row, the sighting and the custody entry. Returns sha256."""
    s256, s1, new = put(data)
    db.x("INSERT OR IGNORE INTO documents(sha256, sha1, size, content_type, kind, first_seen) VALUES(?,?,?,?,?,?)",
         s256, s1, len(data), ctype, source.get("kind", "secondary"), now())
    if source.get("kind") == "primary": db.x("UPDATE documents SET kind='primary' WHERE sha256=?", s256)
    db.x("""INSERT INTO sightings(sha256, url, final_url, via, host, status, source, custodian, layer, fetched_at, etag, last_modified)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""", s256, url, final_url, via, host, status, source["id"], source["custodian"],
         source.get("layer", "live"), now(), meta.get("etag"), meta.get("last_modified"))
    log("acquired", sha256=s256, sha1=s1, size=len(data), url=url, final_url=final_url, via=via, source=source["id"], duplicate=not new)
    return s256

def custodians(sha256): return [r["custodian"] for r in db.q("SELECT DISTINCT custodian FROM sightings WHERE sha256=?", sha256)]
def urls(sha256): return [r["url"] for r in db.q("SELECT DISTINCT url FROM sightings WHERE sha256=? ORDER BY id", sha256)]
