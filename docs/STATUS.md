# Current Status — CommerceFlow

Updated: 2026-12-24

| Field | Value |
| --- | --- |
| Production (`master`) | `69d1c47`: Sprint 7 and Phase 0 merged through #46 on 2026-12-23; Vercel and Render report their deployments of this commit as successful; the live check with the demo guide is still to be done (`https://khai-shop.vercel.app`) |
| Integration (`develop`) | `master` plus the order read change (S8-D04, #55) and documentation updates; the log-out feedback change (S8-D03, #54) once merged |
| Active work | Log-out feedback (S8-D03), branch `feature/logout-feedback`, pull request into `develop`; Phase 2 (Stripe sandbox) plan under review, implementation after the Product Owner's approval |

## Live system

Catalog, cart, guest and member checkout, order history, order tracking, sign-up, log-in and log-out work on the production site; see [DEPLOYMENT.md](DEPLOYMENT.md) for services and operations.

## Known limitations

- Administrator accounts are made by the Product Owner in the Neon console ([Administrator accounts](DEPLOYMENT.md#administrator-accounts), decision S5-D02, applied once, explicit confirmation pending).
- Product photos cannot be uploaded; image upload, customer self-cancellation, emails and real payments are not implemented.
- Free-tier API cold starts take about two minutes after 15 minutes without traffic (kept by decision S8-D02).
- Backlog B-10 and B-11 of the [Sprint 5 and 6 review](reviews/sprint-5-6-product-review.md) (B-12 is decided by S8-D02, B-13 is closed as historical, and B-14 to B-16 are done in Sprint 7, except editing a product's address and managing categories) and B-03, B-04, B-06 to B-08 of the [Sprint 4 review](reviews/sprint-4-product-review.md) remain open.

## Sprint 4 verification (2026-11-09, branch `feature/sprint-4-checkout`)

- Backend: unit and MVC tests 51/51; `CommerceIntegrationTest` 10/10 against local PostgreSQL 16 (CI runs it on Testcontainers); local API smoke 28/28; concurrency checks (8 buyers for the last unit: one order; same-key requests: one order).
- Frontend: typecheck, lint, 147/147 tests, production build.
- Real browser (Chromium, local API and Vite): guest checkout through the choice dialog, declined and unavailable payments, confirmation, order tracking; member log-in at checkout with cart merge, server cart kept across reload, member checkout, order history and detail; no horizontal scroll at 375 px.

## Sprint 7 verification (2026-11-21, branch `feature/sprint-7-admin-completeness`)

- Backend: `AdminIntegrationTest` 18/18 against local PostgreSQL 16, run twice on fresh databases (CI runs it on Testcontainers).
- Frontend: typecheck, lint, 170/170 tests, production build; E2E package typecheck and lint.
- Real browser (Chromium, local API and Vite): the extended E2E-19 steps pass (create a product, move it to another category with another photo, the store shows the new category, the history lists the changes, a duplicate address is refused); no page errors.
- The Docker-based HTTPS E2E was not run locally; CI runs it.
- Live production on 2026-11-21: storefront and API healthy (the first request after idle waits for the free instance to wake).

## Phase 0 verification (2026-12-22)

- Dependency re-audit: development-tooling advisories fixed by lockfile updates; `npm audit` 0 in `frontend/` and `e2e/` ([audit](testing/quality-audit-2026-11.md)).
- E2E-17 (log-in at checkout and cart merge) failed intermittently after the React Router 7 upgrade (4 of 8 runs) because the log-in and the cart requested CSRF tokens at the same time. Fixed in #49 (9 of 9 runs passed). #51 ignores member-cart loads, saves and queued changes from an earlier session (log-out, expiry or another log-in), and the shared API client no longer sends a write started under one account with the next account's CSRF token (frontend 184/184 tests; HTTPS E2E 5 of 5 on the reviewed head).
- E2E-11 failed once because a post-login cart request was still running when the test expired the session; #50 makes the log-in helper wait for it.
- Decision S8-D01 (Product Owner, 2026-12-22): a scheduled job removes expired `checkout_idempotency` rows; orders are untouched and the 24-hour minimum retention is unchanged.
- CR-02 (#48, decision S8-D01) backend: `./mvnw clean verify` on Java 21 with Testcontainers PostgreSQL 17: 110/110 tests, including `CommerceIntegrationTest` 16/16 (six cleanup tests on synthetic records: expired versus live rows, replay after cleanup, a backlog over one batch, the per-run bound of 5,000 rows, the expiry boundary and a row locked by another transaction). Deliberately wrong cleanup conditions made the new tests fail, as intended.
- Independent review findings and their resolution are recorded in the shared coordination workspace (`commerceflow/Communication/ChatGPT-feedback.md` and `commerceflow/Plan/PHASE-0-RELEASE-PLAN.md`).

## Next action

Check the live site with the demo guide after the release. Decisions still needed from the Product Owner: S5-D02 confirmation, B-10 (photo upload) and B-11 (customer cancellation); B-12 is decided (S8-D02).

## Log-out feedback verification (2026-12-23, branch `feature/logout-feedback`)

- Change (S8-D03): minimum 600 ms "Logging out..." state (identity, members-only pages, the account cart and API client state end at the server's confirmation; only the visible confirmation waits), a log-out confirmation with "Log in again" that stays 8 seconds and pauses on hover or focus, return to the home page from `/account` and `/admin` pages, and initials in the signed-in header on every width.
- Frontend: typecheck, lint, 201/201 tests, production build. Removing the redirect fails three tests, removing the minimum feedback time fails one, ending identity only at the visible confirmation fails one, and a single shared pause flag in the notice fails one.
- Screenshots: production builds of `develop` and of the branch in headless Chromium at 1280 px and 375 px, with the API answered by fictional demonstration data; no horizontal scrolling at 375 px.
- The HTTPS E2E runs in CI on the pull request.

## Order read performance verification (2026-12-23, branch `perf/order-list-queries`)

- Change (S8-D04): order reads without a per-order item query; indexes for the administration order list (migration V10).
- Backend: `./mvnw verify` 113/113 locally on Testcontainers PostgreSQL 17 (`AdminIntegrationTest` 21/21; CI minimum raised from 18 to 21). Restoring the per-order item query fails the statement-count test.
- [Performance report](testing/performance/admin-order-list.md): 50-order administration page 9.5 ms → 0.19 ms on 20,000 synthetic orders; 51 statements → 2.
