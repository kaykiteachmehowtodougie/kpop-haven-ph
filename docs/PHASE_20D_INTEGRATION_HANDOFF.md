# Phase 20D integration handoff

This change targets main and includes the Phase 20B commit from [PR #2](https://github.com/kaykiteachmehowtodougie/kpop-haven-ph/pull/2). Review the incremental change from a2fdf69 before deciding merge order. The owner retains merge and release authority. Keep the public preview on its existing deployment.

## Before any connection

1. Review [Phase 20B](PHASE_20B_AUTHENTICATION_CONTRACT_REGRESSION_REPORT.md) and the [Administrator and catalog contract](ADMIN_MFA_AND_PRODUCT_INTEGRATION.md). The SQL file under tests is a decision model only. No schema or policy change ships here.
2. Obtain separate authorization for an isolated staging target. Verify the project reference and restore evidence, compare the 35 migration files with effective schema and grants, and stop on drift. Do not replay the migrations.
3. Preserve restricted demo access. The ordinary client requires the matching server environment, approved origin and publishable key, a stable staging callback at /auth/callback and VITE_APP_ENV=staging. Leave VITE_INTERNAL_DEMO unset. The offline Vercel build cannot be connected by adding variables.

## Acceptance order

- **Identity.** Resolve read_account_access and enforce active employment, approved store and branch scope on the server. Supply read_admin_assurance only after protected operations independently require verified TOTP and aal2 for Administrators. Without it the Administrator workspace stays closed. Test Staff with assigned and unassigned branches and keep unsupported Manager access denied.
- **Recovery.** Require verified identity and limited enrollment approval. Test QR enrollment, wrong and expired codes, password recovery, revoked factors, logout and session expiry. Record redacted server decisions only.
- **Catalog.** Validate save_catalog_listing_gallery, private catalog-images uploads, cleanup, per-variant stock adjustments and publication. Confirm ownership is enforced for the store. Compare signed media, SKU prices, out-of-stock denial and unpublish behavior from another customer session. Verify persistence after reload and reconcile inventory movements.
- **Monitoring.** The optional [health utility](../scripts/integration-health.mjs) needs an approved staging harness and independent scope evidence. An empty read or a successful local mock does not establish tenant isolation. Keep credentials and session data out of logs.
- **Sign-off.** Return the tested revision, environment, expected and observed results, outstanding issues and restore checkpoint to the owner. Keep payments and external messaging disabled. Separate approval is required for any deployment.
