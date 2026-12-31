"""Discover (plane 1): build a frontier of record addresses, mostly without touching live sites.

Source layers, in the bible's order of preference: bulk download → official API → existing web archive → polite live
crawl. Each source in sources.json names its layer and discovery kind:
  urls          a fixed seed list (the cheapest: no requests at all)
  bulk_list     a published file listing (CSV/JSON/text of URLs) from the custodian
  archive_org   the Internet Archive's search API: items matching `query`, then their PDF files
  index_page    a reading-room listing page; links matching `link_pattern` (one level, no wandering) — the live layer
Every search is written to the `searches` table: what was searched, where, when, how much it found, and what that layer
cannot see. "No result in this reading room" is recorded as exactly that, never as "does not exist".
"""
import json, re
from html.parser import HTMLParser
from urllib.parse import urljoin, quote
from . import config, db, store
from .acquire import Refused

class _Links(HTMLParser):
    def __init__(self): super().__init__(); self.links = []
    def handle_starttag(self, tag, attrs):
        if tag == "a":
            h = dict(attrs).get("href")
            if h: self.links.append(h)

def candidates(source, fetcher):
    kind = source["discover"]
    if kind == "urls":
        yield from source["urls"]
    elif kind == "bulk_list":
        data, *_ = fetcher.get(source["list_url"])
        for u in re.findall(r"https?://[^\s\"',<>]+", data.decode("utf-8", "replace")):
            if re.search(source.get("link_pattern", "."), u): yield u
    elif kind == "archive_org":
        rows = int(source.get("rows", 25))
        data, *_ = fetcher.get(f"https://archive.org/advancedsearch.php?q={quote(source['query'])}&fl[]=identifier&rows={rows}&output=json", "application/json")
        for d in json.loads(data)["response"]["docs"]:
            meta, *_ = fetcher.get(f"https://archive.org/metadata/{quote(d['identifier'])}", "application/json")
            for f in json.loads(meta).get("files", []):
                n = f.get("name", "")
                # lending-library copies are DRM-locked ("_encrypted.pdf"): meant for borrowed access, so never taken
                if n.lower().endswith(".pdf") and not n.lower().endswith(("_text.pdf", "_encrypted.pdf")):
                    yield f"https://archive.org/download/{quote(d['identifier'])}/{quote(n)}"
    elif kind == "index_page":
        if source.get("bulk") or source.get("api"): raise Refused(f"{source['id']} offers bulk/API access; its pages are not live-crawled")
        pat = re.compile(source["link_pattern"]); seen = set()
        for page in source["index_urls"]:
            data, final, *_ = fetcher.get(page, "text/html")
            p = _Links(); p.feed(data.decode("utf-8", "replace"))
            for h in p.links:
                u = urljoin(final, h).split("#")[0]
                if pat.search(u) and u not in seen: seen.add(u); yield u
    else:
        raise ValueError(f"unknown discovery kind {kind!r} in source {source['id']}")

def run(fetcher, only=None, say=print):
    added = 0
    for src in fetcher.sources["sources"]:
        if only and src["id"] not in only: continue
        found, note = 0, None
        try:
            for u in candidates(src, fetcher):
                found += 1
                if db.x("INSERT OR IGNORE INTO frontier(url, source, found_at) VALUES(?,?,?)", u, src["id"], store.now()).rowcount: added += 1
        except (Refused, ValueError, KeyError, json.JSONDecodeError) as e:
            note = str(e); say(f"  discover {src['id']}: {e}")
        db.x("INSERT INTO searches(source, layer, query, at, found, cannot_see) VALUES(?,?,?,?,?,?)", src["id"], src.get("layer", "live"),
             src.get("query") or src.get("discover"), store.now(), found, "; ".join(x for x in (src.get("cannot_see"), note and "error: " + note) if x))
    say(f"discover: {added} new candidate(s)"); return added
