// Pilotfish/List-It mood posts. The handler is kept separate so its per-user write/push limit is directly testable.
const FEELS = new Set(["happy", "sad", "hungry", "angry", "tired", "loving", "anxious", "sick", "bored", "hug", "stressed", "excited", "lonely", "silly", "nauseous", "achy", "emotional", "cozy"]);
const NEEDS = new Set(["water", "snack", "meal", "cold", "tea", "craving", "vitamins", "rub", "cuddle", "quiet", "nap", "bath", "chores", "callme", "comehome", "pickup", "temp", "company"]);
const REPLIES = new Set(["omw", "gotit", "soon", "love", "callsoon", "done"]);
const KINDS = new Set(["talk", "urgent", "reply", "kick"]);

export async function mood(req, env, app, deps) {
  const { LISTS, sessionRec, store, json, sendPush } = deps;
  if (!LISTS.has(app)) return json({ error: "not found" }, 404);
  const me = await sessionRec(req, env, app);
  if (!me) return json({ error: "signed out" }, 401);
  const s = store(env);
  if (req.method === "GET") return json({ moods: await s.getMoods(app), me: me.user });
  if (req.method === "POST") {
    let body;
    try { body = JSON.parse(await req.text()); } catch { return json({ error: "bad json" }, 400); }
    const kind = KINDS.has(body && body.kind) ? body.kind : "talk";
    const pickSet = (arr, set) => (Array.isArray(arr) ? arr : []).filter((m) => set.has(m)).slice(0, 8);
    const feel = pickSet(body.feel || body.moods, FEELS), need = pickSet(body.need, NEEDS);
    const reply = REPLIES.has(body.reply) ? body.reply : "", re = Number.isFinite(body.re) ? body.re : 0;
    const note = String(body.note || "").trim().slice(0, 1000);
    if (kind === "talk" && !feel.length && !need.length && !note) return json({ error: "empty" }, 400);
    if (kind === "reply" && !reply && !note) return json({ error: "empty" }, 400);
    const rateKey = kind === "urgent" ? "mood-urgent:" + app + ":" + me.user : "mood:" + app + ":" + me.user;
    const limit = kind === "urgent" ? 5 : 10;
    if (!(await s.hit(rateKey, limit, 10 * 60 * 1000))) {
      return json({ error: "Too many tries — wait a few minutes" }, 429, { "retry-after": "600" });
    }
    const list = await s.addMood(app, { kind, feel, need, reply, re, note, by: me.user, at: Date.now() });
    const v = await s.vapid();
    let sent = 0;
    for (const sub of await s.lsubs()) {
      if (sub.user === me.user) continue;
      const st = await sendPush(sub, v, kind === "urgent" ? "high" : "normal").catch(() => 0);
      if (st === 404 || st === 410) await s.dropLSub(sub.id); else if (st >= 200 && st < 300) sent++;
    }
    return json({ moods: list, sent });
  }
  return json({ error: "method" }, 405);
}
