// Lacuna intake: public claim tickets and the private engine queue.
const DAY = 86400000, RETENTION = 30 * DAY, REQUEUE = 2 * 60 * 60 * 1000, MAX_RESULT = 1024 * 1024;
const STATES = new Set(["done", "held", "refused", "failed"]);
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const digest = async s => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const random = (n = 24) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return hex(b); };
const reply = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });
const clean = (v, n) => typeof v === "string" ? v.trim().slice(0, n) : "";
const day = t => new Date(t).toISOString().slice(0, 10);
function validClaim(s) {
  if (s.length < 12 || s.length > 400) return "Write a claim between 12 and 400 characters.";
  if (/(?:https?:\/\/|www\.)|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\b/i.test(s)) return "Please remove links and domain names.";
  if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(s)) return "Please remove email addresses.";
  if (/(?:\+?\d[\d\s().-]{7,}\d)/.test(s)) return "Please remove phone numbers.";
  if (/\b(?:my neighbour|my neighbor|my coworker|my colleague|my ex|my boss|my teacher|my doctor|my landlord|home address|private address|phone number of|personal details of|track down|identify this person|find (?:this|that|a) person|where does .* live|where .* live)\b/i.test(s)) return "Please ask about a public claim, not a private person.";
  return "";
}
async function readBody(req, max) {
  const len = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(len) && len > max) return null;
  if (!req.body) return undefined;
  const reader = req.body.getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > max) { await reader.cancel(); return null; }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return undefined; }
}
async function cas(st, key, make) {
  for (let i = 0; i < 8; i++) {
    const cur = await st.kvGet(key), version = cur && Number.isInteger(cur.v) ? cur.v : 0;
    const next = await make(cur);
    const r = await st.kvCas(key, version, { ...next, v: version + 1 });
    if (r.ok) return { ok: true, value: { ...next, v: version + 1 } };
  }
  return { ok: false };
}
async function appendIndex(st, key, value) {
  return cas(st, key, cur => ({ ids: [...new Set([...(cur?.ids || []), value])] }));
}
async function expire(st) {
  const now = Date.now(), hour = Math.floor(now / 3600000), key = "lacuna:expiry-hour";
  const cur = await st.kvGet(key);
  if (cur && cur.hour >= hour) return;
  const lock = await st.kvCas(key, cur?.v || 0, { v: (cur?.v || 0) + 1, hour });
  if (!lock.ok) return;
  const cutoff = now - RETENTION;
  // Read compact day indexes only; never enumerate ticket records or result payloads.
  const buckets = await st.kvList("lacuna:d:");
  for (const [bucketKey, bucket] of buckets) {
    const bucketDay = bucketKey.slice("lacuna:d:".length);
    if (bucketDay > day(cutoff) || !bucket || !Array.isArray(bucket.ids)) continue;
    const keep = [];
    for (const ticket of bucket.ids) {
      const tk = "lacuna:t:" + ticket, rec = await st.kvGet(tk);
      if (!rec) continue;
      if (rec.created <= cutoff) {
        await st.kvDel(tk); await st.kvDel("lacuna:r:" + ticket);
        if (rec.dedupe) {
          const ck = "lacuna:c:" + rec.dedupe, prior = await st.kvGet(ck);
          if (prior && prior.ticket === ticket) await st.kvDel(ck);
        }
      } else keep.push(ticket);
    }
    if (keep.length) await st.kvPut(bucketKey, { ids: keep, v: (bucket.v || 0) + 1 });
    else await st.kvDel(bucketKey);
  }
}
async function rate(st, req) {
  const today = day(Date.now()), sk = "lacuna:salt:" + today;
  let salt = await st.kvGet(sk);
  if (!salt) { salt = random(32); await st.kvPut(sk, salt); }
  const m = /(?:^|;\s*)mf_lacuna=([a-f0-9]{48,64})(?:;|$)/.exec(req.headers.get("cookie") || "");
  const asker = m ? m[1] : random(24), h = await digest(salt + ":" + asker);
  const siteKey = "lacuna:site:" + today, userKey = "lacuna:user:" + today + ":" + h;
  const site = await st.kvGet(siteKey) || 0, user = await st.kvGet(userKey) || 0;
  if (site >= 200 || user >= 4) return { ok: false };
  await st.kvPut(siteKey, site + 1); await st.kvPut(userKey, user + 1);
  return { ok: true, cookie: m ? null : "mf_lacuna=" + asker + "; Path=/; Max-Age=2592000; Secure; SameSite=Lax" };
}
function engineConfigured(env) {
  return (typeof env.LACUNA_ENGINE_TOKEN === "string" && env.LACUNA_ENGINE_TOKEN.length > 0) ||
    (typeof env.LACUNA_ENGINE_TOKEN_SHA256 === "string" && env.LACUNA_ENGINE_TOKEN_SHA256.length > 0);
}
async function engineOK(req, env) {
  const token = typeof env.LACUNA_ENGINE_TOKEN === "string" ? env.LACUNA_ENGINE_TOKEN : "";
  const fingerprint = typeof env.LACUNA_ENGINE_TOKEN_SHA256 === "string" ? env.LACUNA_ENGINE_TOKEN_SHA256 : "";
  if (!engineConfigured(env)) return false;
  const got = req.headers.get("authorization") || "";
  if (!got.startsWith("Bearer ")) return false;
  const bearer = got.slice(7);
  const expected = fingerprint ? fingerprint : await digest(token);
  if (!/^[a-f0-9]{64}$/.test(expected)) return false;
  const actual = await digest(bearer);
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i);
  return diff === 0;
}
async function ticketState(st, id) {
  const v = await st.kvGet("lacuna:t:" + id);
  if (!v) return null;
  const out = { state: v.state };
  if (v.note) out.note = v.note;
  if (v.claim_id) out.claim_id = v.claim_id;
  if (v.state === "done") {
    const result = await st.kvGet("lacuna:r:" + id);
    if (result != null) out.result = result;
  }
  return out;
}
export async function lacuna(req, env, json, store) {
  const u = new URL(req.url), p = u.pathname, st = store(env);
  await expire(st);
  if (p === "/api/lacuna/ask" && req.method === "POST") {
    const b = await readBody(req, 8192);
    if (!b || typeof b !== "object" || Array.isArray(b)) return reply({ note: "Send a valid JSON claim." }, 400);
    const claim = clean(b.claim, 401), problem = validClaim(claim);
    if (problem) return reply({ note: problem }, 400);
    const dedupe = await digest(claim), ck = "lacuna:c:" + dedupe, priorEntry = await st.kvGet(ck), priorId = priorEntry && priorEntry.ticket, expectedDedupeVersion = priorEntry?.v || 0;
    if (priorId) {
      const prior = await st.kvGet("lacuna:t:" + priorId);
      if (prior && Date.now() - prior.created <= RETENTION) return reply({ ticket: priorId, state: prior.state }, 202);
    }
    const cap = await rate(st, req);
    if (!cap.ok) return reply({ note: "The Lacuna intake limit has been reached. Please try again tomorrow." }, 429);
    const ticket = random(16), created = Date.now(), rec = { ticket, claim, created, state: "queued", note: null, claim_id: null, dedupe, v: 1 };
    const reserved = await st.kvCas(ck, expectedDedupeVersion, { ticket, v: expectedDedupeVersion + 1 });
    if (!reserved.ok) {
      const winner = await st.kvGet(ck), existing = winner && await st.kvGet("lacuna:t:" + winner.ticket);
      if (existing) return reply({ ticket: existing.ticket, state: existing.state }, 202);
      return reply({ note: "Please retry this claim in a moment." }, 503);
    }
    await st.kvPut("lacuna:t:" + ticket, rec);
    await appendIndex(st, "lacuna:d:" + day(created), ticket);
    return reply({ ticket, state: "queued" }, 202, cap.cookie ? { "set-cookie": cap.cookie } : {});
  }
  let m = p.match(/^\/api\/lacuna\/ask\/([a-f0-9]{32})$/);
  if (m && req.method === "GET") {
    const out = await ticketState(st, m[1]);
    return out ? reply(out) : reply({ state: "failed", note: "Ticket not found or expired." }, 404);
  }
  if (p === "/api/lacuna/queue" && req.method === "GET") {
    if (!engineConfigured(env)) return reply({ note: "Engine access is not configured." }, 503);
    if (!(await engineOK(req, env))) return reply({ note: "Unauthorized." }, 401);
    const limit = Math.max(1, Math.min(5, Number.parseInt(u.searchParams.get("limit") || "5", 10) || 5));
    const rows = (await st.kvList("lacuna:t:")).filter(([, v]) => v && (v.state === "queued" || (v.state === "searching" && Date.now() - (v.handed || v.created) >= REQUEUE))).sort((a, b) => a[1].created - b[1].created);
    const out = [];
    for (const [k, snapshot] of rows) {
      if (out.length >= limit) break;
      const v = await st.kvGet(k);
      if (!v || !(v.state === "queued" || (v.state === "searching" && Date.now() - (v.handed || v.created) >= REQUEUE))) continue;
      const oldVersion = v.v || 1, next = { ...v, state: "searching", handed: Date.now(), v: oldVersion + 1 };
      const changed = await st.kvCas(k, oldVersion, next);
      if (changed.ok) out.push({ ticket: v.ticket, claim: v.claim, created: v.created });
    }
    return reply(out);
  }
  m = p.match(/^\/api\/lacuna\/queue\/([a-f0-9]{32})$/);
  if (m && req.method === "POST") {
    if (!env.LACUNA_ENGINE_TOKEN) return reply({ note: "Engine access is not configured." }, 503);
    if (!(await engineOK(req, env))) return reply({ note: "Unauthorized." }, 401);
    const b = await readBody(req, MAX_RESULT + 16384);
    if (!b || typeof b !== "object" || Array.isArray(b)) return reply({ note: "Send a valid JSON result." }, 400);
    if (!STATES.has(b.state)) return reply({ note: "Invalid final state." }, 400);
    let result = null;
    if (b.result !== undefined) {
      let encoded;
      try { encoded = JSON.stringify(b.result); } catch { return reply({ note: "Invalid result." }, 400); }
      if (new TextEncoder().encode(encoded).byteLength > MAX_RESULT) return reply({ note: "Result is too large." }, 413);
      if (b.state === "done") result = b.result;
    }
    const k = "lacuna:t:" + m[1], v = await st.kvGet(k);
    if (!v) return reply({ note: "Ticket not found or expired." }, 404);
    const next = { ...v, state: b.state, note: clean(b.note, 2000) || null, claim_id: clean(b.claim_id, 120) || null, v: (v.v || 1) + 1 };
    if (b.state === "done" && result !== null) await st.kvPut("lacuna:r:" + m[1], result);
    else await st.kvDel("lacuna:r:" + m[1]);
    await st.kvPut(k, next);
    return reply({ ok: true });
  }
  return json({ error: "not found" }, 404);
}
