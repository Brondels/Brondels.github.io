create or replace function mtg_internal.validate_collection(p jsonb) returns void language plpgsql set search_path='' as $$
declare c jsonb; v jsonb; k text;
begin
 if jsonb_typeof(p) is distinct from 'object' or p->'version' is distinct from '1'::jsonb or jsonb_typeof(p->'cards') is distinct from 'array' or octet_length(p::text)>1800000 then raise exception 'Invalid collection payload'; end if;
 if jsonb_array_length(p->'cards')>10000 then raise exception 'Too many cards'; end if;
 for c in select value from jsonb_array_elements(p->'cards') loop
 if jsonb_typeof(c) is distinct from 'object' or jsonb_typeof(c->'n') is distinct from 'string' or length(btrim(c->>'n')) not between 1 and 300 or jsonb_typeof(c->'s') is distinct from 'string' or (c->>'s') !~ '^[A-Za-z0-9]{2,12}$' or jsonb_typeof(c->'c') is distinct from 'string' or length(btrim(c->>'c')) not between 1 and 80 or jsonb_typeof(c->'f') is distinct from 'string' or (c->>'f') not in ('','*F*','*E*') or jsonb_typeof(c->'q') is distinct from 'number' then raise exception 'Invalid card'; end if;
 if (c->>'q')::numeric not between 1 and 9007199254740991 or trunc((c->>'q')::numeric)<>(c->>'q')::numeric then raise exception 'Invalid quantity'; end if;
 if c ? 'offer' and jsonb_typeof(c->'offer') is distinct from 'boolean' then raise exception 'Invalid offer'; end if;
 end loop;
 foreach k in array array['prices','sf','metadata'] loop
 if p ? k and jsonb_typeof(p->k) is distinct from 'object' then raise exception 'Invalid map: %',k; end if;
 end loop;
 for v in select value from jsonb_each(coalesce(p->'prices','{}'::jsonb)) loop
 if jsonb_typeof(v) is distinct from 'number' or v::text::numeric<0 then raise exception 'Invalid price'; end if;
 end loop;
 if p ? 'hidePrices' and jsonb_typeof(p->'hidePrices') is distinct from 'boolean' then raise exception 'Invalid privacy flag'; end if;
 if p ? 'rate' then
 if jsonb_typeof(p->'rate') not in ('string','number') or (p->>'rate') !~ '^[0-9]+(\.[0-9]+)?$' then raise exception 'Invalid rate'; end if;
 if (p->>'rate')::numeric<=0 then raise exception 'Invalid rate'; end if;
 end if;
end $$;
revoke all on function mtg_internal.validate_collection(jsonb) from public,anon,authenticated,service_role;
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
       'colors', v->'colors', 'identity', v->'identity', 'mv', v->'mv', 'fetchedAt', v->'fetchedAt', 'type', v->'type', 'rarity', v->'rarity'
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
 perform mtg_internal.validate_collection(p);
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

