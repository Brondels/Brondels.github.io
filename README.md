# Brondels’ Archive

Magic: The Gathering card collection powered by Supabase.

- Public catalogue: https://brondels.github.io/
- Owner dashboard: https://brondels.github.io/admin/

The site uses GitHub Pages (`main` branch, repository root). Public cards are retrieved from `collection_public` in Supabase; the administrative UI uses owner authentication and server-side authorization. `config.js` contains a publishable public key, not a secret/service-role key.

Original repository kept as backup: https://github.com/Brondels/mtg-collection
