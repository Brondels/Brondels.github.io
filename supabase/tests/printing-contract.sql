BEGIN;
DO $$
DECLARE
 card jsonb := '{"n":"Sol Ring","s":"CMM","c":"396★","f":"","q":1}';
 valid jsonb := jsonb_build_object('version',1,'cards',jsonb_build_array(card));
 bad jsonb;
BEGIN
 PERFORM mtg_internal.validate_collection(valid);
 FOR bad IN SELECT * FROM (VALUES
 (jsonb_set(valid,'{cards,0,s}','"ABCDEFGHI"')),
 (jsonb_set(valid,'{cards,0,c}','"1234567890123456789012345"')),
 (jsonb_set(valid,'{cards,0,c}','"12/3"')),
 (jsonb_set(valid,'{cards}',jsonb_build_array(card,card))),
 (valid || '{"metadata":{"x":{"colors":[{}],"identity":[],"mv":1,"rarity":"rare","type":"Artifact"}}}'::jsonb),
 (valid || '{"sf":{"x":{"usd":-1,"date":"2026-12-10"}}}'::jsonb)
 ) AS cases(payload) LOOP
  BEGIN
   PERFORM mtg_internal.validate_collection(bad);
  EXCEPTION WHEN raise_exception THEN CONTINUE;
  END;
  RAISE EXCEPTION 'Invalid fixture was accepted: %',bad;
 END LOOP;
END $$;
SELECT 'printing contract: 7/7' AS result;
ROLLBACK;
