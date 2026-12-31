// Lacuna intake: public claim tickets and the private engine queue.
const DAY = 86400000;
const MAX_RESULT = 1024 * 1024;
const STATES = new Set(["done", "held", "refused", "failed"]);
const hex = (b) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const digest = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const random = (n=24) => { const b=new Uint8Array(n); crypto.getRandomValues(b); return [...b].map(x=>x.toString(16).padStart(2,"0")).join(""); };
const reply = (json, status=200, headers={}) => new Response(JSON.stringify(json), {status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store",...headers}});
const clean = (v,n) => typeof v === "string" ? v.trim().slice(0,n) : "";
function validClaim(s) {
  if (s.length < 12 || s.length > 400) return "Write a claim between 12 and 400 characters.";
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|gov|edu|co|uk|info|biz)\b/i.test(s)) return "Please remove links and domain names.";
  if (/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(s)) return "Please remove email addresses.";
  if (/(?:\+?\d[\d\s().-]{7,}\d)/.test(s)) return "Please remove phone numbers.";
  if (/\b(my neighbour|my neighbor|my coworker|my colleague|my ex|my boss|my teacher|my doctor|my landlord|home address|private address|where does .* live|find .* person)\b/i.test(s)) return "Please ask about a public claim, not a private person.";
  return "";
}
async function body(req, max) {
  const len=Number(req.headers.get("content-length")||0);
  if (len>max) return null;
  const raw=await req.text();
  if (new TextEncoder().encode(raw).byteLength>max) return null;
  try { return JSON.parse(raw); } catch { return undefined; }
}
async function expire(st) {
  const now=Date.now(), rows=await st.kvList("lacuna:t:");
  for (const [k,v] of rows) if (!v || !Number.isFinite(v.created) || now-v.created>30*DAY) await st.kvDel(k);
}
async function rate(st, req) {
  const day=new Date().toISOString().slice(0,10), sk="lacuna:salt:"+day;
  let salt=await st.kvGet(sk); if(!salt){salt=random(32);await st.kvPut(sk,salt);}
  const cookies=req.headers.get("cookie")||"", m=/(?:^|;\s*)mf_lacuna=([a-f0-9]{48,64})(?:;|$)/.exec(cookies);
  const asker=m?m[1]:random(24), h=await digest(salt+":"+asker);
  const siteKey="lacuna:site:"+day, userKey="lacuna:user:"+day+":"+h;
  const site=await st.kvGet(siteKey)||0, user=await st.kvGet(userKey)||0;
  if(site>=200||user>=4) return {ok:false};
  await st.kvPut(siteKey,site+1); await st.kvPut(userKey,user+1);
  return {ok:true,cookie:m?null:"mf_lacuna="+asker+"; Path=/; Max-Age=2592000; Secure; SameSite=Lax"};
}
function engineOK(req,env) {
  const token=typeof env.LACUNA_ENGINE_TOKEN==="string"?env.LACUNA_ENGINE_TOKEN:"";
  const got=req.headers.get("authorization")||"";
  return !!token && got.startsWith("Bearer ") && got.slice(7)===token;
}
export async function lacuna(req, env, json, store) {
  const u=new URL(req.url), p=u.pathname, st=store(env);
  await expire(st);
  if(p==="/api/lacuna/ask" && req.method==="POST") {
    const b=await body(req,8192);
    if(!b || typeof b!=="object" || Array.isArray(b)) return reply({note:"Send a valid JSON claim."},400);
    const claim=clean(b.claim,401), problem=validClaim(claim);
    if(problem) return reply({note:problem},400);
    const same=await st.kvList("lacuna:t:");
    const prior=same.find(([,v])=>v && v.claim===claim && v.created>Date.now()-30*DAY && ["queued","searching","done"].includes(v.state));
    if(prior) return reply({ticket:prior[0].slice("lacuna:t:".length),state:"queued"},202);
    const cap=await rate(st,req); if(!cap.ok) return reply({note:"The Lacuna intake limit has been reached. Please try again tomorrow."},429);
    const ticket=random(16), rec={ticket,claim,created:Date.now(),state:"queued",note:null,claim_id:null,result:null};
    await st.kvPut("lacuna:t:"+ticket,rec);
    return reply({ticket,state:"queued"},202,cap.cookie?{"set-cookie":cap.cookie}:{});
  }
  let m=p.match(/^\/api\/lacuna\/ask\/([a-f0-9]{32})$/);
  if(m && req.method==="GET") {
    const v=await st.kvGet("lacuna:t:"+m[1]); if(!v) return reply({state:"failed",note:"Ticket not found or expired."},404);
    const out={state:v.state};
    if(v.note) out.note=v.note;
    if(v.claim_id) out.claim_id=v.claim_id;
    if(v.state==="done" && v.result!=null) out.result=v.result;
    return reply(out);
  }
  if(p==="/api/lacuna/queue" && req.method==="GET") {
    if(!env.LACUNA_ENGINE_TOKEN) return reply({note:"Engine access is not configured."},503);
    if(!engineOK(req,env)) return reply({note:"Unauthorized."},401);
    const limit=Math.max(1,Math.min(5,Number.parseInt(u.searchParams.get("limit")||"5",10)||5));
    const rows=(await st.kvList("lacuna:t:")).filter(([,v])=>v&&v.state==="queued").sort((a,b)=>a[1].created-b[1].created).slice(0,limit);
    const out=[];
    for(const [k,v] of rows){v.state="searching";v.handed=Date.now();await st.kvPut(k,v);out.push({ticket:v.ticket,claim:v.claim,created:v.created});}
    return reply(out);
  }
  m=p.match(/^\/api\/lacuna\/queue\/([a-f0-9]{32})$/);
  if(m && req.method==="POST") {
    if(!env.LACUNA_ENGINE_TOKEN) return reply({note:"Engine access is not configured."},503);
    if(!engineOK(req,env)) return reply({note:"Unauthorized."},401);
    const b=await body(req,MAX_RESULT+16384);
    if(!b || typeof b!=="object" || Array.isArray(b)) return reply({note:"Send a valid JSON result."},400);
    if(!STATES.has(b.state)) return reply({note:"Invalid final state."},400);
    if(b.result!==undefined && new TextEncoder().encode(JSON.stringify(b.result)).byteLength>MAX_RESULT) return reply({note:"Result is too large."},413);
    const k="lacuna:t:"+m[1], v=await st.kvGet(k); if(!v) return reply({note:"Ticket not found or expired."},404);
    v.state=b.state; v.note=clean(b.note,2000)||null; v.claim_id=clean(b.claim_id,120)||null; v.result=b.state==="done"?(b.result??null):null;
    await st.kvPut(k,v); return reply({ok:true});
  }
  return json({error:"not found"},404);
}
