-- Run with psql -v ON_ERROR_STOP=1 against a database with the validation migration.
BEGIN;
create or replace function pg_temp.check_collection(p jsonb) returns text language plpgsql as $$begin perform mtg_internal.validate_collection(p); return 'accepted'; exception when others then return sqlerrm; end$$;
CREATE TEMP TABLE qa_collection_results ON COMMIT DROP AS
with base as (select '{"version":1,"cards":[{"n":"Sol Ring","s":"CMM","c":"396","f":"","q":2}]}'::jsonb p)
select label, pg_temp.check_collection(test) as actual from base cross join lateral (values
('basic',p),('decimal rate',p || '{"rate":"83.7995"}'),('sell offer',jsonb_set(p,'{cards,0,offer}','"sell"')),('trade offer',jsonb_set(p,'{cards,0,offer}','"trade"')),('empty offer',jsonb_set(p,'{cards,0,offer}','""')),('fractional quantity',jsonb_set(p,'{cards,0,q}','1.5')),('unknown offer',jsonb_set(p,'{cards,0,offer}','"auction"')),('boolean offer',jsonb_set(p,'{cards,0,offer}','true'))) as cases(label,test);
DO $$
BEGIN
 IF (SELECT count(*) FROM qa_collection_results WHERE actual = 'accepted' AND label IN ('basic', 'decimal rate', 'sell offer', 'trade offer', 'empty offer')) <> 5
 OR (SELECT count(*) FROM qa_collection_results WHERE actual = 'Invalid offer' AND label IN ('unknown offer', 'boolean offer')) <> 2
 OR NOT EXISTS (SELECT 1 FROM qa_collection_results WHERE label = 'fractional quantity' AND actual = 'Invalid quantity') THEN
  RAISE EXCEPTION 'Collection validation regression: %', (SELECT jsonb_agg(to_jsonb(r)) FROM qa_collection_results r);
 END IF;
END $$;
TABLE qa_collection_results;
ROLLBACK;
