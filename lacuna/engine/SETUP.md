# Running the Lacuna engine on the main PC

One machine to start: your RTX 3070 PC. Weaver keeps priority, and Lacuna waits while it runs. Every step is a command you paste into a terminal. Windows comes first, with macOS and Linux after it.

## 1. Tools (once)

**Windows (PowerShell).** This uses [Scoop](https://scoop.sh); skip its first line if you already have it.

```powershell
irm get.scoop.sh | iex
scoop install git python tesseract poppler
```

**macOS:** `brew install python tesseract poppler`. **Linux:** `sudo apt install python3 tesseract-ocr poppler-utils`.

Then the second OCR engine (PP-OCR) and the image tools:

```sh
python -m pip install rapidocr_onnxruntime Pillow
```

Check the tools are there: `tesseract --version` and `pdftotext -v` should both print a version.

## 2. The vault, on its own encrypted drive

The engine keeps everything it fetches and reads in one folder: originals, readings, the custody log and labels. Keep that folder on an encrypted volume of its own, separate from Weaver and from your personal files (BitLocker on Windows, FileVault on macOS). Point the engine at it:

```powershell
setx LACUNA_VAR "D:\lacuna-vault"        # Windows: then open a new terminal
```

```sh
export LACUNA_VAR=/Volumes/lacuna-vault   # macOS / Linux: add to your shell profile
```

## 3. The two models: Qwen3 8B and Mistral Small 3.1, on this machine only

Install llama.cpp (`scoop install llama.cpp` on Windows, `brew install llama.cpp` on macOS). Then start both servers, each in its own terminal. The `-hf` option downloads the model the first time.

```sh
llama-server -hf Qwen/Qwen3-8B-GGUF:Q4_K_M --port 8081 -ngl 99 -c 8192
llama-server -hf bartowski/mistralai_Mistral-Small-3.1-24B-Instruct-2503-GGUF:Q4_K_M --port 8082 -ngl 14 -c 8192
```

Qwen3 8B fits entirely on the 3070's 8 GB. Mistral Small (24B) does not, so `-ngl 14` puts part of it on the GPU and runs the rest on the CPU. It's slow but fine for overnight batches. If memory runs short, lower `-ngl`.

Both models are Apache-2.0 and come from different families, so a disagreement between them means something. The engine refuses any model that isn't on this machine.

If you skip this step, the engine still runs. A rule-based extractor stands in, and the engine says so.

## 4. Run it

From the repository folder:

```sh
cd lacuna/engine
python -m lacuna_engine run          # every plane in order: discover, acquire, read, extract, reason, audit, map
python -m lacuna_engine status       # what the vault holds, the OCR tiers, anything waiting for a person
```

The first full run is slow on purpose: one request every 2–5 seconds per archive. Leave it overnight.

| Command | What it does |
|---|---|
| `python -m lacuna_engine stop` | Stops at the next request. `resume` carries on. |
| Create the file `YIELD` inside the vault folder | Gives the GPU back. Delete the file to continue. |
| `python -m lacuna_engine adjudicate` | Lists pages and spans waiting for your eyes. Crops are in `crops/`. |
| `python -m lacuna_engine verify` | Checks the custody chain and every original's fingerprint. |

## 5. Put the results in the vault page

`map` writes `lacuna/data/vault.json` and small images of the cited pages into the repository, and only if the audit gate passed. Those files hold public records only. To publish them:

```sh
git add lacuna/data && git commit -m "Lacuna: engine run" && git push
```

Or tell Claude and it will open the pull request. Nothing else in the vault folder ever goes into git.

## If something goes wrong

| Message | What to do |
|---|---|
| `audit: PAUSED` | Documented precision fell under 95% or a canary failed. Nothing is exported until it is fixed. The reason is in `PAUSED` in the vault folder. |
| `robots.txt … staying out` | The site's rules, or an unreadable robots file. This is by design. |
| `kept answering 503; stopped` | The archive is busy. The host is halted until `python -m lacuna_engine lift HOST`. |
