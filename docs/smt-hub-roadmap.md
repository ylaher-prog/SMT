# SMT Hub roadmap

## Academic Setup and Allocations

Keep the 2026 Senior Phase allocation plan and the 2027 setup in their existing Cloudflare storage scopes. Keep the school palette shared across SMT views. In 2027, use the existing programme and subject mappings to prefill rules and retain existing programme codes. Require a human decision when weekly periods do not establish a common mode. Save and validate the resulting setup through the current Super Admin workflow.

## Personal workspace sync

Tasks, timetable changes and other workspace records synchronize through the existing authenticated Cloudflare Worker. Each sign-in has a separate workspace for its current access role. This browser keeps pending edits until Cloudflare confirms them. When two devices edit the same section, the user chooses which version to keep. Academic setup and shared allocations continue to use the school’s existing shared records.

## QOA Learner Analytics 2027

Integrate the existing dashboard from `QOA_Learner_Analytics_2027_Site_Source(1).zip` as **Learner Analytics** in SMT Hub. Inventory its source, dependencies, formulas, chart series, filter interactions, row drill-downs and export formats before moving code. Use the original screens and calculations as the parity baseline.

### Hosting and access

- Serve the module through the existing SMT Cloudflare Worker and static assets, with a stable protected route such as `/learner-analytics` on the sandbox hostname. Use the same shell, navigation, Cloudflare Access identity and school scope. Use Cloudflare for the authorized production deployment and preserve the existing ChatGPT Site registration and other Cloudflare applications.
- Resolve module permissions from a server-owned mapping keyed to verified identity. SMT administrators can grant and revoke staff permissions and choose allowed phases. SMT members get full module access. Phase heads and other staff get the scopes assigned to them. Keep the grants with the existing storage infrastructure in a separate module scope.
- Apply authorization in the Worker for the module and for every query, detail, export, and forced refresh. Return only rows or aggregates permitted for the caller. Exclude credentials, learner records and personal details from static assets, public cache, telemetry and error messages. Include limited retention, access review and operational checks for QOA’s POPIA requirements in production acceptance.
- Use the existing asset build and free-plan infrastructure where feasible. Measure requests, CPU, storage operations and Google API usage with the expected number of open dashboards before production approval.

### Google Sheets integration

- Confirm the ID, tab names, ranges, column definitions, unique learner identifier and source business rules for **FQ DATA 2027**. Use a dedicated Google reader with Viewer access to this Sheet and a read-only Sheets API scope. Configure credentials as Worker secrets. Keep workbook ownership, sharing and mutations with QOA.
- Validate and normalize the Sheet response in the Worker. Deduplicate concurrent refreshes and keep the last verified snapshot in Worker memory with bounded lifetime. Include the successful sync time and freshness status in authorized responses. Never serve a shared HTTP cache of personalized data.
- Poll every 60 seconds while the module is open and visible, fetch promptly on return, and provide manual refresh. Keep the last valid figures with a stale status after temporary failures. Distinguish disconnected, syncing, current and stale states. Stop polling when the view is closed. Apply bounded retries and quota-aware backoff for transient errors.

### Dashboard integration

- Retain the source calculations, filters and drill-downs. Verify total enrolment, new vs returning learners, curriculum, phase, grade and class breakdowns, gender, subject combinations, capacity, distribution, comparisons and trends. Check search, export and global vs module-specific filters against the same authorized dataset. Surface missing values, duplicate identifiers and discrepancies so users can reconcile the totals.
- Use the SMT shell and shared components, QOA navy `#0B2042`, magenta `#8D1D4B`, gold `#AB8A3D`, white `#FFFFFF`, and light grey `#F5F5F5`. Apply League Spartan and the official QOA logo from the approved assets. Keep patterns subtle and use the school curriculum and delivery-mode palette where labels can stay readable.
- Compare source and ported calculations on the same frozen Sheet view before adding enhancements. Test live values and sync timing, concurrent refresh, transient failures, permission boundaries, revocation, scoped search and downloads, routes and navigation, responsive layouts, accessibility and Cloudflare usage. Post-deployment smoke tests must confirm the private URL and the live Sheet connection.

### Delivery sequence

1. Obtain the original source ZIP, the private Sheet link and tab details, and an authorized reader. Confirm logo and pattern assets and the initial role-to-phase mapping.
2. Port the dashboard under the protected SMT route and confirm feature and calculation parity.
3. Connect the private Sheet, implement scoped reads and exports, and test refresh and recovery in the sandbox.
4. Reconcile figures with the source Sheet and run the access, device, usage and deployment acceptance checks before promoting to production.

Production acceptance requires authorized live Sheet access and completed tests against real figures.

### Shared feed for phase-scoped accounts

The optional shared feed serves authorized aggregate rows through the SMT Worker. The source dashboard reads `Learner Dashboard 2027!BA2:BH3000`. The Worker checks the three authorized tab IDs and reads only that aggregate range. New and returning learners, subject combinations, class capacity and historical trends require separate source definitions and reconciliation before they can be added.

Configure `LEARNER_ANALYTICS_GOOGLE_SERVICE_ACCOUNT` as a Cloudflare Worker **secret** using an existing service account with Viewer access to the workbook and the Google Sheets API enabled. The Worker uses a Sheets read-only token. Workbook sharing stays under QOA control. Keep the credential JSON out of GitHub and local configuration files.

Open the protected sandbox link as Super Admin. Confirm the sync time and compare totals with the source dashboard using the same grade, curriculum and mode filters. Change a source figure through the normal QOA workflow and confirm it updates within the next refresh cycle. Compare one CSV export to the corresponding filtered rows. Use **Manage access** to assign a permitted phase and verify with a separate Cloudflare sign-in that another phase is absent from the page, API response and CSV. Remove the grant and confirm the signed-in account loses module access. Compare mobile, tablet and desktop before promotion.

### In-app Google Sheet connection

The sandbox opens the original dashboard from the source ZIP. Full-access SMT users can open **Connect Google Sheet**, paste a workbook link, sign in to Google, and choose a tab and range. The browser requests read-only data directly from Google. The OAuth web client ID, workbook and selection are remembered in that browser. Google access tokens and loaded data are held in memory only. Use an OAuth web client from a Google Cloud project with the Sheets API enabled, and authorize the sandbox origin `https://smt.ylaher.workers.dev`. Enter only the public client ID in the dashboard.

For the original QOA figures, choose **Learner Dashboard 2027** and `BA2:BH3000`. The original dashboard’s source link points to **FQ DATA 2027**, but its calculations read that aggregate range. To select a different tab, choose a range with a class-group summary header row containing Class Group, Curriculum, Grade, Learning Mode, Learners, Male, Female and Group ID. The dashboard does not infer class-group figures from learner-level records.

Phase-scoped staff continue to use the existing server-filtered feed. The direct Google connection is for full-access SMT accounts because Google authorizes at workbook level and SMT cannot enforce its phase permissions within Google Sheets.
