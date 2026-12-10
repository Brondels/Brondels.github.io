do $$ declare x jsonb; n int:=0; begin
perform mtg_internal.validate_collection('{"version":1,"cards":[{"n":"Sol Ring","s":"CMM","c":"396","f":"","q":2}],"rate":"83.7995"}');
foreach x in array array[null::jsonb,'{}'::jsonb,'{"version":1,"cards":null}'::jsonb,'{"version":1,"cards":[{}]}'::jsonb,'{"version":1,"cards":[{"n":"Sol Ring","s":"CMM","c":"396","f":"","q":-1}]}'::jsonb,'{"version":1,"cards":[],"prices":{"a":-1}}'::jsonb,'{"version":1,"cards":[],"rate":0}'::jsonb] loop
begin perform mtg_internal.validate_collection(x); exception when raise_exception then n:=n+1; end;
end loop;
if n<>7 then raise exception 'Expected 7 rejections, got %',n; end if;
if mtg_internal.public_snapshot('{"cards":[],"metadata":{"a":{"colors":[],"identity":["U"],"mv":2,"fetchedAt":123,"type":"Creature","rarity":"rare","secret":42}}}') #> '{metadata,a}' is distinct from '{"colors":[],"identity":["U"],"mv":2,"fetchedAt":123,"type":"Creature","rarity":"rare"}'::jsonb then raise exception 'Metadata contract failed'; end if;
end $$; select 'PASS: 1 valid, 7 invalid, metadata allowlist' as result;