# K-POP HAVEN PH

React, Vite and TypeScript storefront and workforce workspace. The local preview uses fictional customers, Staff, Administrators and branch Managers. It does not process real payments.

## Run locally

Use Node 26.15.0 and pnpm 10.34.10. Start with no local environment file or inherited connection settings.

```text
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm dev
```

Open http://localhost:5173/ or /admin/login. Choose and confirm a fictional account. Standard pickup offers Bacolod, Talisay and Silay. Use the simulated flows only.

With Chrome installed, run `pnpm test:browser` and `pnpm test:admin:browser` against the local preview. Stop the development server before running `pnpm test:auth:browser` and `node tests/internal-readonly-demo.browser.mjs` separately. These two suites start their own mock servers.

## Builds

- `pnpm build:vercel` produces an offline preview in `dist-vercel/`. Its backend adapter and security policy exclude backend access. Git deployment is disabled in vercel.json.
- `pnpm build:presentation` produces the separate presentation preview.
- `pnpm build` uses normal Vite configuration. A connected environment requires separate authorization, configuration and acceptance.

Keep environment files, operator tools and private handoff materials outside version control. The migration directory records existing history. Review the intended target, permissions and recovery plan before any separately authorized database work.
