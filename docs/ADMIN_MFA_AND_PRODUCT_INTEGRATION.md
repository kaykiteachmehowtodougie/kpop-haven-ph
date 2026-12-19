# Administrator access and catalog integration

## Release boundary

These local changes have no migration or deployment. The public site continues to use its previously deployed offline build. A future offline build shows a small Demo Mode label, fictional data and simulated transactions. Its role confirmations and two-step preview are fictional. The restricted internal demo still uses its dedicated read-only routes and access RPC. A normal connected build identifies the environment only after read_application_environment matches. That check alone does not certify backend acceptance.

## Connected sign-in

1. Open /admin/login. Enter a provisioned employee email and password. The existing signInWithPassword action calls Supabase Auth. A password session permits verification only for an Administrator.
2. AuthProvider calls read_account_access. Keep the standard lookup restricted until its intended caller contract is approved. Do not point it at the internal demo lookup. Disabled, unknown and unsupported roles stay blocked. Staff keep existing branch checks and do not inherit Administrator MFA.
3. The new client expects public.read_admin_assurance() with no arguments and a scalar text result. This is a proposed backend dependency absent from the supplied migrations. Missing, denied or unexpected results block Administrator access. The password session must never independently authorize protected data.
4. The server may return challenge for an active enrolled Administrator, or enroll only for an independently authorized initial setup. The client uses listFactors, enroll with TOTP for setup, then challengeAndVerify. The first verified TOTP device is used for normal challenges. The QR is rendered in memory only. Never log or screenshot setup, codes or session material.
5. After successful verification, the provider rechecks membership, server assurance and the SDK currentLevel for the current token. Only verified plus aal2 grants the normal Administrator role. Focus, refresh, session changes and protected URL navigation recheck the contract. Failed verification keeps access closed. Sign out clears the local Supabase session. Follow the recovery procedure below for all-device revocation.

## Server implementation contract for review

Do not execute migrations from this note. Establish an isolated project, reconcile all 35 migrations, verify backup restoration, and obtain separate authorization. Do not relax the internal demo hook or function grants.

The existing kph_private.is_admin checks verified active membership. It lacks a second-factor predicate. Separate initial membership eligibility from privileged authorization to avoid a circular requirement before MFA. Use the authenticated server identity and signed token claims. Never accept an actor, role, assurance, organization or store supplied by a browser as proof.

| Trusted backend condition | read_admin_assurance result | Privileged operations |
| --- | --- | --- |
| Wrong environment, missing or expired session, recovery, disabled employee, wrong store, missing permission or uncertain state | Deny | Deny |
| Active Administrator without a verified TOTP and without independently approved bootstrap | Deny | Deny |
| Same eligible employee with short-lived, single-use setup authorization bound to verified identity and session | enroll | Deny |
| Verified TOTP exists but current session has no valid TOTP assurance | challenge | Deny |
| Live eligible session with verified matching TOTP and signed aal2 assurance | verified | Allow only specific assigned capabilities |

Implement the decision as an audited server operation with a fixed search path, qualified objects and narrow execution rights. Verify issuer, scope, active session, factor and method against the approved project's actual Auth schema. Require both the existing identity checks and assurance at each privileged boundary. Cover direct tables, RLS USING and WITH CHECK, security-definer RPCs, reports, branch helpers, signed image issuance, uploads, deletion and Storage policies. Check custom paths that query work_memberships directly. Keep Staff permissions separate. Do not enable the new client contract until direct password-only calls are denied server-side. The client gate alone cannot enforce this. Protect first enrollment at the Auth and server boundaries against unapproved factor registration. Never issue enrollment based solely on absence of a factor.

**Recovery.** A lost device requires independent identity verification by the security owner. Suspend access, revoke sessions, audit the reset, retire the lost factor, grant a time-limited enrollment window and reverify TOTP. Remove abandoned unverified factors through a reviewed procedure. Password reset alone must not restore privileged access. Preserve server rate limits and alert on repeated failures. Verify expiry, resend, failed logout and parallel-session behavior in staging.

## Product lifecycle

| Operation | Existing path and required checks |
| --- | --- |
| Create or edit | ConnectedProductForm retains product and variant IDs, validates names, normalized unique SKUs, PHP prices in centavos, category, artist, description, supplier, default variant and sellability. Duplicate submission is locked during save. |
| Scope and type | Merch type uses the category and display-only flag. The current listing RPC has no independent product-type or store parameter. Before enabling shared stores, derive KPOP / kph from approved server membership and request context, map each product and branch to that store and reject foreign IDs. Agree any separate type taxonomy before extending the contract. |
| Media | stage_catalog_images reserves paths. catalog-media validates file format and uploads to catalog-images. save_catalog_listing_gallery calls save_catalog_listing and writes gallery metadata transactionally. Reuse successful uploads on retry. Verify signed URL expiry, collision handling, previous gallery comparison and private bucket permissions. |
| Cleanup | claim_catalog_image_cleanup returns eligible unused objects for Storage removal. Confirm no live references before deletion. Test cancellation, partial upload, timeout after commit and cleanup retry. Arrange an approved periodic orphan reconciliation for abandoned browser sessions. Database rollback alone cannot remove Storage bytes. |
| Stock | Inventory is a separate step before publication. Use ConnectedStockControl per variant for Bacolod, Talisay and Silay. adjust_inventory carries an operation key. Confirm stock less reservations, audited movements and server branch authorization. |
| Visibility | Explicitly publish through set_catalog_publication. Archive through archive_catalog_product. The public service consumes read_storefront_catalog, variant availability and signed media. Cross-tab messages carry only a refresh hint. The existing focus and timer refresh remain. Stale or unavailable selections must stay blocked. Server review_checkout and submit_checkout must recheck branch stock and price atomically. |

No new localStorage persistence or duplicate catalog was introduced. The preview cannot prove durable writes. Test in two authenticated browsers and an independent customer session. Confirm one durable listing after a retry, all images and variants after reload, correct price after edit, stock isolation, sold-out refusal, immediate removal on refreshed unpublish, restricted employee denial, and absence of abandoned files after cleanup. Keep payments disabled.

## Local evidence and staging gates

The local run passed type checking, ESLint, both Vite builds, 311 default tests and 21 focused tests (17 overlap the default suite). Administrator, storefront, connected mock and internal read-only Chrome suites passed. The migration inventory still matched all 35 files. After final duplicate notice cleanup, ESLint and both builds including type checking passed again. Fresh Chrome checks found one 21-pixel indicator, no duplicate workspace notice and no horizontal overflow at 320 and 1440 pixels on /admin/login and /checkout in both builds. Hosted behavior has not changed.

The initial isolated suite was missing the shared development pickup worker and an early browser run started before the offline dependency install completed. Both were rerun with the prerequisites present. A test that expected the dashboard after navigation to protected inventory was corrected to verify the inventory return and then a separate fresh sign-in to the dashboard.

The [rollback-only assurance matrix](../tests/admin-assurance-contract.sql) defines 13 decisions in a disposable local PostgreSQL runtime. It models trusted inputs and creates no persistent policy. The [connected browser suite](../tests/auth.browser.mjs) mocks password sign-in, a denied assurance lookup, an inconsistent password-only level, direct navigation, failed challenge, sign-out, enrollment, QR rendering and successful TOTP. The same suite checks retry after upload, duplicate submission, price edits, variant media, unavailable buying and unpublish. The [notification tests](../tests/catalog-changes.test.mjs) check the data-free signal and listener disposal.

Before enabling a staging Administrator, collect these redacted results from an isolated approved environment.

1. With the same synthetic employee, compare the server's role, active session and assurance before and after enrollment. Verify a password-only session receives no protected data through direct queries, RPCs or Storage. A successful UI redirect is insufficient evidence.
2. Verify approval expires, is session-bound and cannot be reused. Confirm the Auth service denies unapproved enrollment and treats lost factors as recovery cases. Test rejected, expired and replayed codes under server limits. Require another challenge after logout. Confirm archived users, disabled employees and revoked factors lose access.
3. Confirm published inventory changes in Bacolod, Talisay and Silay across independent clients. Verify assigned branch restrictions and refusal of foreign-store product and media IDs. Reconcile stock and movement counts against accepted adjustments. Inspect the cleanup queue after a cancelled draft and after a confirmed save.
4. Retain actor aliases, test build, timestamp, expected and actual decision, redacted audit event and reviewer. Do not collect QR images, OTPs, private files, credentials or session tokens.

## Verification commands

Use Node 26.15.0 and pnpm 10.34.10 in a clean source copy including supabase/functions/_shared and no private environment files. Run pnpm run typecheck, pnpm run lint, pnpm test, pnpm run build and pnpm run build:vercel. Run pnpm run test:auth:browser against its loopback mock only. Serve the standard blank-config build locally and set KPH_TEST_ORIGIN to its loopback origin for pnpm run test:admin:browser and pnpm run test:browser. Run node tests/internal-readonly-demo.browser.mjs separately. Do not use the hosted auth script for local acceptance.

Run node --test tests/auth-rules.test.mjs tests/mfa-preview.test.mjs tests/integration-health.test.mjs tests/catalog-changes.test.mjs for focused checks. The catalog and integration health tests are separate from the default suite. Use only a new in-memory PGlite instance for the assurance matrix.
