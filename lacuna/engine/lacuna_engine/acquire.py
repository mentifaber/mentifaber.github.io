"""Acquire (plane 2): polite fetchers and archive readers. Enforced in code, per the bible's politeness table:

  Robots & terms   obeyed; a prohibition removes the target and is logged, never worked around
  Rate             one request per 2-5 s per host (a longer Crawl-delay wins), one at a time; slower on 429/503, then stop
  Identity         an honest user-agent naming the project and a contact page
  Bulk preference  a source that offers bulk or an API is never live-crawled
  Cache-first      the vault first (never fetch the same address twice), then an existing web archive, then live
  Kill switch      var/STOP halts everything; a halted host or source is refused until Anders lifts it
Only hosts named in sources.json are ever contacted. No cookies, logins, forms or scripts; no access control bypassed.
"""
import json, time, urllib.parse, urllib.request, urllib.error, urllib.robotparser
from urllib.parse import urlsplit, quote
from . import config, db, store

class Refused(Exception):
    pass

class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Redirects are followed by hand, so every hop is checked against the allow-list and robots."""
    def redirect_request(self, *a, **k): return None

def stopped(): return config.var("STOP").exists()

def halt_host(host, note): db.x("INSERT INTO hosts(host, halted, note) VALUES(?,?,?) ON CONFLICT(host) DO UPDATE SET halted=excluded.halted, note=excluded.note", host, store.now(), note); store.log("halted", host=host, note=note)
def halt_source(sid, note): db.x("UPDATE sources SET halted=? WHERE id=?", store.now() + " " + note, sid); store.log("halted", source=sid, note=note)

class Fetcher:
    def __init__(self, sources=None, delay=None, sleep=time.sleep, clock=time.monotonic, opener=None, archives=True):
        self.sources = sources if sources is not None else config.sources()
        self.allowed = set()
        for s in self.sources["sources"]: self.allowed |= {h.lower() for h in s.get("hosts", [])}
        self.archive_hosts = {h.lower() for h in self.sources.get("archive_hosts", [])}
        self.allowed |= self.archive_hosts
        self.use_archives = archives
        self.delay = min(config.MAX_DELAY, max(config.MIN_DELAY, config.DELAY if delay is None else delay)) if delay != 0 else 0
        self.sleep, self.clock = sleep, clock
        self.opener = opener or urllib.request.build_opener(_NoRedirect)
        self.robots, self.last, self.count, self.host_delay = {}, {}, {}, {}
        for s in self.sources["sources"]:
            db.x("INSERT OR IGNORE INTO sources(id, custodian, layer, kind) VALUES(?,?,?,?)", s["id"], s["custodian"], s.get("layer", "live"), s.get("kind", "secondary"))

    def host_ok(self, host):
        """Exact names from sources.json; an entry starting with a dot allows that domain's own mirrors (e.g. .us.archive.org)."""
        return host in self.allowed or any(a.startswith(".") and host.endswith(a) for a in self.allowed)

    # ── the rules ──
    def _check_host(self, url):
        u = urlsplit(url)
        if u.scheme not in ("https", "http"): raise Refused(f"not a web address: {url}")
        host = u.netloc.lower()
        if not self.host_ok(host): raise Refused(f"{host} is not in the source list")
        h = db.one("SELECT halted, note FROM hosts WHERE host=?", host)
        if h and h["halted"]: raise Refused(f"{host} is halted ({h['note']}) until Anders lifts it")
        if self.count.get(host, 0) >= config.MAX_PER_HOST_PER_RUN: raise Refused(f"{host}: run limit reached")
        return u.scheme, host

    def _wait(self, host):
        if stopped(): raise Refused("kill switch: var/STOP exists")
        gap = max(self.delay, self.host_delay.get(host, 0))
        if host in self.last:
            left = gap - (self.clock() - self.last[host])
            if left > 0: self.sleep(left)
        self.last[host] = self.clock(); self.count[host] = self.count.get(host, 0) + 1

    def _open(self, url, accept="*/*"):
        req = urllib.request.Request(url, headers={"User-Agent": config.USER_AGENT, "Accept": accept})
        return self.opener.open(req, timeout=config.TIMEOUT)

    def robots_ok(self, url):
        """RFC 9309: follow up to five redirects; a missing file (4xx), or a redirect that lands on an ordinary web page
        rather than a robots file, means no rules; an unreachable or erroring robots.txt (5xx, network) means stay out."""
        scheme, host = self._check_host(url)
        if host not in self.robots:
            rp = urllib.robotparser.RobotFileParser(); state = "read"
            target = f"{scheme}://{host}/robots.txt"
            for _hop in range(6):
                self._wait(host)
                try:
                    with self._open(target, "text/plain") as r:
                        ctype = (r.headers.get("Content-Type") or "").lower()
                        body = r.read(512 * 1024).decode("utf-8", "replace")
                        if "html" in ctype and "user-agent" not in body.lower(): rp.allow_all = True; state = "none (a web page, not a robots file)"
                        else: rp.parse(body.splitlines())
                    break
                except urllib.error.HTTPError as e:
                    if 300 <= e.code < 400 and e.headers.get("Location"):
                        nxt = urllib.parse.urljoin(target, e.headers["Location"])
                        if not urlsplit(nxt).path.endswith("/robots.txt"):
                            rp.allow_all = True; state = "none (redirects to a web page, not a robots file)"; break
                        target = nxt; continue
                    if 400 <= e.code < 500: rp.allow_all = True; state = f"none ({e.code})"
                    else: rp.disallow_all = True; state = f"unreadable ({e.code}): staying out"
                    break
                except Exception as e:
                    rp.disallow_all = True; state = f"unreachable ({getattr(e, 'reason', e)}): staying out"; break
            else:
                rp.disallow_all = True; state = "too many redirects: staying out"
            self.robots[host] = rp; self.robots_state = getattr(self, "robots_state", {}); self.robots_state[host] = state
            store.log("robots", host=host, state=state)
            cd = None if (rp.allow_all or rp.disallow_all) else rp.crawl_delay(config.USER_AGENT)
            if cd: self.host_delay[host] = float(cd)
        return self.robots[host].can_fetch(config.USER_AGENT, url)

    def get(self, url, accept="*/*"):
        """One polite GET, following up to 5 redirects by hand. Returns (bytes, final_url, status, content_type, meta)."""
        for _hop in range(6):
            scheme, host = self._check_host(url)
            if not self.robots_ok(url):
                st = getattr(self, "robots_state", {}).get(host, "read")
                why = f"robots.txt {st}" if "staying out" in st else "robots.txt asks crawlers not to fetch it"
                store.log("refused", url=url, why=why); raise Refused(f"{why}: {url}")
            slow = 0
            while True:
                self._wait(host)
                try:
                    r = self._open(url, accept); break
                except urllib.error.HTTPError as e:
                    if 300 <= e.code < 400 and e.headers.get("Location"):
                        r = None; url = urllib.parse.urljoin(url, e.headers["Location"]); break
                    if e.code in (429, 503):
                        if slow >= config.SLOW_TRIES:
                            halt_host(host, f"kept answering {e.code}"); raise Refused(f"{host} kept answering {e.code}; stopped")
                        ra = e.headers.get("Retry-After"); wait = float(ra) if ra and ra.isdigit() else 30 * 2 ** slow
                        self.host_delay[host] = max(self.host_delay.get(host, 0), self.delay * 2); self.sleep(min(wait, 900)); slow += 1; continue
                    raise Refused(f"{url} answered {e.code}")
                except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
                    raise Refused(f"{url} could not be reached ({getattr(e, 'reason', e)})")
            if r is None: continue
            with r:
                ctype = (r.headers.get("Content-Type") or "").split(";")[0].strip().lower()
                size = int(r.headers.get("Content-Length") or 0)
                if size > config.MAX_BYTES: raise Refused(f"{size} bytes is over the cap")
                data = r.read(config.MAX_BYTES + 1)
                if len(data) > config.MAX_BYTES: raise Refused("over the size cap")
                return data, url, r.status, ctype, {"etag": r.headers.get("ETag"), "last_modified": r.headers.get("Last-Modified")}
        raise Refused("too many redirects")

    def _archived(self, url):
        """The closest existing web-archive capture of url, if the source list allows archives and one exists."""
        if not self.use_archives or "archive.org" not in self.archive_hosts or "web.archive.org" not in self.archive_hosts: return None
        if getattr(self, "_no_wayback", False): return None
        try:
            data, *_ = self.get(f"https://archive.org/wayback/available?url={quote(url, safe='')}", "application/json")
            snap = json.loads(data).get("archived_snapshots", {}).get("closest")
            if snap and snap.get("available") and str(snap.get("status")) == "200":
                ts = snap["timestamp"]; return f"https://web.archive.org/web/{ts}id_/{url}", ts
        except (Refused, ValueError, KeyError):
            return None
        return None

    def fetch(self, url, source):
        """Acquire one record. Cache-first: the vault (never fetch the same address twice), then an existing web-archive
        capture, then the source itself. For bulk/API sources "the source itself" is the bulk file or the API's own
        download link; their web pages are never crawled (discover refuses index pages for them)."""
        halted = db.one("SELECT halted FROM sources WHERE id=?", source["id"])
        if source.get("halted") or (halted and halted["halted"]): raise Refused(f"source {source['id']} is halted")
        seen = db.one("SELECT sha256 FROM sightings WHERE url=? ORDER BY id DESC LIMIT 1", url)
        if seen and store.have_bytes(seen["sha256"]): return seen["sha256"], "vault"
        host = urlsplit(url).netloc.lower()
        if source.get("archive_first", True):
            arch = self._archived(url)
            if arch:
                aurl, ts = arch
                try:
                    data, final, status, ctype, meta = self.get(aurl); self._typed(ctype)
                    return store.record(data, url=url, final_url=final, via=f"web-archive:{ts}", host=host, status=status, source=source, ctype=ctype, meta=meta), "archive"
                except Refused as e:
                    if "web.archive.org" in str(e): self._no_wayback = True   # the archive layer is out of reach this run
        data, final, status, ctype, meta = self.get(url); self._typed(ctype)
        return store.record(data, url=url, final_url=final, via="live" if source.get("layer", "live") == "live" else source["layer"],
                            host=urlsplit(final).netloc.lower(), status=status, source=source, ctype=ctype, meta=meta), "live" if source.get("layer", "live") == "live" else source["layer"]

    @staticmethod
    def _typed(ctype):
        if not any(ctype.startswith(t) for t in config.ALLOWED_TYPES): raise Refused(f"{ctype or 'unknown type'} is not a record type")

def run(fetcher=None, say=print, limit=None):
    f = fetcher or Fetcher(); by_id = {s["id"]: s for s in f.sources["sources"]}; got = 0
    for row in db.q("SELECT url, source FROM frontier WHERE state='new' ORDER BY found_at"):
        if limit and got >= limit: break
        src = by_id.get(row["source"])
        if not src: continue
        try:
            sha, how = f.fetch(row["url"], src); got += 1
            db.x("UPDATE frontier SET state='acquired', note=? WHERE url=?", f"{how} {sha[:12]}", row["url"]); say(f"  acquired ({how}) {sha[:12]}  {row['url']}")
        except Refused as e:
            db.x("UPDATE frontier SET state='refused', note=? WHERE url=?", str(e), row["url"]); say(f"  refused: {e}")
            if "kill switch" in str(e): break
    say(f"acquire: {got} record(s)"); return got
