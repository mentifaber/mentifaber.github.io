"""Local models only. Each model is an OpenAI-compatible server on this machine (llama.cpp `llama-server`, Ollama, or a
PaddleOCR-VL / Qwen-VL server). Any address that is not localhost is refused, so no page ever leaves the machine and
no cloud AI is used. A model that is not running is simply absent: the planes say so and carry on without it.
Model self-confidence is never used for anything.
"""
import base64, json, urllib.request
from urllib.parse import urlsplit
from . import config

LOCAL = {"127.0.0.1", "localhost", "::1", "[::1]"}

class NotLocal(Exception):
    pass

def _base(m):
    host = urlsplit(m["url"]).hostname or ""
    if host not in LOCAL: raise NotLocal(f"{m['name']} is at {host}: only models on this machine are allowed")
    return m["url"].rstrip("/")

def _post(url, body, timeout):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # never through a proxy: localhost only
    with opener.open(req, timeout=timeout) as r: return json.loads(r.read())

def available(m):
    try:
        base = _base(m)
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(base + "/models", timeout=2) as r: return r.status == 200
    except NotLocal: raise
    except Exception: return False

def chat(m, prompt, image_png=None, max_tokens=2048, timeout=600):
    content = [{"type": "text", "text": prompt}]
    if image_png is not None:
        content.append({"type": "image_url", "image_url": {"url": "data:image/png;base64," + base64.b64encode(image_png).decode()}})
    body = {"model": m["name"], "temperature": 0, "max_tokens": max_tokens,
            "messages": [{"role": "user", "content": content if image_png is not None else prompt}]}
    r = _post(_base(m) + "/chat/completions", body, timeout)
    return r["choices"][0]["message"]["content"]

def running(kind="text"):
    pool = config.MODELS if kind == "text" else config.VLM
    return [m for m in pool if available(m)]
