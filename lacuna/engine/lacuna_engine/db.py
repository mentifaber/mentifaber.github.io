"""The vault's structured store: SQLite at one-machine scale (the schema maps 1:1 to a PostgreSQL-class store when the
library moves to Machine 2). Originals live outside it, content-addressed (store.py). Nothing here is ever deleted:
readings, extractions and labels are added, superseded, or quarantined, so an old answer can always be traced.
"""
import sqlite3
from . import config

SCHEMA = """
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY, custodian TEXT, layer TEXT, kind TEXT, halted TEXT);
CREATE TABLE IF NOT EXISTS hosts(host TEXT PRIMARY KEY, halted TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS searches(id INTEGER PRIMARY KEY, source TEXT, layer TEXT, query TEXT, at TEXT, found INTEGER, cannot_see TEXT);
CREATE TABLE IF NOT EXISTS frontier(url TEXT PRIMARY KEY, source TEXT, found_at TEXT, state TEXT DEFAULT 'new', note TEXT);
CREATE TABLE IF NOT EXISTS documents(sha256 TEXT PRIMARY KEY, sha1 TEXT, size INTEGER, content_type TEXT, kind TEXT, title TEXT, first_seen TEXT);
CREATE TABLE IF NOT EXISTS sightings(id INTEGER PRIMARY KEY, sha256 TEXT, url TEXT, final_url TEXT, via TEXT, host TEXT, status INTEGER,
  source TEXT, custodian TEXT, layer TEXT, fetched_at TEXT, etag TEXT, last_modified TEXT);
CREATE TABLE IF NOT EXISTS custody(seq INTEGER PRIMARY KEY, at TEXT, action TEXT, body TEXT, prev TEXT, hash TEXT);
CREATE TABLE IF NOT EXISTS pages(sha256 TEXT, n INTEGER, tier INTEGER, agreed INTEGER, best_reading INTEGER, needs_eyes INTEGER DEFAULT 0, PRIMARY KEY(sha256, n));
CREATE TABLE IF NOT EXISTS readings(id INTEGER PRIMARY KEY, sha256 TEXT, n INTEGER, engine TEXT, family TEXT, tier INTEGER, conf REAL, text TEXT, boxes TEXT, at TEXT);
CREATE VIRTUAL TABLE IF NOT EXISTS page_text USING fts5(sha256 UNINDEXED, n UNINDEXED, text);
CREATE TABLE IF NOT EXISTS extractions(id INTEGER PRIMARY KEY, sha256 TEXT, n INTEGER, model TEXT, family TEXT, kind TEXT, value TEXT, span TEXT,
  verified INTEGER, blocked INTEGER DEFAULT 0, at TEXT);
CREATE TABLE IF NOT EXISTS adjudications(id INTEGER PRIMARY KEY, sha256 TEXT, n INTEGER, span TEXT, reason TEXT, readings TEXT, state TEXT DEFAULT 'open', verdict TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS entities(id INTEGER PRIMARY KEY, kind TEXT, name TEXT, UNIQUE(kind, name));
CREATE TABLE IF NOT EXISTS mentions(entity INTEGER, sha256 TEXT, n INTEGER, span TEXT);
CREATE TABLE IF NOT EXISTS merges(id INTEGER PRIMARY KEY, a INTEGER, b INTEGER, score REAL, evidence TEXT, undone INTEGER DEFAULT 0, at TEXT);
CREATE TABLE IF NOT EXISTS labels(id INTEGER PRIMARY KEY, subclaim TEXT, claim TEXT, text TEXT, label TEXT, rule TEXT, why TEXT, evidence TEXT,
  confidence TEXT, searched TEXT, at TEXT, run INTEGER, quarantined INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS edges(id INTEGER PRIMARY KEY, src TEXT, dst TEXT, kind TEXT, sha256 TEXT, n INTEGER, span TEXT, run INTEGER);
CREATE TABLE IF NOT EXISTS gaps(id TEXT PRIMARY KEY, kind TEXT, record TEXT, custodian TEXT, date_range TEXT, state TEXT, where_searched TEXT,
  would_close TEXT, cited_in TEXT, claim TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS audits(id INTEGER PRIMARY KEY, at TEXT, run INTEGER, report TEXT, paused INTEGER);
CREATE TABLE IF NOT EXISTS samples(id INTEGER PRIMARY KEY, label_id INTEGER, stratum TEXT, verdict TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY, role TEXT, payload TEXT, state TEXT DEFAULT 'queued', worker TEXT, at TEXT, done_at TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, at TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS challenges(id INTEGER PRIMARY KEY, subclaim TEXT, paper TEXT, argument TEXT, filed_at TEXT, outcome TEXT DEFAULT 'open', ruling TEXT, ruled_at TEXT, UNIQUE(subclaim, paper, argument));
"""

_conn = None
def conn():
    global _conn
    if _conn is None:
        _conn = sqlite3.connect(str(config.var("vault.sqlite")), isolation_level=None, timeout=60)
        _conn.row_factory = sqlite3.Row
        _conn.executescript(SCHEMA)
    return _conn

def reset():
    """Tests only: drop the connection so a new LACUNA_VAR takes effect."""
    global _conn
    if _conn is not None: _conn.close()
    _conn = None

def q(sql, *args): return conn().execute(sql, args).fetchall()
def one(sql, *args): r = conn().execute(sql, args).fetchone(); return r
def x(sql, *args): return conn().execute(sql, args)
