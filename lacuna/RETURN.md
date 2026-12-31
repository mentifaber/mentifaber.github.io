# Lacuna: the return checklist (bible §12)

The bible asks Claude to return this before building. My plan was returned in a private Claude Doc on 31 Dec 2026.
This copy puts it on the visible record, answered against what is now built, with the evidence for each item.
Decisions are Anders's; design and the "why" are Idris's.

- [x] **I read the bible; the conflicts are listed, not silently resolved.**
  The 16-page game plan and the prototype never reached me. Anders ruled on 31 Dec that the bible is enough.
  Where Idris's trust-test copy named more parts than my claim files held (CIA drugging, city spraying, Havana and
  phone listening each name four), the claims were re-split to match his lines. That was drift, now flagged and fixed.

- [x] **Phase 1 is private and unlisted; the launch gate is understood.**
  The vault is at `/lacuna/`, `noindex, nofollow, noarchive`, disallowed in `robots.txt`, kept out of the sitemap
  and linked from no door. There is no announcement and no tester access. The quiet-door opening waits for
  Anders's go. The public `/crawler/` page explains the crawler without naming the vault.

- [x] **Materials.**
  - Charcoal stone from a CC0 photographic scan (Poly Haven, Rock Face 03), turned and mirrored per session and
    fitted once to the viewport, so it never tiles. Sparse procedural ash seams vary every visit.
  - Burnt paper from CC0 paper scans, with relief from the scans' own normals and a seeded burn per sheet
    (singed lip, scorch, ember, ash).
  - Manila folders with papers inside and a brass label holder.
  - Steel and brass from a CC0 metal scan.
  - Board strings are twine whose tension is the label: taut, sagging, frayed, or running into a black void.
  - Evidence: `lacuna/lab.html` (material lab), including the four stamps side by side for sign-off.

- [x] **Light.** The machine sweeps first; then the light is the user's, following finger, cursor or keyboard focus,
  and yields at once when grabbed. On the board it settles slowly onto the proving paper, never snapping.
  Reduced motion gives a still light that follows focus. Rendering pauses when the tab is hidden.

- [x] **Sound.** Optional, off by default, no autoplay, one brass switch. The stamp lands after the light settles;
  there is paper, a drawer, a lever detent and a room hum. These are modelled now. Anders chose recorded CC0 foley,
  which needs a source he can authorise (see Decisions).

- [x] **Sorting levers.** A brass handle in a steel slot with four detents: category, era, agency, evidence label.
  It can be dragged, clicked or moved with the keyboard. Papers re-pin, strings follow every frame, and voids stay
  voids. It is click-verified in `tests/ui/lacuna-board-ui.mjs` (desktop and phone) by click, arrow keys and
  drag-to-detent. `?frames` on a real device shows p50/p95 frame times.

- [x] **Claim x-ray, stamp, Show Me the Paper, prove-it and quiet modes, disagreement, strata, gap drawers.**
  - Per-part slips, with the rule, the search date and the confidence beside each stamp.
  - Show Me the Paper: the scanned page with the passage marked, both OCR readings' differences, the hashes and
    the custody chain.
  - A brass lever for quiet or prove-it.
  - A fault line for disputed parts.
  - Strata: what was heard, this copy, and the record.
  - Drawers: Gap Register, New Finds, Trust test.

- [x] **Analyst-bench shell.**
  - Local SHA-256 fingerprinting; nothing is uploaded.
  - Duplicates collapse with every provenance kept; conflicting copies link and never merge.
  - Date and authorship findings.
  - A hash-chained custody log.
  - Challenge a label (paper required); the engine ingests challenges and they are ruled on.
  - FOIA drafting behind its warning; never filed.

- [x] **Performance budget and how it is measured.**

  | Measure | Budget | Measured |
  |---|---|---|
  | JavaScript, gzipped | 150 KB | 42 KB |
  | Phone first viewport, throttled 4G | 2.5 s | 2.08 s |
  | PC first viewport | 1.5 s | 0.63 s |
  | Stone bake (software GL) | 400 ms phone / 200 ms PC | about 90 ms |
  | Board script per frame | (not budgeted) | about 0.5 ms |

  The first paint is already the stone. Textures are fetched once and cached. Rendering pauses offscreen.
  Real-device frame timings: `?frames` (owed, see Weak spots).

- [x] **Phase 2 engine.** Five planes, bulk and archives first, politeness enforced in code, OCR tiers 0–3 with
  two-engine agreement, models propose and rules decide, a gold set and canaries with the 95% Documented gate,
  and a gap register built from the paper itself. `lacuna/engine/README.md` and `SETUP.md`; 32 tests.

- [x] **Privacy and security.** The vault is local-only (`lacuna/engine/var`, git-ignored, on its own encrypted
  volume). There is no hosted crawling and no cloud AI; models run on localhost only. No private research is in
  any room or repo. Weaver is untouched and keeps GPU priority.

- [x] **Acceptance tests, with the evidence they produce.**
  - `tests/ui/lacuna-ui.mjs`: first viewport, honest slip, x-ray against the engine's labels, paper sheet,
    lever, sound, review fixes.
  - `tests/ui/lacuna-board-ui.mjs`: strings and proof status, proof on the string, lever, frame work, phone fit.
  - `tests/ui/lacuna-cabinet-ui.mjs`: every drawer, the bench, the FOIA gate, Idris's copy verbatim.
  - The engine suite.
  - All of these run in CI on every push.

- [x] **Risks and honest weak spots.**
  - The title's charcoal realism depends on the GPU light. The first paint now shows a stone preview and a pale
    cut until it lands.
  - Lever smoothness is measured only headless. Needed: `?frames` readings from Anders's phone and PC.
  - Most of the crawl needs Anders's machine; this sandbox reached only the National Security Archive.
  - Two Northwoods parts stay Gaps until a GPU vision-model reading settles them: a near-black scan, and an OCR
    disagreement on "provocation".
  - The gold set has 5 items. The target is about 200; Idris grows it and Anders reviews.

- [x] **Decisions Anders has made (31 Dec).**
  - The vault stays an unlisted page.
  - Sound: recorded CC0 foley.
  - The gold set: Idris grows it, Anders reviews it.
  - The crawler gets a public page.
  - The engine runs now, on the main PC first.
  - Models: Qwen3 8B and Mistral Small 3.1.
  - The bible is enough.

  Still open: a source for recorded foley (a Freesound API key, or a CC0 pack Anders downloads), and the
  quiet-door opening, which waits for his go.

## Design sign-off

Idris signed off the phone and design scope on 31 Dec 2026, after re-reviewing the live site at phone width. He
checked:
- Specimen 05: all four stamps and the gap tag. Disputed's crack bites only the frame. No evidence carries
  "searched · nothing found". The set reads without relying on colour.
- The board, lever, placeholder, proof sheet, footer and first paint.

FOIA, the crawl and uploads were outside his review. The quiet-door opening still waits for Anders's go.
