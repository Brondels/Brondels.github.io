import { createClient } from "npm:@supabase/supabase-js@2";

// Shared, public-only MTG characteristics. No private collection/prices are read.
const PROJECT_URL=Deno.env.get("SUPABASE_URL")||"";
const secrets=(()=>{try{return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}")}catch{return {}}})();
const SECRET=secrets.default||Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const db=createClient(PROJECT_URL,SECRET,{auth:{persistSession:false,autoRefreshToken:false}});
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET,HEAD,OPTIONS","Access-Control-Allow-Headers":"content-type,accept","X-Content-Type-Options":"nosniff"};
const response=(body,status=200,extra={})=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",...extra}});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const idOf=c=>String(c.s||"").toLowerCase()+"/"+String(c.c||"").toLowerCase();
const validColors = (colors: any) => Array.isArray(colors) && colors.length <= 5 && new Set(colors).size === colors.length && colors.every((color: any) => ['W','U','B','R','G'].includes(color));
const hasMeta = (m: any) => m && validColors(m.colors) && validColors(m.identity) && typeof m.type === 'string' && m.type.trim().length > 0 && ['common','uncommon','rare','mythic','special','bonus'].includes(m.rarity) && Number.isFinite(m.mv) && m.mv >= 0 && m.mv <= 1000000 && (m.fetchedAt === undefined || (Number.isSafeInteger(m.fetchedAt) && m.fetchedAt >= 0 && m.fetchedAt <= Date.now()));
const normalize=d=>{
  const faces=Array.isArray(d.card_faces)?d.card_faces:[];
  return {colors:Array.isArray(d.colors)?d.colors:[...new Set(faces.flatMap(f=>Array.isArray(f.colors)?f.colors:[]))],
    identity:Array.isArray(d.color_identity)?d.color_identity:[],
    type:String(d.type_line||faces.map(f=>f.type_line).filter(Boolean).join(" // ")||""),
    rarity:String(d.rarity||""),mv:Number.isFinite(Number(d.cmc))?Number(d.cmc):0};
};
const RETRY_NOT_FOUND_MS=7*24*60*60*1000;
const GAP_MS=1600;
let published=null,publishedUntil=0;
async function getPublishedCards(){
  if(published&&Date.now()<publishedUntil)return published;
  const {data,error}=await db.from("collection_public").select("payload").eq("id",1).single();
  if(error||!Array.isArray(data?.payload?.cards))throw Error("Published inventory unavailable");
  const unique=new Map();
  for(const card of data.payload.cards){
    if(!card||typeof card.s!=="string"||typeof card.c!=="string")continue;
    const set=card.s.toLowerCase(),number=card.c;
    if(!/^[a-z0-9]{2,8}$/.test(set)||number.length>40)continue;
    unique.set(idOf(card),{set,collector_number:number});
  }
  published=[...unique.entries()];
  publishedUntil=Date.now()+5*60*1000;
  return published;
}
function missingItems(cards,metadata,notFound){
  const now=Date.now();
  return cards.filter(([id])=>(!hasMeta(metadata[id])||now-Number(metadata[id].fetchedAt||0)>7*86400000)&&
   !(Number.isFinite(Number(notFound[id]))&&now-Number(notFound[id])<RETRY_NOT_FOUND_MS));
}
Deno.serve(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(req.method!=="GET"&&req.method!=="HEAD")return response({error:"Method not allowed"},405);
  if(!PROJECT_URL||!SECRET)return response({error:"Cache unavailable"},503);
  try{
    const [cards,initial]=await Promise.all([
      getPublishedCards(),db.from("card_metadata_cache").select("metadata,not_found,lease_until,next_fetch_at").eq("id",1).single()
    ]);
    if(initial.error||!initial.data)throw Error("Metadata cache inaccessible");
    const row=initial.data;
    let pending=missingItems(cards,row.metadata||{},row.not_found||{});
    if(!pending.length)return response({metadata:row.metadata||{},unavailable:Object.keys(row.not_found||{}),remaining:0,complete:true},200);
    const now=Date.now();
    const available=Math.max(new Date(row.lease_until).getTime()||0,new Date(row.next_fetch_at).getTime()||0);
    if(available>now)return response({metadata:row.metadata||{},unavailable:Object.keys(row.not_found||{}),remaining:pending.length,complete:false,retryAfterMs:Math.min(300000,Math.max(1000,available-now)),cooldown:new Date(row.next_fetch_at).getTime()>now+15000},200);
    // Atomic claim: at most one worker refreshes Scryfall at a time across all visitors.
    const nowIso=new Date(now).toISOString();
    const lease=new Date(now+25000).toISOString();
    const claim=await db.from("card_metadata_cache").update({lease_until:lease})
      .eq("id",1).lt("lease_until",nowIso).lt("next_fetch_at",nowIso)
      .select("metadata,not_found").maybeSingle();
    if(claim.error)throw claim.error;
    if(!claim.data)return response({metadata:row.metadata||{},unavailable:Object.keys(row.not_found||{}),remaining:pending.length,complete:false,retryAfterMs:2000},200);
    const previous=claim.data;
    const metadata={...(previous.metadata||{})};
    const notFound={...(previous.not_found||{})};
    pending=missingItems(cards,metadata,notFound);
    if(!pending.length){
      await db.from("card_metadata_cache").update({lease_until:nowIso,next_fetch_at:nowIso}).eq("id",1).eq("lease_until",lease);
      return response({metadata,unavailable:Object.keys(notFound),remaining:0,complete:true},200);
    }
    const batch=pending.slice(0,75);
    let nextDelay=GAP_MS,warning="";
    try{
      const gate=await db.rpc("scryfall_take");
      if(gate.error||gate.data!==true)throw Error("Global upstream gate busy");
      const upstream=await fetch("https://api.scryfall.com/cards/collection",{
        method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json","User-Agent":"BrondelsArchive/1.0 (metadata shared cache)"},
        body:JSON.stringify({identifiers:batch.map(([,c])=>c)}),signal:AbortSignal.timeout(14000)
      });
      if(!upstream.ok){
        nextDelay=upstream.status===429?5*60*1000:30000;
        if(upstream.status===429){
          const raw=upstream.headers.get("retry-after");
          const seconds=Math.max(60,Math.min(86400,raw?(Number(raw)||Math.ceil((Date.parse(raw)-Date.now())/1000)||300):300));
          nextDelay=seconds*1000;
          await db.rpc("scryfall_cooldown",{seconds});
        }
        warning=upstream.status===429?"Scryfall rate limited":"Scryfall temporarily unavailable";
      }else{
        const result=await upstream.json();
        if(!Array.isArray(result.data))throw Error("Unexpected Scryfall data");
        const requested=new Set(batch.map(([id])=>id));
        for(const c of result.data){
          const k=String(c.set||"").toLowerCase()+"/"+String(c.collector_number||"").toLowerCase();
          if(requested.has(k)){const m=normalize(c);if(hasMeta(m))metadata[k]={...m,fetchedAt:Date.now()};}
        }
        // Unresolvable printings are checked again in seven days, not on every visit.
        for(const [k] of batch){if(!hasMeta(metadata[k])||Date.now()-Number(metadata[k].fetchedAt||0)>7*86400000)notFound[k]=Date.now();else delete notFound[k];}
      }
    }catch(e){nextDelay=30000;warning="Scryfall temporarily unavailable";console.warn("Metadata lookup failed",e instanceof Error?e.message:String(e));}
    const end=Date.now();
    const saved=await db.from("card_metadata_cache").update({
      metadata,not_found:notFound,updated_at:new Date(end).toISOString(),
      lease_until:new Date(end+nextDelay).toISOString(),next_fetch_at:new Date(end+nextDelay).toISOString()
    }).eq("id",1).eq("lease_until",lease).gt("lease_until",new Date().toISOString()).select("id").maybeSingle();
    if(saved.error)throw saved.error;
    if(!saved.data)return response({error:"Lease expired; retry"},503);
    const remaining=missingItems(cards,metadata,notFound).length;
    return response({metadata,unavailable:Object.keys(notFound),remaining,complete:remaining===0,retryAfterMs:nextDelay,cooldown:nextDelay>15000,warning},200);
  }catch(e){
    console.error("Shared metadata cache error",e instanceof Error?e.message:String(e));
    return response({error:"Metadata temporarily unavailable"},503);
  }
});
