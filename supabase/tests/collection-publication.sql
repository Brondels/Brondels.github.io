-- Run on a disposable Supabase test database as the database administrator.
BEGIN;
DO $$
BEGIN
 IF EXISTS (SELECT FROM public.collection_owner) THEN
  RAISE EXCEPTION 'This test requires an isolated database without a configured owner';
 END IF;
END $$;

INSERT INTO auth.users (id) VALUES ('11000000-0000-4000-8000-000000000001');
INSERT INTO public.collection_owner (id, user_id)
VALUES (1, '11000000-0000-4000-8000-000000000001');
INSERT INTO auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
VALUES ('11000000-0000-4000-8000-000000000002', '11000000-0000-4000-8000-000000000001', 'totp', 'verified', now(), now());

INSERT INTO public.collection_public (id, payload, revision)
VALUES (1, '{"version":1,"cards":[],"metadata":{}}', 0)
ON CONFLICT (id) DO NOTHING;

SET LOCAL ROLE anon;
DO $$
BEGIN
 IF NOT EXISTS (SELECT FROM public.collection_public WHERE id = 1) THEN
  RAISE EXCEPTION 'Anonymous catalogue row unavailable';
 END IF;
 BEGIN
  IF EXISTS (SELECT FROM public.collection_private) THEN
   RAISE EXCEPTION 'Anonymous role can read private rows';
  END IF;
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);
DO $$
BEGIN
 IF public.is_collection_owner() THEN
  RAISE EXCEPTION 'Owner with verified MFA was admitted at AAL1';
 END IF;
END $$;
SELECT set_config('request.jwt.claims', '{"sub":"11000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
DO $$
DECLARE
 prior integer := coalesce((SELECT revision FROM public.collection_private WHERE id = 1), 0);
 fixture jsonb := '{"version":1,"cards":[{"n":"Sol Ring","s":"CMM","c":"396","f":"","q":2,"offer":"sell"}],"prices":{"fixture":123},"metadata":{"cmm/396":{"colors":[],"identity":[],"mv":1,"type":"Artifact","rarity":"uncommon","fetchedAt":1796893943665}}}';
 visible jsonb;
BEGIN
 IF NOT public.is_collection_owner() THEN
  RAISE EXCEPTION 'Owner at AAL2 could not publish';
 END IF;
 PERFORM public.publish_collection(fixture, prior);
 BEGIN
  PERFORM public.publish_collection(fixture, prior);
  RAISE EXCEPTION 'Stale publication succeeded';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Revision conflict: reload first' THEN RAISE; END IF;
 END;
 SELECT payload INTO STRICT visible FROM public.collection_public WHERE id = 1 AND revision = prior + 1;
 IF visible ? 'prices' OR visible #>> '{cards,0,offer}' IS DISTINCT FROM 'sell'
  OR visible #> '{metadata,cmm/396}' IS DISTINCT FROM fixture #> '{metadata,cmm/396}'
  OR NOT EXISTS (SELECT FROM public.collection_private WHERE id = 1 AND revision = prior + 1 AND payload = fixture) THEN
  RAISE EXCEPTION 'Public or private snapshot mismatch';
 END IF;
END $$;
RESET ROLE;
SELECT 'QA-004/005/006 SQL checks passed' AS result;
ROLLBACK;
