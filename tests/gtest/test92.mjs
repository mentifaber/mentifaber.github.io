// Lacuna Worker intake: validation, auth, caps, lifecycle, indexes and race-safe queue handoff.
import assert from "node:assert/strict";
import { lacuna } from "../../src/lacuna.js";

const DAY = 86400000, token = "test-engine-token-constant-time";
class MemoryStore {
  data = new Map(); lists = []; casCalls = 0;
  async kvGet(k) { return this.data.has(k) ? structuredClone(this.data.get(k)) : null; }
  async kvPut(k, v) { this.data.set(k, structuredClone(v)); }
  async kvDel(k) { this.data.delete(k); }
  async kvList(prefix) { this.lists.push(prefix); return [...this.data.entries()].filter(([k]) => k.startsWith(prefix)).map(([k,v]) => [k,structuredClone(v)]); }
  async kvCas(k, expect, value) { this.casCalls++; const cur=this.data.get(k)||null; if ((cur ? cur.v : 0) !== expect) return {ok:false,cur}; this.data.set(k,structuredClone(value)); return {ok:true}; }
}
const db = new MemoryStore(), env = { LACUNA_ENGINE_TOKEN: token }, store = () => db;
const call = async (path, method="GET", body, auth=true, headers={}, callStore=store) => {
  const h = new Headers(headers);
  if (body !== undefined) h.set("content-type","application/json");
  if (auth && !h.has("authorization")) h.set("authorization","Bearer "+token);
  const req = new Request("https://mentifaber.org"+path,{method,headers:h,body:body===undefined?undefined:typeof body==="string"?body:JSON.stringify(body)});
  const res = await lacuna(req,env, (o,s=200)=>Response.json(o,{status:s}),callStore);
  let data=null; try { data=await res.json(); } catch {}
  return {status:res.status,data,headers:res.headers};
};
const valid = "The public archive records an unusual event in 1924.";
const accepted = await call("/api/lacuna/ask","POST",{claim:valid},false);
assert.equal(accepted.status,202); assert.equal(accepted.data.state,"queued");
const ticket=accepted.data.ticket; assert.match(ticket,/^[a-f0-9]{32}$/);
assert.ok(accepted.headers.get("set-cookie")?.includes("mf_lacuna="),"new asker receives opaque cookie");
console.log("  ✓ valid claim accepted with opaque ticket and privacy-preserving asker cookie");

// Validation: length, links/domains, email, phone and private-person targeting.
for (const claim of ["too short","A public claim with https://example.com/path","A claim mentioning example.org as source","Contact person@example.com about this","Call 812-555-1234 for the details","Find my neighbour's home address now"]) {
  const r=await call("/api/lacuna/ask","POST",{claim},false);
  assert.equal(r.status,400,claim); assert.equal(typeof r.data.note,"string");
}
assert.equal((await call("/api/lacuna/ask","POST","{bad json}",false)).status,400);
assert.equal((await call("/api/lacuna/ask","POST",{claim:"x".repeat(401)},false)).status,400);
assert.equal((await call("/api/lacuna/ask","POST",{claim:"x".repeat(9000)},false)).status,400);
console.log("  ✓ validation rejects malformed, oversized, link, contact and private-person claims");

// Dedupe returns the existing ticket and its real state, not a fabricated queued state.
const dup=await call("/api/lacuna/ask","POST",{claim:valid},false);
assert.equal(dup.status,202); assert.equal(dup.data.ticket,ticket); assert.equal(dup.data.state,"queued");
assert.equal(db.lists.filter(x=>x==="lacuna:t:").length,0,"duplicate check does not scan ticket records");
console.log("  ✓ dedupe uses the SHA-256 claim index without scanning ticket records");

// A stable browser cookie is capped at four accepted claims per UTC day.
const rateDb=new MemoryStore(), rateStore=()=>rateDb;
const rateCall=async (claim,cookie)=>{
  const headers={"content-type":"application/json"}; if(cookie) headers.cookie=cookie;
  const req=new Request("https://mentifaber.org/api/lacuna/ask",{method:"POST",headers,body:JSON.stringify({claim})});
  const res=await lacuna(req,env,(o,s=200)=>Response.json(o,{status:s}),rateStore);
  return {status:res.status,headers:res.headers};
};
const firstRate=await rateCall("A separate public archive rate test initial claim.");
assert.equal(firstRate.status,202);
const cookie=firstRate.headers.get("set-cookie").split(";")[0];
for (let i=0;i<3;i++) assert.equal((await rateCall("A separate public archive question number "+i+".",cookie)).status,202);
assert.equal((await rateCall("A fifth distinct public archive question.",cookie)).status,429);
console.log("  ✓ per-asker daily cap returns 429 on the fifth distinct claim");

// Sitewide cap is independent of asker cookies.
const siteDb=new MemoryStore(), siteStore=()=>siteDb;
const siteCall=async i=>{
  const req=new Request("https://mentifaber.org/api/lacuna/ask",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({claim:"A public record query for site cap test "+i+"."})});
  const res=await lacuna(req,env,(o,s=200)=>Response.json(o,{status:s}),siteStore);
  return res.status;
};
for(let i=0;i<200;i++) assert.equal(await siteCall(i),202);
assert.equal(await siteCall(200),429);
console.log("  ✓ sitewide daily cap rejects the 201st claim");

// Auth and malformed engine payloads.
assert.equal((await call("/api/lacuna/queue", "GET", undefined, false)).status,401);
assert.equal((await call("/api/lacuna/queue", "GET", undefined, true, {authorization:"Bearer wrong"})).status,401);
assert.equal((await call("/api/lacuna/queue/"+ticket,"POST",{state:"bogus"})).status,400);
assert.equal((await call("/api/lacuna/queue/"+ticket,"POST","{bad json}")).status,400);
assert.equal((await call("/api/lacuna/queue/"+ticket,"POST",{state:"done",result:{blob:"x".repeat(1024*1024)}})).status,413);
console.log("  ✓ engine auth, malformed payload and oversized result checks");

// SHA-256 fingerprint auth accepts only the matching bearer and reports unconfigured only if both settings are absent.
const fingerprintDb=new MemoryStore(), fingerprintStore=()=>fingerprintDb;
const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
env.LACUNA_ENGINE_TOKEN_SHA256=fingerprint;
delete env.LACUNA_ENGINE_TOKEN;
assert.equal((await call("/api/lacuna/queue","GET",undefined,false,{authorization:"Bearer "+token},fingerprintStore)).status,200);
assert.equal((await call("/api/lacuna/queue","GET",undefined,false,{authorization:"Bearer definitely-wrong"})).status,401);
const completed=await call("/api/lacuna/ask","POST",{claim:"A separate fingerprint auth completion check for the public archive."},false,{},fingerprintStore);
assert.equal(completed.status,202);
const finishedResult={claims:[{id:"fingerprint-c1"}],documents:[],gaps:[],custody:[],audit:[],built:"test"};
assert.equal((await call("/api/lacuna/queue/"+completed.data.ticket,"POST",{state:"done",claim_id:"fingerprint-c1",result:finishedResult},true,{},fingerprintStore)).status,200);
const visible=await call("/api/lacuna/ask/"+completed.data.ticket,"GET",undefined,false,{},fingerprintStore);
assert.equal(visible.status,200);
assert.equal(visible.data.state,"done");
assert.deepEqual(visible.data.result,finishedResult);
delete env.LACUNA_ENGINE_TOKEN_SHA256;
assert.equal((await call("/api/lacuna/queue","GET",undefined,false,{},fingerprintStore)).status,503);
assert.equal((await call("/api/lacuna/queue/"+ticket,"POST",{state:"done"},false,{},fingerprintStore)).status,503);
env.LACUNA_ENGINE_TOKEN=token;
console.log("  ✓ fingerprint auth, wrong-token rejection and unconfigured 503 checks");

// Queue handoff is single-winner under concurrent pulls; searching tickets requeue after two hours.
const pulls=await Promise.all([call("/api/lacuna/queue?limit=5"),call("/api/lacuna/queue?limit=5")]);
assert.equal(pulls.reduce((n,x)=>n+x.data.length,0),1,"a ticket is handed out only once");
assert.equal((await call("/api/lacuna/ask/"+ticket)).data.state,"searching");
const searchingDup=await call("/api/lacuna/ask","POST",{claim:valid},false);
assert.equal(searchingDup.data.ticket,ticket); assert.equal(searchingDup.data.state,"searching");
const rec=await db.kvGet("lacuna:t:"+ticket); rec.handed=Date.now()-2*60*60*1000-1; await db.kvPut("lacuna:t:"+ticket,rec);
const again=await call("/api/lacuna/queue?limit=5");
assert.equal(again.data.length,1,"stale searching ticket is re-queued and handed out again");
console.log("  ✓ atomic queue handoff and two-hour searching re-queue");

// Result is kept separately and never returned before state is done.
const result={claims:[{id:"c1"}],documents:[],gaps:[],custody:[],audit:[],built:"test"};
assert.equal((await call("/api/lacuna/queue/"+ticket,"POST",{state:"held",result})).status,200);
assert.equal("result" in (await call("/api/lacuna/ask/"+ticket)).data,false);
assert.equal(await db.kvGet("lacuna:r:"+ticket),null);
assert.equal((await call("/api/lacuna/queue/"+ticket,"POST",{state:"done",claim_id:"c1",result})).status,200);
assert.deepEqual((await call("/api/lacuna/ask/"+ticket)).data.result,result);
const small=await db.kvGet("lacuna:t:"+ticket);
assert.equal("result" in small,false,"ticket record never contains result payload");
assert.deepEqual(await db.kvGet("lacuna:r:"+ticket),result);
console.log("  ✓ lifecycle stores result separately and exposes it only in done state");

// Hourly retention sweep uses day indexes only and removes ticket, result and dedupe index together.
const oldId="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", oldClaim="old dedupe claim";
const oldHash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(oldClaim));
const oldKey=[...new Uint8Array(oldHash)].map(x=>x.toString(16).padStart(2,"0")).join("");
const oldTime=Date.now()-31*DAY, oldDay=new Date(oldTime).toISOString().slice(0,10);
await db.kvPut("lacuna:t:"+oldId,{ticket:oldId,claim:oldClaim,created:oldTime,state:"done",dedupe:oldKey,v:1});
await db.kvPut("lacuna:r:"+oldId,{private:"result"});
await db.kvPut("lacuna:c:"+oldKey,{ticket:oldId,v:1});
await db.kvPut("lacuna:d:"+oldDay,{ids:[oldId],v:1});
await db.kvPut("lacuna:expiry-hour",{hour:Math.floor(Date.now()/3600000)-1,v:1});
const ticketScansBeforeExpiry=db.lists.filter(x=>x==="lacuna:t:").length;
await call("/api/lacuna/ask/"+ticket);
assert.equal(await db.kvGet("lacuna:t:"+oldId),null);
assert.equal(await db.kvGet("lacuna:r:"+oldId),null);
assert.equal(await db.kvGet("lacuna:c:"+oldKey),null);
assert.equal(db.lists.filter(x=>x==="lacuna:t:").length,ticketScansBeforeExpiry,"expiry never scans the ticket prefix");
console.log("  ✓ hourly day-bucket expiry removes ticket, result and dedupe index without scanning tickets");
console.log("Lacuna intake checks passed");
