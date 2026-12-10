CREATE OR REPLACE FUNCTION mtg_internal.validate_collection(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c jsonb; v jsonb; k text;
begin
 if jsonb_typeof(p) is distinct from 'object' or p->'version' is distinct from '1'::jsonb or jsonb_typeof(p->'cards') is distinct from 'array' or octet_length(p::text)>1800000 then raise exception 'Invalid collection payload'; end if;
 if jsonb_array_length(p->'cards')>10000 then raise exception 'Too many cards'; end if;
 for c in select value from jsonb_array_elements(p->'cards') loop
 if jsonb_typeof(c) is distinct from 'object' or jsonb_typeof(c->'n') is distinct from 'string' or length(btrim(c->>'n')) not between 1 and 300 or jsonb_typeof(c->'s') is distinct from 'string' or (c->>'s') !~ '^[A-Za-z0-9]{2,8}$' or jsonb_typeof(c->'c') is distinct from 'string' or (c->>'c') !~ '^[[:alnum:]_.★-]{1,24}$' or jsonb_typeof(c->'f') is distinct from 'string' or (c->>'f') not in ('','*F*','*E*') or jsonb_typeof(c->'q') is distinct from 'number' then raise exception 'Invalid card'; end if;
 if (c->>'q')::numeric not between 1 and 100000 or trunc((c->>'q')::numeric)<>(c->>'q')::numeric then raise exception 'Invalid quantity'; end if;
 if c ? 'offer' and (
  jsonb_typeof(c->'offer') is distinct from 'string' or (c->>'offer') not in ('','sell','trade')
 ) then
  raise exception 'Invalid offer';
 end if;
 end loop;
 if exists (select 1 from jsonb_array_elements(p->'cards') item group by lower(btrim(item->>'n')),lower(item->>'s'),lower(item->>'c'),item->>'f' having count(*)>1) then
  raise exception 'Duplicate printing';
 end if;
 foreach k in array array['prices','sf','metadata'] loop
 if p ? k and jsonb_typeof(p->k) is distinct from 'object' then raise exception 'Invalid map: %',k; end if;
 end loop;
 for v in select value from jsonb_each(coalesce(p->'prices','{}'::jsonb)) loop
 if jsonb_typeof(v) is distinct from 'number' or v::text::numeric not between 0 and 100000000 then raise exception 'Invalid price'; end if;
 end loop;
 for v in select value from jsonb_each(coalesce(p->'metadata','{}')) loop
  if jsonb_typeof(v) is distinct from 'object' or jsonb_typeof(v->'type') is distinct from 'string' or btrim(v->>'type')='' or
     coalesce(v->>'rarity','') not in ('common','uncommon','rare','mythic','special','bonus') or
     jsonb_typeof(v->'mv') is distinct from 'number' or (v->>'mv')::numeric not between 0 and 1000000 then raise exception 'Invalid metadata'; end if;
  foreach k in array array['colors','identity'] loop
   if jsonb_typeof(v->k) is distinct from 'array' then raise exception 'Invalid colors'; end if;
   if exists (select 1 from jsonb_array_elements_text(v->k) x where x is null or x not in ('W','U','B','R','G')) or
      jsonb_array_length(v->k) <> (select count(distinct x) from jsonb_array_elements_text(v->k) x) then raise exception 'Invalid colors'; end if;
  end loop;
  if v ? 'fetchedAt' and (jsonb_typeof(v->'fetchedAt') is distinct from 'number' or (v->>'fetchedAt')::numeric not between 0 and floor(extract(epoch from clock_timestamp())*1000) or trunc((v->>'fetchedAt')::numeric)<>(v->>'fetchedAt')::numeric) then raise exception 'Invalid timestamp'; end if;
 end loop;
 for v in select value from jsonb_each(coalesce(p->'sf','{}')) loop
  if jsonb_typeof(v->'usd') is distinct from 'number' or (v->>'usd')::numeric not between 0 and 1000000 or jsonb_typeof(v->'date') is distinct from 'string' or
     (v->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char((v->>'date')::date,'YYYY-MM-DD')<>(v->>'date') then raise exception 'Invalid price history'; end if;
 end loop;
 if p ? 'hidePrices' and jsonb_typeof(p->'hidePrices') is distinct from 'boolean' then raise exception 'Invalid privacy flag'; end if;
 if p ? 'rate' then
 if jsonb_typeof(p->'rate') not in ('string','number') or (p->>'rate') !~ '^[0-9]+(\.[0-9]+)?$' then raise exception 'Invalid rate'; end if;
 if (p->>'rate')::numeric<=0 or (p->>'rate')::numeric>10000 then raise exception 'Invalid rate'; end if;
 end if;
end $function$;

