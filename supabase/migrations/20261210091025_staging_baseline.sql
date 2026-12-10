create schema mtg_internal;
revoke all on schema mtg_internal from public,anon,authenticated,service_role;
create table public.collection_public (id integer NOT NULL, payload jsonb NOT NULL, revision integer DEFAULT 0 NOT NULL,CHECK ((id = 1)), PRIMARY KEY (id)); alter table public.collection_public enable row level security; revoke all on public.collection_public from public,anon,authenticated,service_role;
create table public.collection_owner (id integer NOT NULL, user_id uuid NOT NULL,CHECK ((id = 1)), PRIMARY KEY (id), FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE RESTRICT, UNIQUE (user_id)); alter table public.collection_owner enable row level security; revoke all on public.collection_owner from public,anon,authenticated,service_role;
create table public.collection_private (id integer NOT NULL, payload jsonb NOT NULL, revision integer DEFAULT 0 NOT NULL,CHECK ((id = 1)), PRIMARY KEY (id)); alter table public.collection_private enable row level security; revoke all on public.collection_private from public,anon,authenticated,service_role;
create table public.card_metadata_cache (id smallint DEFAULT 1 NOT NULL, metadata jsonb DEFAULT '{}'::jsonb NOT NULL, not_found jsonb DEFAULT '{}'::jsonb NOT NULL, lease_until timestamp with time zone DEFAULT '-infinity'::timestamp with time zone NOT NULL, next_fetch_at timestamp with time zone DEFAULT '-infinity'::timestamp with time zone NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL,CHECK ((id = 1)), PRIMARY KEY (id)); alter table public.card_metadata_cache enable row level security; revoke all on public.card_metadata_cache from public,anon,authenticated,service_role;
create table public.scryfall_gate (id integer NOT NULL, next_at timestamp with time zone DEFAULT '-infinity'::timestamp with time zone NOT NULL,CHECK ((id = 1)), PRIMARY KEY (id)); alter table public.scryfall_gate enable row level security; revoke all on public.scryfall_gate from public,anon,authenticated,service_role;
create table public.card_art_leases (key text NOT NULL, token uuid NOT NULL, expires_at timestamp with time zone NOT NULL,PRIMARY KEY (key)); alter table public.card_art_leases enable row level security; revoke all on public.card_art_leases from public,anon,authenticated,service_role;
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
create policy "any visitor may read public snapshot" on public.collection_public for SELECT to anon,authenticated using (true);
create policy "owner can see their identity" on public.collection_owner for SELECT to authenticated using ((( SELECT auth.uid() AS uid) = user_id));
create policy "owner can read private snapshot" on public.collection_private for SELECT to authenticated using (( SELECT is_collection_owner() AS is_collection_owner));
create policy "Visitors can read cached card characteristics" on public.card_metadata_cache for SELECT to anon,authenticated using ((id = 1));
grant INSERT on public.collection_public to service_role;
grant SELECT on public.collection_public to service_role;
grant UPDATE on public.collection_public to service_role;
grant DELETE on public.collection_public to service_role;
grant TRUNCATE on public.collection_public to service_role;
grant REFERENCES on public.collection_public to service_role;
grant TRIGGER on public.collection_public to service_role;
grant SELECT on public.collection_public to anon;
grant SELECT on public.collection_public to authenticated;
grant INSERT on public.collection_owner to service_role;
grant SELECT on public.collection_owner to service_role;
grant UPDATE on public.collection_owner to service_role;
grant DELETE on public.collection_owner to service_role;
grant TRUNCATE on public.collection_owner to service_role;
grant REFERENCES on public.collection_owner to service_role;
grant TRIGGER on public.collection_owner to service_role;
grant SELECT on public.collection_owner to authenticated;
grant INSERT on public.collection_private to service_role;
grant SELECT on public.collection_private to service_role;
grant UPDATE on public.collection_private to service_role;
grant DELETE on public.collection_private to service_role;
grant TRUNCATE on public.collection_private to service_role;
grant REFERENCES on public.collection_private to service_role;
grant TRIGGER on public.collection_private to service_role;
grant SELECT on public.collection_private to authenticated;
grant INSERT on public.card_metadata_cache to service_role;
grant SELECT on public.card_metadata_cache to service_role;
grant UPDATE on public.card_metadata_cache to service_role;
grant DELETE on public.card_metadata_cache to service_role;
grant TRUNCATE on public.card_metadata_cache to service_role;
grant REFERENCES on public.card_metadata_cache to service_role;
grant TRIGGER on public.card_metadata_cache to service_role;
grant INSERT on public.scryfall_gate to service_role;
grant SELECT on public.scryfall_gate to service_role;
grant UPDATE on public.scryfall_gate to service_role;
grant DELETE on public.scryfall_gate to service_role;
grant TRUNCATE on public.scryfall_gate to service_role;
grant REFERENCES on public.scryfall_gate to service_role;
grant TRIGGER on public.scryfall_gate to service_role;
grant INSERT on public.card_art_leases to service_role;
grant SELECT on public.card_art_leases to service_role;
grant UPDATE on public.card_art_leases to service_role;
grant DELETE on public.card_art_leases to service_role;
grant TRUNCATE on public.card_art_leases to service_role;
grant REFERENCES on public.card_art_leases to service_role;
grant TRIGGER on public.card_art_leases to service_role;
revoke all on function public.is_collection_owner() from public,anon,authenticated,service_role;
revoke all on function mtg_internal.public_snapshot(jsonb) from public,anon,authenticated,service_role;
revoke all on function public.publish_collection(jsonb,integer) from public,anon,authenticated,service_role;
revoke all on function public.scryfall_take() from public,anon,authenticated,service_role;
revoke all on function public.scryfall_cooldown(integer) from public,anon,authenticated,service_role;
revoke all on function public.claim_card_art(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.is_collection_owner() to service_role;
grant execute on function public.is_collection_owner() to authenticated;
grant execute on function public.publish_collection(jsonb,integer) to service_role;
grant execute on function public.publish_collection(jsonb,integer) to authenticated;
grant execute on function public.scryfall_take() to service_role;
grant execute on function public.scryfall_cooldown(integer) to service_role;
grant execute on function public.claim_card_art(text,uuid) to service_role;
insert into public.scryfall_gate(id) values(1); insert into public.card_metadata_cache(id) values(1); insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('mtg-art-cache','mtg-art-cache',true,5242880,array['image/jpeg','image/webp','image/png']);
