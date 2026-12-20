# K-POP HAVEN PH

React, Vite and TypeScript storefront and workforce workspace. All data comes from your Supabase project. Payments are simulated; no money moves.

## Run locally

Use Node 26 and pnpm 10.34.10. Copy `.env.example` to `.env` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Apply the migrations in `supabase/migrations` to the project first.

```text
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm dev
```

With Chrome installed, `pnpm test:auth:browser` runs the connected flows against a mock server.

## Builds

`pnpm build` writes the site to `dist/`. vercel.json still points at the removed offline preview build and must be updated before deploying there.

Keep environment files, operator tools and private handoff materials outside version control. The migration directory records existing history. Review the intended target, permissions and recovery plan before any separately authorized database work.
