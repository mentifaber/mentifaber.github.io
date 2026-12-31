"""Settings. Every value here is a rule the engine keeps, not a suggestion (handoff bible, sections 07-09)."""
import json, os
from pathlib import Path

ENGINE = Path(__file__).resolve().parent.parent

def _var(): return Path(os.environ.get("LACUNA_VAR", ENGINE / "var"))
def export_path(): return Path(os.environ.get("LACUNA_EXPORT", ENGINE.parent / "data" / "vault.json"))

# Politeness (bible 07): honest user-agent naming the project and a contact page; 1 request per 2-5 s per host; one at a
# time; slower on 429/503, then stop; robots and terms obeyed; bulk/API first; cache (archives) before any live fetch.
USER_AGENT = os.environ.get("LACUNA_UA", "MentifaberRecords/0.1 (public-records research crawler; +https://mentifaber.org/crawler/)")
MIN_DELAY, MAX_DELAY = 2.0, 5.0
DELAY = float(os.environ.get("LACUNA_DELAY", 4.0))
MAX_PER_HOST_PER_RUN = 300
MAX_BYTES = 80 * 1024 * 1024
TIMEOUT = 60
SLOW_TRIES = 2               # on 429/503: wait (Retry-After or doubling), at most this many times, then stop the host
ALLOWED_TYPES = ("application/pdf", "text/html", "text/plain", "image/")

# Reading (bible 08).
OCR_DPI = 300
TIER1_AGREE = 0.85           # share of words two independent readings hold in the same order (OCR confusion classes allowed)
TIER1_MIN_CONF = 70.0
TIER2_MIN_CONF = 55.0

# Models (bible 08: "models propose, rules decide"). Two small local model families, served on this machine only
# (llama.cpp server or Ollama, OpenAI-compatible). Anything not on localhost is refused: no cloud AI.
MODELS = json.loads(os.environ.get("LACUNA_MODELS", json.dumps([
    {"name": "qwen3-8b", "family": "qwen", "url": "http://127.0.0.1:8081/v1"},
    {"name": "mistral-small-3.1", "family": "mistral", "url": "http://127.0.0.1:8082/v1"},
])))
VLM = json.loads(os.environ.get("LACUNA_VLM", json.dumps([
    {"name": "paddleocr-vl", "family": "paddle", "url": "http://127.0.0.1:8090/v1"},
    {"name": "qwen2.5-vl-7b", "family": "qwen-vl", "url": "http://127.0.0.1:8091/v1"},
])))

# Weaver keeps priority (bible 09): GPU work waits while one of these runs, or while var/YIELD exists.
YIELD_TO = ("weaver",)

# The gate (bible 08): Documented precision under 95% pauses that stage and quarantines recent output.
DOCUMENTED_PRECISION_FLOOR = 0.95

def sources():
    return json.loads((ENGINE / "sources.json").read_text("utf-8"))

def var(*parts):
    p = _var().joinpath(*parts); p.parent.mkdir(parents=True, exist_ok=True); return p
