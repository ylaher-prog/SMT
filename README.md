# SMT

SMT is a sandbox for QOA academic operations. The main navigation covers the academic team, allocations, timetables, and monitoring. Operations contains the supporting workflows. The dashboard calculates its metrics from the sample records in the app.

## Develop and test

Use Node.js 24 and npm from the project root.

```sh
npm ci
npm run dev
```

The sandbox needs no database, account, or API key. It opens with sample data and resets edits when the page reloads. Use sample records while developing. The app's role controls demonstrate the interface.

```sh
npx playwright install chromium
npm test
npm run build
```

On Codex Cloud, use the installed browser with `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npm test`. The smoke tests start Vite on port 4173. They cover the dashboard, filters, staff directory, and mobile navigation.

## Sandbox and production

Develop on branches off `sandbox` and run the build and browser checks on each change. `npm run preview` serves the built sandbox locally. A sandbox deployment can serve the static `dist/` directory with sample data.

For production, use the same React app with one managed PostgreSQL-backed service for authentication and persistence. Supabase is a candidate because it can also provide private file storage and database-level access rules. Use an isolated non-production environment for integration testing, and add server-side functions only for operations that require secrets or elevated access.

Before publishing for QOA staff, implement authenticated accounts and school-scoped data access, migrate the records used by the agreed launch workflows, and verify permissions, persistence, and recovery in the sandbox. The production deployment should promote a tested release from `main` through the selected hosting provider. The current static build is suitable for a sample-data sandbox.
