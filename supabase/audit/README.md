# Server audit snapshot

This directory documents the live application database without exporting user records or credentials.

- `rpc.sql`: live application RPC and internal helper definitions.
- `schema-and-permissions.json`: table columns, constraints, indexes, RLS policies, effective grants, schema access and image bucket configuration.
- `edge-deployments.json`: deployed Edge Function versions and JWT verification settings. Source is in `../functions/`.

These are audit snapshots, not executable migrations or a complete disaster-recovery backup. Supabase-managed Auth configuration, secret values, user identities, collection records and cached image bytes are intentionally excluded. The public image bucket is intentionally readable; the private collection is governed by database policies. Re-export after database or deployment changes. Do not execute rpc.sql blindly against production.
