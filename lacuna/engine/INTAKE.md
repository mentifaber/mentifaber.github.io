# Lacuna intake: the contract between the site and the engine

People feed claims into the vault at `/lacuna/`. When the engine hasn't searched a claim yet, the slip offers to send it to the crawler. The question waits in a queue on the site's Worker, and the engine on Anders's machine pulls it. The machine is never reachable from the internet.

Bible line this protects: strangers must never drive the crawler. A question becomes search words for the engine's fixed list of archives, never an address. Every run is capped.

| Part | Lane | Status |
|---|---|---|
| Vault (`lacuna/xray.js`) | Claude | Built: send, poll, open the answer |
| Engine (`lacuna_engine/intake.py`) | Claude | Built: pull, check, split, search, label, gate, report |
| Worker endpoints below | GPT | To build |
| The engine's token and its scheduled run on Anders's PC | Anders's OK | Pending |

## Endpoints (under `/api/lacuna/`)

### `POST /api/lacuna/ask`
Public; called by the vault.

**Request:** `{"claim": "…"}`. Claim text only.

**Responses:**

| Status | Body | When |
|---|---|---|
| `202` | `{"ticket": "<opaque id>", "state": "queued"}` | Accepted |
| `400` | `{"note": "<why, in plain words>"}` | The claim fails the rules below |
| `429` | `{"note": "…"}` | A cap is reached |

**Rules (enforced again by the engine):**
- 12 to 400 characters.
- No links or domain names, no email addresses, no phone numbers.
- Nothing aimed at a private person (for example "my neighbour", "home address").

**Caps:**
- Per asker, a few a day. Use a salted daily hash of the connection, not the IP; store no IP.
- Per site, about 200 a day.

**Storage:** keep `{ticket, claim, created, state, note, claim_id, result}`. A repeated identical claim can return the existing ticket.

### `GET /api/lacuna/ask/:ticket`
Public.

**Response:**
`{"state": "queued" | "searching" | "done" | "held" | "refused" | "failed", "note"?, "claim_id"?, "result"?}`

`result` is present only when `state` is `done`. It is the engine's per-claim export: `{claims, documents, gaps, custody, audit, built}`, the same shape as `lacuna/data/vault.json`. Cited page images are inlined as small `data:image/webp` URLs, up to about 70 KB each and 3 per document.

### `GET /api/lacuna/queue?limit=N`
Engine only: `Authorization: Bearer <LACUNA_ENGINE_TOKEN>`.

**Response:** the oldest queued items, `[{"ticket", "claim", "created"}]`, at most `limit` (the engine asks for 5 or fewer). Mark each one `searching` as it is handed out, so a second puller doesn't take it.

### `POST /api/lacuna/queue/:ticket`
Engine only, same bearer token.

**Request:** `{"state": "done" | "held" | "refused" | "failed", "note"?, "claim_id"?, "result"?}`

Store it. A `done` result can be up to about 1 MB.

## Security notes for the Worker
- **The token** is a Worker secret (`LACUNA_ENGINE_TOKEN`). The same value goes into the engine machine's environment as `LACUNA_INTAKE_TOKEN`. It is never in the repo.
- **Treat everything as untrusted:** claim text, notes, and every field of `result`. The vault escapes all of it before display.
- **Retention:** keep tickets 30 days, then drop the claim text. Log nothing that identifies an asker.

## Running it on the engine machine
```sh
set LACUNA_INTAKE_TOKEN=…              # once the Worker secret exists
python -m lacuna_engine intake --every 10
```
This checks the queue every 10 minutes. At most 5 questions are taken per run and 40 per day; set `LACUNA_INTAKE_PER_RUN` and `LACUNA_INTAKE_PER_DAY` to change that. `python -m lacuna_engine stop` halts it.
