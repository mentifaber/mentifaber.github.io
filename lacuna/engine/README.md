# Lacuna engine

The private crawler behind the vault: *crawl the record, label the claim, map what's missing.* It runs on your own
machines, never on a hosted service. Its working state (`engine/var/`: originals, readings, custody, labels) is
git-ignored and never leaves the machine. The only thing it writes into the site is `lacuna/data/vault.json` plus small
page images of the public records it cites, and only after the audit gate passes.

## The five planes (bible §07)

| Plane | Module | What it does |
|---|---|---|
| 1 Discover | `discover.py` | Builds the frontier from the source pack: seed lists, bulk lists, archive APIs, and (last) one-level reading-room pages. Every search is recorded: what, where, when, how much, and what that layer cannot see. |
| 2 Acquire | `acquire.py`, `store.py` | Polite fetching (below). Immutable, content-addressed originals (SHA-256, plus SHA-1 for archive cross-checks). The same bytes at two addresses are one document with two sightings, never two sources. Append-only, hash-chained custody log. |
| 3 Read | `read.py`, `models.py` | OCR tiers 0–3. Every reading is kept with its engine, confidence and word boxes. |
| 4 Reason | `extract.py`, `reason.py` | Models propose, rules decide. Two local model families extract independently. Spans are verified against the page, and load-bearing disagreements are blocked for adjudication. Deterministic label rules. |
| 5 Map | `mapper.py` | Claim graph (supports, contradicts, cites, redacts, funds, employs, supersedes, each page-cited), gap register work orders, full-text search, and the gated export. |
| Gate | `audit.py` | Gold set, canaries, precision per label, layer and OCR tier. Documented precision under 95% pauses the run, quarantines output and blocks export. Blind stratified samples for one-tap review. |
| Workers | `coordinator.py` | Roles per machine, with jobs in the vault database. The one-computer starter runs everything in order. |

## Politeness, enforced in code

- **Robots.** robots.txt is obeyed. A missing one means no rules. An unreadable one means the crawler stays out.
- **Rate.** One request every 2–5 s per host, one at a time. A longer `Crawl-delay` wins. On 429/503 the crawler slows down, then stops and halts that host.
- **User-agent.** `MentifaberRecords/0.1 (public-records research crawler; +https://mentifaber.org/crawler/)`. The public page explains the crawler without naming the vault, and says how to stop it.
- **Cache first.** The vault comes first (no address is fetched twice), then a Wayback capture, then the source itself. Bulk/API sources are never page-crawled.
- **Only listed hosts.** Only hosts named in `sources.json` are contacted. There are no logins, cookies, forms or scripts.
- **Kill switches.** `stop` / `resume` is global. `halt HOST|SOURCE "why"` covers an owner complaint until you `lift` it.

## Reading tiers

| Tier | Engine | Kept when |
|---|---|---|
| 0 | The file's own text layer | It passes the "not garbage" check |
| 1 | Tesseract + PP-OCR (RapidOCR): two independent readings | ≥85% of words agree in order (OCR confusion classes allowed), both conf ≥70 |
| 2 | PaddleOCR-VL-class local server on the GPU; without one, both engines re-read a cleaned scan | They agree |
| 3 | A second VLM reading, plus a crop for a person (`var/crops/`, `adjudicate`) | A person rules |

Documented needs agreement at the span level too. Every name, date, number, negation and program code in the quote must read identically in both readings, and every word the claim rests on must agree up to OCR confusions. The differences that remain are shown verbatim beside the quote.

## The label rules

These are given in full at the top of `reason.py`, in this order:

1. **Gap.** One of these holds:
   - the claim was not searched;
   - the only paper is unreadable;
   - the span is blocked awaiting a ruling;
   - the search was incomplete because some pages are unread;
   - it rests on a ghost citation.
2. **Disputed.** A primary source contradicts the claim.
3. **Documented.** A primary record states it, page-cited and OCR-agreed. An act must be reported as done.
4. **Proposed.** The paper shows intent, a plan or funding, or only secondary sources say it.
5. **No evidence.** The named layers were searched on named dates, completely, and nothing was found. Never "disproven".

Confidence sits secondary beside the stamp. It is computed from six visible factors:

- scan/OCR quality
- provenance
- independence
- agreement
- completeness
- extraction certainty

It is given in steps of 10, as a range when the factors conflict, and as "insufficient paper to score" when the paper is thin.

## Running it

```sh
# one machine, everything in order
python3 -m lacuna_engine run
python3 -m lacuna_engine run --only nsarchive-ebb-northwoods   # one source

# several machines (bible §09): point LACUNA_VAR at the shared vault, give each machine its roles
python3 -m lacuna_engine worker --roles discover,acquire      # Machine 4, the only one online
python3 -m lacuna_engine worker --roles read,extract          # Machines 3 and Main (GPU)
python3 -m lacuna_engine worker --roles reason,audit,map      # Machine 2, the library

python3 -m lacuna_engine status | verify | search "boatload" | adjudicate | sample 20 | verdict 7 right
python3 -m lacuna_engine stop        # everything halts at the next request
```

Requires Python 3.10+ and poppler and Tesseract on PATH. For the second independent reading:
`pip install rapidocr_onnxruntime Pillow`.

For the models, start two different families on localhost (OpenAI-compatible): for example `llama-server` with Qwen3 8B on
:8081 and Mistral Small 3.1 on :8082. Optionally run a PaddleOCR-VL server on :8090 and Qwen2.5-VL on :8091. Override the
addresses with `LACUNA_MODELS` / `LACUNA_VLM`. Anything not on localhost is refused, so there is no cloud AI. With no
models running, a deterministic rule extractor stands in and says so.

While Weaver runs (or while `var/YIELD` exists), GPU work waits.

**Security.** Keep `var/` on an encrypted volume of its own, separate from Weaver's and from personal files, with its
keys kept offline. Back it up 3-2-1 and test the restore. Originals are stored read-only and are only ever parsed by
subprocesses with time limits; never open them in a desktop reader.

**Tests.** `python3 -m unittest discover -s lacuna/engine/tests` covers custody, dedup, politeness against a local
server, every label rule, OCR agreement, the gate, local-only models and the licence manifest.
