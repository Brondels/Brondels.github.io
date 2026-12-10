-- Live RPC definitions, audit only.
CREATE OR REPLACE FUNCTION public.is_collection_owner()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select
  exists (
   select 1 from public.collection_owner o
   where o.id=1 and o.user_id = (select auth.uid())
  )
  and (
   not exists (
    select 1 from auth.mfa_factors f
    where f.user_id = (select auth.uid()) and f.status = 'verified'
   )
   or (select auth.jwt() ->> 'aal') = 'aal2'
  );
$function$;

CREATE OR REPLACE FUNCTION mtg_internal.public_snapshot(source jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
select pg_catalog.jsonb_build_object(
 'version', 1,
 'cards', coalesce((
   select pg_catalog.jsonb_agg(
     pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
       'n', c->'n', 's', c->'s', 'c', c->'c', 'f', c->'f',
       'q', c->'q', 'offer', c->'offer'
     )) order by ord
   )
   from pg_catalog.jsonb_array_elements(source->'cards') with ordinality as item(c,ord)
 ), '[]'::jsonb),
 'metadata', coalesce((
   select pg_catalog.jsonb_object_agg(k,
     pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
       'colors', v->'colors', 'type', v->'type', 'rarity', v->'rarity'
     ))
   ) from pg_catalog.jsonb_each(coalesce(source->'metadata','{}'::jsonb)) as m(k,v)
 ),'{}'::jsonb)
);
$function$;

CREATE OR REPLACE FUNCTION public.publish_collection(p jsonb, expected integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare current_rev integer; visible jsonb;
begin
 if not (select public.is_collection_owner()) then
  raise exception 'Access denied';
 end if;
 if jsonb_typeof(p) <> 'object' or jsonb_typeof(p->'cards') <> 'array'
  or jsonb_array_length(p->'cards')>10000 or octet_length(p::text)>1800000 then
  raise exception 'Invalid collection payload';
 end if;
 if expected is null or expected<0 then raise exception 'Invalid revision'; end if;
 perform pg_catalog.pg_advisory_xact_lock(938174);
 select revision into current_rev from public.collection_private where id=1;
 if coalesce(current_rev,0) <> expected then raise exception 'Revision conflict: reload first'; end if;
 visible := mtg_internal.public_snapshot(p);
 insert into public.collection_private(id,payload,revision) values(1,p,expected+1)
  on conflict(id) do update set payload=excluded.payload,revision=excluded.revision;
 insert into public.collection_public(id,payload,revision) values(1,visible,expected+1)
  on conflict(id) do update set payload=excluded.payload,revision=excluded.revision;
end
$function$;

CREATE OR REPLACE FUNCTION public.scryfall_take()
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ begin update public.scryfall_gate set next_at=clock_timestamp()+interval '200 milliseconds' where id=1 and next_at<=clock_timestamp(); return found; end $function$;

CREATE OR REPLACE FUNCTION public.scryfall_cooldown(seconds integer)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$ update public.scryfall_gate set next_at=greatest(next_at,clock_timestamp()+make_interval(secs=>greatest(1,least(seconds,86400)))) where id=1 $function$;

CREATE OR REPLACE FUNCTION public.claim_card_art(p_key text, p_token uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ begin insert into public.card_art_leases as l(key,token,expires_at) values(p_key,p_token,clock_timestamp()+interval '45 seconds') on conflict(key) do update set token=excluded.token,expires_at=excluded.expires_at where l.expires_at<clock_timestamp(); return found; end $function$;