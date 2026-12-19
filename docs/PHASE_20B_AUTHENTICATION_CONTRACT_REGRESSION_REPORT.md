# Phase 20B · Local authentication contract regression report

## Scope and baseline

The comparison used main merge aede38c980611f9aad092066977eb048369acb2a (PR #1). Its tree matched the PR head. Of 329 compared application, test and configuration files, the only pre-existing difference was a local package.json script for hosted authentication testing. It was left unchanged and unused. All 35 migration hashes matched the inventory.

The following changes are local. No login layout, valid sign-in workflow, production setting, migration or hosted build changed. No Supabase connection or database test was performed.

## Fixes and evidence

| Contract | Local result |
| --- | --- |
| Environment mismatch | An explicit internal demo request outside development could reach the blank loopback preview path. The resolver now checks that request first. Partial and mismatched configuration block login. |
| Unauthorized lookup | A mocked read_account_access denial (403) blocks protected views. No alternate privileged lookup or fixture session is used. |
| Customer verification | Unverified users remain blocked. Only an explicit null customer ID for a verified customer permits initialization. The successful fixture initializes once across callback and reload. Missing ID and rejected initialization stay blocked. |
| Disabled employee | The restricted response on focus removes workspace access. This relies on the server reporting deactivation. |
| Missing assignments | Staff with no branches are restricted. Malformed or unknown workforce branch codes are rejected. Admin may have organization-wide scope. |
| Manager | Unsupported connected roles cannot open the workspace. Existing fictional Manager previews remain separate. |
| Session lifetime | Expiration, failed refresh, logout and reload preserve protected route boundaries. |
| Preview isolation | Denied identities and expired sessions cannot fall through to fictional accounts. Explicit local preview and offline builds remain available. |
| Administrator MFA | Preview checks cover absolute expiration, revocation across sessions and a fresh challenge on subsequent login. These checks simulate assurance. |

The service changes are in src/services/auth-rules.ts (mode and role validation), src/services/supabase.ts (mode selection) and src/services/AuthProvider.tsx (account response and initialization checks). Regression coverage lives in tests/auth-rules.test.mjs, tests/mfa-preview.test.mjs and tests/auth.browser.mjs.

## Verification

- npm run typecheck and npm run lint passed.
- npm test passed 311 tests with zero failures, cancellations or skips. The focused auth and MFA subset passed 17 tests, included in that total.
- npm run build:vercel passed with a temporary output directory.
- Local Chrome ran tests/admin.browser.mjs, tests/storefront.browser.mjs and tests/internal-readonly-demo.browser.mjs against an isolated offline build. All three passed.
- node tests/auth.browser.mjs passed in Chrome with a loopback mock server, including the final malformed-response case. All four browser suites exited successfully.

## Super Admin follow-up

1. Obtain separate staging approval. Verify the intended isolated target against the owner’s project record for kpop-haven-ph-dev (bsmynbdrzqjszrouueiy). Compare migration history and prove backup restoration before separately authorized database work.
2. Resolve the restricted read_account_access contract with the database owner. Preserve internal-demo restrictions. Review effective RPC execution rights, privileged function scope and RLS for customer ownership, disabled employees and cross-branch access. Keep Manager denied until an approved server role and branch policy exist.
3. Use synthetic staging accounts to verify email delivery, confirmation, recovery, concurrent initialization, archived customer handling and denial after access changes. Verify real session revocation and server-enforced Administrator MFA on privileged operations.
4. Record redacted results by build and actor before connected acceptance. Keep production, transactions and deployment outside this phase.
