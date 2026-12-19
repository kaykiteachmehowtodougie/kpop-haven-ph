# Services

Both frontend previews use local fixtures. The database API and fixtures are in [supabase/migrations](../../supabase/migrations), and [database.types.ts](database.types.ts) is generated from the approved hosted development schema. The official client initializes only for the approved development URL and publishable key. [Connected setup](../../docs/PHASE_6_AUTH_SETUP.md). Auth roles come from the access RPC. Connected profile and address data mount after the verified customer guard resolves.
