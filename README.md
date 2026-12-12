# K-POP HAVEN PH

Independent React, Vite and TypeScript storefront and workspace. Run the commands in this application directory with Node 26.15.0 and pnpm 10.34.10.

```text
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Use `pnpm dev` for local development or `pnpm preview` to inspect the build in `dist/`. Demo mode needs no environment settings. For an authorized connected setup, copy `.env.example` to private `.env.local` and set both URL variables to the same approved Supabase endpoint. Set the public publishable key for that project. Keep server secrets and operational data outside the application checkout. Existing Auth callback handling is restricted to local development.

`supabase/migrations/` contains the schema changes. Local automatic seeding is disabled in this source export. The connected checkout retains development restrictions. The included catalog placeholder replaces reference photos in the demo catalog.

Netlify Free is the planned frontend host. A hosted release requires separate approval, production environment review, and verification of the SPA fallback and customer workflows.
