import { createClient } from "npm:@supabase/supabase-js@2";

const PROJECT_URL = Deno.env.get("SUPABASE_URL") || "";
const secretMap = (() => {
  try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); } catch { return {}; }
})();
const SECRET = secretMap.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const BUCKET = "mtg-art-cache";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
function cleanNumber(raw: string) {
  let value = raw.trim().toLowerCase();
  if (/%[0-9a-f]{2}/i.test(value)) { try { value = decodeURIComponent(value); } catch { /* leave as received */ } }
  return value;
}
const client = createClient(PROJECT_URL, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });
class MissingArtwork extends Error {}
const cors = { "Access-Control-Expose-Headers":"Retry-After", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,HEAD,OPTIONS", "Access-Control-Allow-Headers": "content-type", "X-Content-Type-Options": "nosniff" };
const safe = (body: string, status = 400) => new Response(body, { status, headers: { ...cors, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
// Best-effort per-worker abuse control: a global limit needs WAF/Redis.
const RATE_PER_MINUTE=480, RATE_PER_HOUR=3200, RATE_TRACKED_IPS=4096;
const requestCounters=new Map<string,{minuteAt:number,minuteCount:number,hourAt:number,hourCount:number}>();
function overRequestLimit(req: Request) {
  // Do not require Origin or Referer, which browser image requests may omit.
  const ip=(req.headers.get("cf-connecting-ip")||req.headers.get("x-real-ip")||"").trim();
  if(!ip||ip.length>64||!/^[0-9a-fA-F:.]+$/.test(ip))return false;
  const now=Date.now();
  let counters=requestCounters.get(ip);
  if(!counters){
    if(requestCounters.size>=RATE_TRACKED_IPS){
      const oldest=requestCounters.keys().next().value;
      if(oldest!==undefined)requestCounters.delete(oldest);
    }
    counters={minuteAt:now,minuteCount:0,hourAt:now,hourCount:0};
    requestCounters.set(ip,counters);
  }
  if(now-counters.minuteAt>=60000){counters.minuteAt=now;counters.minuteCount=0;}
  if(now-counters.hourAt>=3600000){counters.hourAt=now;counters.hourCount=0;}
  if(counters.minuteCount>=RATE_PER_MINUTE||counters.hourCount>=RATE_PER_HOUR)return true;
  counters.minuteCount++;counters.hourCount++;
  return false;
}
const singleFlight=new Map<string,Promise<{blob:Uint8Array,contentType:string}>>();
const UPSTREAM_GAP_MS=160, MAX_UPSTREAM_QUEUE=80;
let nextUpstreamAt=0,waitingUpstream=0;
async function paceUpstream(){
  // Space uncached Scryfall fetches; cached images never wait here.
  if(waitingUpstream>=MAX_UPSTREAM_QUEUE)throw new Error("Upstream queue full");
  waitingUpstream++;
  try{
    const now=Date.now(),start=Math.max(now,nextUpstreamAt);
    nextUpstreamAt=start+UPSTREAM_GAP_MS;
    if(start>now)await new Promise<void>(resolve=>setTimeout(resolve,start-now));
  }finally{waitingUpstream--;}
}

let inventory: Map<string, string> | null = null;
let inventoryExpires = 0;
async function lookupCards(force=false) {
  if (!force && inventory && Date.now() < inventoryExpires) return inventory;
  const {data, error} = await client.from("collection_public").select("payload").eq("id",1).single();
  if (error || !Array.isArray(data?.payload?.cards)) throw new Error("Cannot verify public inventory");
  const next = new Map<string,string>();
  for (const card of data.payload.cards) {
    if (card && typeof card.s === "string" && typeof card.c === "string") {
      next.set(card.s.toLowerCase() + "/" + cleanNumber(String(card.c)), String(card.n || ""));
    }
  }
  inventory = next;
  inventoryExpires = Date.now() + 10*60*1000;
  return next;
}
function imageResponse(data: Uint8Array | ArrayBuffer, contentType: string) {
  return new Response(data, { status:200, headers: { ...cors, "Content-Type":contentType, "Cache-Control":"public,max-age=2592000,immutable" } });
}
class RateLimit extends Error { constructor(public seconds:number){super("Upstream rate limited");} }
Deno.serve(async (req:Request) => {
  if (req.method === "OPTIONS") return new Response(null,{status:204,headers:cors});
  if (req.method !== "GET" && req.method !== "HEAD") return safe("Method not allowed",405);
  if(overRequestLimit(req))return new Response("Request limit exceeded",{status:429,headers:{...cors,"Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store","Retry-After":"60"}});
  const u = new URL(req.url);
  const set = (u.searchParams.get("s") || "").toLowerCase();
  const number = cleanNumber(u.searchParams.get("c") || "");
  const version = u.searchParams.get("v") === "art_crop" ? "art_crop" : "normal";
  const back = u.searchParams.get("b") === "1";
  if (!/^[a-z0-9]{2,8}$/.test(set) || !/^[\p{L}\p{N}_.★-]{1,24}$/u.test(number)) return safe("Invalid card",400);
  if (!PROJECT_URL || !SECRET) return safe("Cache unavailable",503);
  try {
    const allowed = await lookupCards();
    const cardName = allowed.get(set + "/" + number) ?? (await lookupCards(true)).get(set + "/" + number);
    if (cardName === undefined) return safe("Card is not in published collection",404);
    const key = set + "/" + encodeURIComponent(number) + "/" + version + (back ? "-back" : "") + ".jpg";
    const store = client.storage.from(BUCKET);
    const publicUrl=store.getPublicUrl(key).data.publicUrl;
    const cached=await fetch(publicUrl,{method:"HEAD",signal:AbortSignal.timeout(8000)});
    if(cached.ok)return new Response(null,{status:302,headers:{...cors,Location:publicUrl,"Cache-Control":"public,max-age=3600"}});
    if(cached.status!==404 && cached.status!==400)return safe("Storage temporarily unavailable",503);
    if(cached.status===400){
      const check=await fetch(publicUrl,{signal:AbortSignal.timeout(8000)});
      const detail=await check.json().catch(()=>null);
      if(String(detail?.statusCode)!=="404")return safe("Storage temporarily unavailable",503);
    }

    // One uncached image creates only one upstream request per worker.
    let task=singleFlight.get(key);
    if(!task){
      task=(async()=>{
        const token=crypto.randomUUID();
        const claim=await client.rpc('claim_card_art',{p_key:key,p_token:token});
        if(claim.error)throw claim.error;
        if(!claim.data)throw new RateLimit(3);
        try {
        const recheck=await fetch(publicUrl,{method:'HEAD',signal:AbortSignal.timeout(5000)});
        if(recheck.ok){const hit=await fetch(publicUrl,{signal:AbortSignal.timeout(5000)});if(!hit.ok)throw Error('Storage unavailable');return {blob:new Uint8Array(await hit.arrayBuffer()),contentType:hit.headers.get('content-type')||'image/jpeg'};}
        if(![400,404].includes(recheck.status))throw Error('Storage unavailable');
        await paceUpstream();
        const gate=await client.rpc("scryfall_take");
        if(gate.error||gate.data!==true)throw new RateLimit(2);
        const cardUrl="https://api.scryfall.com/cards/"+encodeURIComponent(set)+"/"+encodeURIComponent(number)+"?format=image&version="+version+(back?"&face=back":"");
        const response=await fetch(cardUrl,{redirect:"follow",signal:AbortSignal.timeout(14000),headers:{"Accept":"image/avif,image/webp,image/jpeg,image/png,*/*","User-Agent":"BrondelsArchive/1.0 (MTG collection)"}});
        if(response.status===429){
          const raw=response.headers.get("retry-after");
          const seconds=Math.max(60,Math.min(86400,raw?(Number(raw)||Math.ceil((Date.parse(raw)-Date.now())/1000)||300):300));
          await client.rpc("scryfall_cooldown",{seconds});
          throw new RateLimit(seconds);
        }
        if(response.status===404||response.status===410)throw new MissingArtwork();
        if(!response.ok)throw new Error("Upstream image unavailable ("+response.status+")");
        const contentType=(response.headers.get("content-type")||"").split(";")[0].trim();
        if(!["image/jpeg","image/webp","image/png"].includes(contentType))throw new Error("Unexpected upstream content");
        const advertisedSize=Number(response.headers.get("content-length")||"0");
        if(advertisedSize>MAX_IMAGE_BYTES)throw new Error("Upstream image too large");
        const blob=new Uint8Array(await response.arrayBuffer());
        if(!blob.length||blob.byteLength>MAX_IMAGE_BYTES)throw new Error("Invalid image size");
        const upload=await store.upload(key,blob,{contentType,cacheControl:"2592000",upsert:false});
        if(upload.error&&!String(upload.error.message).toLowerCase().includes("already")){
          console.warn("Artwork cache write failed",upload.error.message);
        }
        return {blob,contentType};
        } finally { await client.from('card_art_leases').delete().eq('key',key).eq('token',token); }
      })();
      singleFlight.set(key,task);
    }
    try{
      const image=await task;
      return imageResponse(image.blob,image.contentType);
    }finally{
      if(singleFlight.get(key)===task)singleFlight.delete(key);
    }
  } catch(e) {
    if(e instanceof MissingArtwork)return safe('Artwork not found',404);
    if(e instanceof RateLimit)return new Response("Try again later",{status:429,headers:{...cors,"Cache-Control":"no-store","Retry-After":String(e.seconds)}});
    console.error("Artwork cache error", e instanceof Error ? e.message : String(e));
    return safe("Image temporarily unavailable",503);
  }
});
