# SMT

SMT is a sandbox for QOA academic operations. The main navigation covers the academic team, allocations, timetables, and monitoring. Operations contains the supporting workflows. The dashboard calculates its metrics from the sample records in the app.

## Develop and test

Use Node.js 24 and npm from the project root.

```sh
npm ci
npm run dev
```

The local Vite sandbox opens with sample data and needs no account. In Allocations, choose a phase, assign available teachers with the right specialties, and use **Save plan** to keep sample assignments in the current browser. Other edits last for the session. The app’s role controls demonstrate the interface.

```sh
npx playwright install chromium
npm test
npm run build
```

On Codex Cloud, use the installed browser with `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npm test`. The smoke tests start Vite on port 4173. They cover the dashboard, filters, staff directory, and mobile navigation.

## Sandbox and production

### Automatic sandbox deployments

Cloudflare Workers Builds publishes the `sandbox` branch to one stable sandbox URL. Vite outputs the site to `dist/`, which Wrangler uploads as static assets.

In Cloudflare **Workers & Pages**, open the existing Worker named `smt`. Enable Zero Trust and open the Worker's **Access** tab. Protect **All traffic** and set an allow policy for invited tester emails with **One-time PIN** as the login method. Check the sign-in prompt on the Worker URL before directing builds from `sandbox` to it.

In the Worker's **Settings → Builds**, select the connected `ylaher-prog/SMT` repository and use these build settings:

| Setting | Value |
| --- | --- |
| Git branch | `sandbox` |
| Root directory | Repository root |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Builds for other branches | Disabled |

After the first build, open the same `workers.dev` URL in a private window and test sign-in with an invited email. Verify that uninvited visitors cannot open the app. Every subsequent push to `sandbox` will trigger a build and deployment to that URL.

Run `npm test` and `npm run build` before pushing. To check the Worker bundle locally without deploying it, run `npx wrangler deploy --dry-run` after the Vite build.

### Shared academic setup

On the Cloudflare sandbox, open **Settings → Academic Setup**. Use **Save academic setup** to share changes to academic years, curricula, grades, modes, subjects, phases, class groups, built-in teacher capacity, and allocation rules for Qurtuba Online Academy. **Open saved setup** reloads the latest shared version. Clear and save any affected assignments before removing classes or subjects that are in the shared plan.

The shared setup uses the same Cloudflare storage and Super Admin permissions as the shared allocation plan. Programs, staff records, and system settings are still session-only. The local Vite sandbox uses sample data for development.

### Shared Senior Phase plan

On the Cloudflare sandbox, the Super Admin can use **Allocations → Senior Phase → Save shared plan** to save the 2026 sample assignments. The legacy shared plan is restricted to the Super Admin. Phase heads use the active setup’s allocation workflow. **Open latest plan** reloads the current shared version. If someone saves a newer version, SMT keeps your unsaved edits on screen and asks you to reopen the plan before you can save again. If a shared plan already exists, opening it takes precedence over any earlier browser-only sample plan.

Cloudflare creates the plan’s SQLite-backed Durable Object during deployment from the migration in `wrangler.jsonc`. The API verifies the Cloudflare Access identity for the SMT application using the configured public issuer and audience. Keep the Worker’s **All traffic** Access policy enabled and update the issuer and audience if the Access application is replaced. The shared plan uses the saved 2026 Senior Phase classes and subjects, with the built-in sandbox teachers.

In Cloudflare **Workers & Pages → smt → Settings → Variables and secrets**, add `SUPERADMIN_EMAIL` as a secret containing the designated administrator’s Cloudflare sign-in email. SMT checks the verified email before loading Settings or accepting any shared-plan save. When the secret is absent, nobody receives management access. The administrator also needs an enabled Supabase administrator profile.

### Future production release

For production, use the same React app with one managed PostgreSQL-backed service for authentication and persistence. Supabase is a candidate because it can also provide private file storage and database-level access rules. Use an isolated non-production environment for integration testing, and add server-side functions only for operations that require secrets or elevated access.

Before publishing for QOA staff, verify authenticated accounts and school-scoped data access, migrate the records used by the agreed launch workflows, and verify permissions, persistence, and recovery in the sandbox. The production deployment should promote a tested release from `main` through the selected hosting provider. The Cloudflare sandbox stores the shared sample plan.

### Curriculum and delivery-mode colours

In Settings, open Base Items and use **Colour** beside a curriculum or delivery mode. Colours are shared within the selected school. Curricula use their record IDs, and delivery modes use their names.

Use `AcademicColourLabel` for curriculum and delivery-mode labels in new views. For charts, use `useAcademicPalette` with `displayColour` and keep the category names visible. Use a neutral fallback when a record has no custom colour.

### SMT Hub roadmap

See [SMT Hub roadmap](docs/smt-hub-roadmap.md) for the shared setup workflow and the Learner Analytics integration, access and release plan.

## Planning Insights

Open **Learner Projections → Revenue Summary** or the active setup's **Allocations → Matrix** and expand **Planning Insights**.

Revenue compares adjacent planning years. For each matched cohort, the learner effect is the change in count multiplied by the earlier fee. The fee effect is the change in fee multiplied by the later count. Unmatched cohorts contribute the remaining change separately. Incomplete comparisons show gaps and links to the relevant inputs. Allocation blockers use the same filtered, sequential simulation as Smart auto-allocate. Earlier proposals consume capacity in that simulation even before you apply them.

**Explain with AI** sends aggregate numbers on demand to the authenticated Cloudflare Worker at `/api/planning-insights`. The Worker accepts fixed numeric fields only and uses its Workers AI binding. Inference uses the Cloudflare account's AI quota. Review the underlying figures before acting. Local Vite has no AI binding and keeps the calculations and navigation available when inference is unavailable.

### Hosted teacher sign-in

Cloudflare Access protects the sandbox. After passing Access, use the same email for Supabase sign-in. Set the Supabase Site URL and redirect allowlist to https://smt.ylaher.workers.dev/ and keep email confirmation enabled. The administrator must match SUPERADMIN_EMAIL and an enabled administrator in teacher_access. In Settings → User Access, approve a teacher with a verified destination address. Ensure that address also has Cloudflare Access permission. Revoke access before changing or deleting an approved profile.

The dedicated SMT Supabase project uses the migrations in supabase/migrations and the teacher-access Edge Function. The function verifies every caller with auth.getUser. Deploy it with the gateway JWT check disabled to support Supabase asymmetric signing keys. The Worker checks both identities on each API request. Only the public project URL and publishable key belong in utils/smtProject.ts.


### Hosted access checks before inviting staff

Keep the whole Worker behind Cloudflare Access. The configured administrator can initialise the roster without an academic staff record, provided Supabase also recognises the account as an enabled administrator.

1. In the active academic setup give each staff member a unique code, an email matching both sign-ins and an employment status. Permanent, Part Time, Locum, Contract, Active and Probation are recognised. Blank or unrecognised status, on leave, inactive, exited and ambiguous records are denied. Switching setups changes the active roster.
2. Confirm that approved ordinary staff see only their verified account and any granted Learner Analytics link. Management screens and legacy personal workspace endpoints are restricted to the Super Admin. Existing stored workspaces remain intact.
3. Assign each phase head an eligible position and the appropriate phase Lead code. Verify the phase allocation workflow with two heads from different phases and confirm independent administrator approval.
4. Check an unapproved account, an email mismatch, revocation and sign-out on separate browsers. Sign out in the profile menu or staff header. This requests Worker session deletion, Supabase local sign-out and Cloudflare Access logout. It does not clear IndexedDB or sign out the upstream identity provider.
5. Recheck analytics permissions with a separate granted account. If starting at a protected deep link, sign in through the SMT home page first.

The portal rechecks the session on focus and every minute. The Worker verifies both identities on protected requests. The local development server retains the sample user for synthetic testing.

See [Operational acceptance and recovery](docs/release-checks.md) for school workspace ownership, backups and production rehearsal.
