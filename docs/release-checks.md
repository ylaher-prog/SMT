# SMT operational acceptance

Restrict the pilot to synthetic data and controlled recipients until sign-off. Record the candidate Git SHA, Worker version, tester, timestamp, expected result and actual result with each check. Do not include private records in tickets.

## Storage boundaries

- The school catalogue owns the active roster, academic setup, phase requests, schedules and effective changes. The management workspace has separate sections and independent versions per setup. First access pins the current Super Admin's existing object as that setup's management store. Open each existing setup with the incumbent administrator and verify totals before changing that account. A successor receives the same management records including saved notifications and documents. Review confidential material before a handover. No other user's private records are merged.
- Browser caches stay per account and setup. Wait for cloud sync before switching devices. Concurrent writes to one section should prompt conflict resolution. Two administrators cannot currently operate concurrently under the single SUPERADMIN_EMAIL setting.
- A teacher's published week uses only final releases and applicable changes published with matching email and code. Earlier releases without identity metadata are hidden. Do not resend mail just to populate this view. Validate the next approved publication against the original timetable. Pending, tentative or failed deliveries must not change a teacher's view.
- Published schedules and approvals are shared. Other management modules remain admin-only. Do not enable workflows requiring staff collaboration until the corresponding roles and data sharing are implemented.

## Reproducible checks

Use Node 24 and the locked dependencies. Run npm ci, npm run typecheck, npm audit, npm test, npm run build and npx wrangler deploy --dry-run. The browser tests use Chromium. Run npm run check:production -- --rehearse on a clean commit to test the isolated build with deliberately invalid rehearsal settings. No production deployment occurs.

## Live acceptance log

| Owner | Required observation | Stop condition |
|---|---|---|
| Platform | Confirm exact SHA in Cloudflare Build detail, active version and private browser sign-in page. Confirm a different test user sees no protected content before authentication. | Unprotected routes or mismatched version |
| Administrator | Approve a controlled staff account, match its email, employment status and unique code in the active setup. Test separate signed-in browser profiles, disabled user, mismatched identity, logout, Back and revocation. | Old role persists after refresh or protected data remains available |
| Phase heads | Use two different phase leads and a shared teacher. Reconcile capacity, group totals, breaks, clashes, fixed lessons and outstanding items against the approved school data. | Unexplained discrepancy or cross-phase edits |
| Reviewer | Return, edit, resubmit and approve tentative and final releases separately. Check recipient previews and verify the batch fits 100 teachers. Send only to authorised test mailboxes. | Wrong recipient, duplicate mail or unconfirmed delivery |
| Teacher | Check the published week on phone and desktop. Compare temporary coverage and return dates. Verify the other teacher's timetable remains private. | Wrong class, teacher or date |
| Data owner | Check Sheet grants, data freshness and filtered downloads. Review AI and vendor processing, POPIA retention and confidential exports. | Unauthorised access or sample data in operational screens |
| Support | Rehearse simultaneous edits, loss of connectivity and service recovery. Measure latency and errors at expected school load. Configure alerts for Worker failures, storage limits, sync errors and delivery issues. | Missing alerts, lost edits or unavailable support |

## Backups and recovery

1. Freeze edits, wait for cloud saves, record setup ID and release version. In Settings → User Access download both the workspace and academic archive for each setup. Store encrypted copies outside the Worker, restricted to authorised recovery personnel. Confirm independent Supabase backups for Auth and approval records. Also back up analytics grants, source Sheets, colour settings and legacy plans separately.
2. The workspace retains up to seven UTC editing days of pre-edit copies in the same Durable Object. A new empty store has no previous data. Use View previous copies to download one. The academic archive includes one setup, its phase records and confidential staff leave, tasks and notices. The combined phase and staff entries are limited to 12 MiB. Older exports omit staff desk records. Restrict downloads to authorised recovery staff. Keep a separate protected platform recovery plan for larger archives. Checkpoints do not survive loss of the object.
3. On a trusted machine run `node scripts/rehearse-restore.mjs academic.json workspace.json` for the same setup. This checks JSON, setup boundaries, SQLite integrity and record read-back in memory. It does not contact a live service. Keep the confidential files outside Git.
4. Before launch, restore an approved backup into an isolated test environment with delivery disabled. Check roles, counts, schedules, audit history and attachments. Agree maximum acceptable loss and recovery time and record measured results. The offline rehearsal does not replace this exercise.
5. If a release fails, freeze changes, preserve current data and roll the Worker back to its last known compatible version. Do not replay mail or roll back storage automatically. After any school workspace handover, confirm the old build understands the pinned storage location before reverting.

## Production preparation

The production check reads committed sources and uses installed dependencies. The approved production origin is https://smt-production.ylaher.workers.dev. Set the Supabase Site URL and allowed email callback to https://smt-production.ylaher.workers.dev/. A conflicting SMT_PROD_SITE stops the build. For a real candidate provide SMT_PROD_PROJECT (separate Supabase project reference) and SMT_PROD_KEY (publishable key only). Run `npm run check:production`. The tool creates a dry-run smt-production build in a temporary directory with a separate Durable Object namespace on deployment. Never publish the rehearsal output.

Before releasing, provision the dedicated Supabase project, apply migrations, configure its Site URL, email confirmation and redirect list, deploy the generated teacher-access function and initialise the administrator. Configure Supabase as the sole sign-in provider and set production secrets, including SUPERADMIN_EMAIL. Keep outbound integrations disabled until the sender, analytics workbook and grants are approved. Review all sample defaults, migrate the approved roster and isolate incomplete modules. Verify production storage and recovery, protect the release branch and promote a reviewed revision only after all acceptance checks. Use only the ylaher Workers subdomain for this temporary production deployment. Keep preview URLs disabled. Rehearsals disable workers.dev too. Switch to smt.qoa.co.za only after DNS control, TLS and authentication callbacks are verified.

## Local pilot and release gate

Use a clean checkout of the candidate commit with Node 24, the locked npm dependencies and Playwright Chromium. Run `npm run check:release` to type-check, review dependency advisories, build, dry-run the Worker, exercise the local pilot, run Playwright and rehearse the production build. On Codex Cloud set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium`. Production rehearsal reads Git HEAD, so commit changes before running the gate.

For the pilot alone run `npm run test:pilot`. It runs the actual Worker in Miniflare, using its configured compatibility date and flags, with private temporary SQLite storage. Keep the `fetch_redirect_error` flag enabled while teacher-session requests reject redirects. Without that flag the runtime can throw before reaching Supabase.

The pilot uses a synthetic Supabase client and approval service, blocks external delivery and starts isolated Chromium contexts. It checks two phase heads, a phone-sized teacher view, an administrator and an approved visitor missing from the roster. It also exercises conflicting saves, restart persistence, 20 concurrent local reads, fresh-store recovery, revocation and logout. The browser bundle is built without styles. Use the ordinary Playwright tests for layout.

Fresh-store recovery covers the synthetic draft academic setup, phase permissions and workspace contents. It deliberately starts new versions. It does not restore approval history, provider accounts, secrets or email receipts. Record a separate live rehearsal before promotion. Confirm the active Worker version before changing any Cloudflare Access policy. Keep the existing protection in place until the approved Supabase pilot account can complete the actual sign-in flow.
