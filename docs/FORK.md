# The Tech Shed fork

Current upstream: Jules-Valentin Bertolino's `todoist-enhanced` **v2.40.0**, commit `0953259f7a4b17238ff8db295a311e1d15cd3a08` (28 November 2026). Originally forked at `4c1649efc9c4a93d43d6806427f0c703f0809258` (v2.6.1).

## Licence and identity

The source uses the MIT licence, which permits modification and redistribution while retaining its copyright and permission notice. `LICENSE` remains unchanged. Builds include `public/LICENSE` and `public/NOTICE.txt`; the packaging check requires both. The About screen credits the upstream author. Todoist's non-affiliation notice remains visible.

The supplied logo comes from The Tech Shed website's `src/images/tts-round-outline.png`, used without redrawing or recolouring. Theme colours come from that website's `src/assets/site.css`. Icons are reproducible with `npm run icons`; maskable icons keep the logo inside the safe area. The green accent and dark theme are defaults; appearance controls remain available.

This fork's feedback links point to its GitHub issues. It does not advertise the upstream author's recruitment message, donation account or separately maintained desktop binary. Historic changelogs and `UPSTREAM-README.md` preserve provenance.

## Reliability changes

- Outbox insertion rejects on storage failure. The upstream v2.40 write coordinator shows edits optimistically, then durably records them before sending to Todoist. Storage failures roll the edit back and show an English/French error. Our delayed-deletion restoration fix is retained, so a failed deletion is also rolled back.
- Disconnect invalidates in-flight sync/write and estimate-verification work, cancels delayed snapshot/preferences/deletion work, clears undo entries and clears session data while preserving account-owned unsent work under the upstream v2.40 rules. Late OAuth refreshes cannot restore credentials after disconnect.
- OAuth code exchange and refresh use a 20-second deadline for both fetching and reading the body. Timers are released in `finally`; failed refreshes release the shared promise so later calls can retry. Transient failures retain credentials.

## Hosting boundary

At fork creation, no production site, DNS record, live account or native application was deployed. The subsequent GitHub Pages deployment is documented in [deploying.md](deploying.md). Set `PUBLIC_URL` to the real HTTPS app address before building for hosting. Todoist must be able to read that site's generated OAuth metadata. Local development and API-token sign-in do not require a hosted OAuth client. Never put a personal token into the build or repository.

Run `npm ci`, `npm run dev`, then open http://127.0.0.1:5192/. Use the demo before connecting an account.

## Verification (13 October 2026)

- TypeScript production build and ESLint passed.
- 640 unit tests passed, including new storage-failure, delayed deletion, sign-out and OAuth timeout/retry regressions.
- 302 of 303 Chromium end-to-end tests passed. The remaining upstream test, `e2e/fixes-1.16.spec.ts:29`, expects a priority highlight after appending `p1` to a reopened title. It also fails at the same assertion on untouched upstream commit `4c1649e`; it has not been suppressed or marked as passing.
- `npm audit`: zero known vulnerabilities, including development dependencies, at verification time.
- Desktop sign-in, desktop planner and mobile planner screenshots inspected. Fixed the longer brand name truncating the non-affiliation notice, sign-in contrast and mobile group-action overlap.
- Packaged ZIP integrity checked and its LICENSE verified byte-for-byte against the retained upstream licence.
- No live Todoist credentials or account writes used in testing. OAuth production-host integration remains a deployment acceptance check.

An initial browser run encountered local disk exhaustion while saving traces. The final run used a persistent browser runtime and disabled traces; it completed with only the separately reproduced upstream failure above.

## Upgrade to v2.40.0 (28 November 2026)

Integrated 191 upstream commits, retaining the MIT notice, Tech Shed identity, GitHub Pages URL, generated OAuth metadata and the persistent desktop/mobile theme shortcut. New upstream features include monthly planning, Pomodoro, saved project views, improved tables and Matrix views, mobile improvements, and sync/performance refinements.

The upstream sync coordinator, atomic outbox, snapshot revisions, cross-window leases, rate-limit handling and preference journal replace the older local implementation. The fork retains explicit protection against late OAuth exchanges restoring cleared credentials, timeout/retry regression tests, and the delayed-deletion storage-failure fix. AMOLED now reapplies a custom accent when dark style changes, so the sidebar becomes black immediately.

The original IndexedDB name, version-one stores, preference keys and settings-comment marker remain compatible. The real-browser upgrade checks cover queued version-one work, an older tab keeping that database open, stale snapshots, and multiple windows. Do not clear browser data to install this update.

Upstream survey/donation/desktop promotion is disabled; feedback and privacy enquiries go to this fork's issues. Tests of those placements assert the fork's intended behaviour. Branding-specific colour/metadata expectations use this fork's palette and image. The drag test stays inside the workspace instead of accidentally dropping on a sidebar destination.

### Network-work review

- Polling remains every 45 seconds while online and visible, with focus/online/visibility triggers. An active sync suppresses duplicate refreshes; teardown removes listeners and intervals.
- Reads and writes share an exclusive session turn. Cross-window leases and snapshot revisions prevent stale windows from acknowledging or replacing newer data.
- API calls share a priority queue and 100 ms minimum spacing; server Retry-After pauses are shared across windows. Pagination has cursor/maximum-page guards. Folder refreshes are throttled to ten minutes; no decorative automatic history scan is reintroduced.
- OAuth exchanges and refreshes have 20-second deadlines covering response bodies, bounded lock waits, and session cancellation. Temporary failures preserve credentials; cleared or replaced credentials cannot be overwritten by a late response.
- The merged automated tests cover cancellation, storage rejection, duplicate writes, rate limits, pagination, stale windows, and version-one database compatibility. No real Todoist credentials or account writes are used in validation.

### Deployment and recovery

Pages runs lint, typechecking, unit tests and targeted browser checks before deployment. Browser fixtures use the legacy demo; a separate **normal production build** is created afterwards and checked for bundle size, OAuth address and licence files before uploading. Existing installed clients receive the upstream update prompt and can choose when to reload.

The previous deployed commit is `dd77677366cfa1e7f006e40e79ed94a344161d71`. To roll back, revert the upgrade merge with its first parent and let the checked Pages workflow deploy; do not delete browser storage. Unsent changes remain account-owned. Real-account OAuth consent/sync remains a user acceptance check.

### Validation of this merge

- Typechecking and ESLint passed; **1,135 unit tests** passed across 119 files.
- Full production browser run: **452 passed, 165 development/asset-generation scenarios skipped**, and one known upstream saved-title priority-highlight failure (`e2e/fixes-1.16.spec.ts:29`).
- Full development browser run: **609 passed, 3 asset-generation scenarios skipped**. Of its six failures, the fork-specific overdue-header layout was corrected and all 34 affected layout/mobile scenarios then passed; the setup-tour scenario passed on an isolated rerun. The other four reproduce against untouched upstream v2.40.0: the saved-title priority highlight, a Things-keyboard selection check, arrow-key title/description navigation, and saving the temporary description editor while its module is deliberately blocked. These tests remain enabled and are not represented as passing.
- The production run passed the three other editor/keyboard scenarios where applicable (the delayed-module scenario is development-only); some checks therefore depend on build mode/timing. The upstream comparison used identical browser/dependency tooling to isolate the source differences.
- Forty-two focused calendar, account and real IndexedDB scenarios passed, including version-one upgrade, leases, atomic queue/mapping settlement and stale snapshots.
- A normal production build (without the legacy test-demo flag) passed branding, theme-switch persistence, mobile overflow, Settings consistency and attribution checks without page errors. Desktop/mobile screenshots were inspected.
- The generated OAuth document names the exact GitHub Pages address. The bundle is within its 390 kB gzip entry budget. `npm audit` reports zero known vulnerabilities including development tools. The Workbox build dependency overrides `glob` to patched 14.x; the build and service-worker generation were verified.
- No real Todoist account sign-in or live task edits were performed. Live publication is accepted only after the Pages workflow succeeds and a fresh-browser check of the hosted artifact.
