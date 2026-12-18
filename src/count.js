// Privacy-safe, daily usage counters. Visitor IPs are used only by this isolate's short-lived throttle;
// they never leave this module and are never sent to the Store Durable Object.
const ACTIONS = new Set([
  "autofaber:answer",
  "frontdoor:chat",
  "incase:card-made",
  "care:circle-made",
  "checkin:set",
  "letters:sealed",
]);
const WINDOW = 60_000, MAX_PER_WINDOW = 30;
const attempts = new Map();
const pending = new Map();
let flushScheduled = false;

function allowed(req) {
  const ip = (req.headers.get("cf-connecting-ip") || "unknown").slice(0, 45);
  const now = Date.now(), bucket = Math.floor(now / WINDOW), key = ip + ":" + bucket;
  // Bound isolate memory even if many distinct addresses arrive in one window.
  if (attempts.size > 2000) for (const k of attempts.keys()) if (+k.slice(k.lastIndexOf(":") + 1) < bucket) attempts.delete(k);
  const n = (attempts.get(key) || 0) + 1;
  attempts.set(key, n);
  return n <= MAX_PER_WINDOW;
}

function queue(app, action, day, ctx, deps, env) {
  const key = day + ":" + app + ":" + action;
  pending.set(key, (pending.get(key) || 0) + 1);
  if (flushScheduled) return;
  flushScheduled = true;
  const flush = async () => {
    const batch = [...pending].map(([k, n]) => {
      const [date, a, act] = k.split(":");
      return { day: date, app: a, action: act, count: n };
    });
    pending.clear();
    flushScheduled = false;
    if (batch.length) await deps.store(env).addCounts(batch);
  };
  const work = new Promise((resolve) => setTimeout(resolve, 1000)).then(flush).catch(() => {
    // Counting is deliberately best-effort: a failed flush never affects the app action.
    pending.clear();
    flushScheduled = false;
  });
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(work);
  else return work;
}

export async function usageCount(req, env, ctx, deps) {
  if (req.method === "GET") {
    if (!(await deps.session(req, env, "vigil"))) return deps.json({ error: "owner only" }, 401);
    const raw = new URL(req.url).searchParams.get("days");
    const days = raw == null ? 28 : Number(raw);
    if (!Number.isInteger(days) || days < 1 || days > 90) return deps.json({ error: "days must be an integer from 1 to 90" }, 400);
    const counts = await deps.store(env).getCounts(days);
    return deps.json({ days, counts });
  }
  if (req.method !== "POST") return deps.json({ error: "method not allowed" }, 405);
  let body;
  try { body = await req.json(); } catch { return deps.json({ error: "bad json" }, 400); }
  const app = typeof body?.app === "string" ? body.app : "";
  const action = typeof body?.action === "string" ? body.action : "";
  if (!ACTIONS.has(app + ":" + action)) return deps.json({ error: "unknown app/action" }, 400);
  if (!allowed(req)) return deps.json({ error: "too many requests" }, 429, { "retry-after": "60" });
  const day = new Date().toISOString().slice(0, 10);
  const work = queue(app, action, day, ctx, deps, env);
  if (work) await work;
  return deps.json({ ok: true }, 202);
}
