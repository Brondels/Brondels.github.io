BEGIN;
DO $$
DECLARE
 card jsonb := '{"n":"Sol Ring","s":"CMM","c":"396★","f":"","q":1}';
 valid jsonb := jsonb_build_object('version',1,'cards',jsonb_build_array(card));
 bad jsonb;
 sample_meta jsonb := '{"colors":[],"identity":[],"mv":1,"rarity":"rare","type":"Artifact"}';
 future bigint := floor(extract(epoch from clock_timestamp())*1000)::bigint + 86400000;
BEGIN
 PERFORM mtg_internal.validate_collection(valid);
 PERFORM mtg_internal.validate_collection(jsonb_set(valid,'{cards,0,q}','100000') ||
  '{"rate":10000,"prices":{"x":100000000},"sf":{"x":{"usd":1000000,"date":"2024-02-29"}},"metadata":{}}'::jsonb ||
  jsonb_build_object('metadata',jsonb_build_object('half',sample_meta||'{"mv":0.5,"fetchedAt":0}'::jsonb,'gleemax',sample_meta||'{"mv":1000000}'::jsonb)));
 PERFORM mtg_internal.validate_collection(valid || '{"rate":0.0000001}'::jsonb);
 FOR bad IN SELECT * FROM (VALUES
 (jsonb_set(valid,'{cards,0,s}','"ABCDEFGHI"')),
 (jsonb_set(valid,'{cards,0,c}','"1234567890123456789012345"')),
 (jsonb_set(valid,'{cards,0,c}','"12/3"')),
 (jsonb_set(valid,'{cards}',jsonb_build_array(card,card))),
 (valid || '{"metadata":{"x":{"colors":[{}],"identity":[],"mv":1,"rarity":"rare","type":"Artifact"}}}'::jsonb),
 (valid || '{"sf":{"x":{"usd":-1,"date":"2026-12-10"}}}'::jsonb),
 (jsonb_set(valid,'{cards,0,q}','100001')),
 (valid || '{"prices":{"x":100000000.01}}'::jsonb),
 (valid || '{"sf":{"x":{"usd":1000000.01,"date":"2024-02-29"}}}'::jsonb),
 (valid || '{"rate":10000.0001}'::jsonb),
 (valid || '{"rate":0}'::jsonb),
 (valid || '{"metadata":{"x":{"colors":[],"identity":[],"mv":1000000.5,"rarity":"rare","type":"Artifact"}}}'::jsonb),
 (valid || jsonb_build_object('metadata',jsonb_build_object('x',sample_meta||jsonb_build_object('fetchedAt',future)))),
 (valid || jsonb_build_object('metadata',jsonb_build_object('x',sample_meta||'{"fetchedAt":1.5}'::jsonb))),
 (valid || jsonb_build_object('metadata',jsonb_build_object('x',sample_meta||'{"fetchedAt":"1"}'::jsonb)))
 ) AS cases(payload) LOOP
  BEGIN
   PERFORM mtg_internal.validate_collection(bad);
  EXCEPTION WHEN raise_exception THEN CONTINUE;
  END;
  RAISE EXCEPTION 'Invalid fixture was accepted: %',bad;
 END LOOP;
END $$;
SELECT 'printing contract: 18/18' AS result;
ROLLBACK;
