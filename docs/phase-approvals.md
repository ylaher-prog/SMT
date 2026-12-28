# Phase allocation approvals

The hosted sandbox identifies phase heads by their verified Cloudflare Access email, active staff record and phase lead code. Configure these in Academic Setup. The configured Super Admin reviews each phase as SMT. Tentative and final releases require separate requests and decisions.

## Setup

Use the hosted sandbox with Cloudflare Access. Local Vite uses the existing sample allocations because it has no verified identities or shared approval storage.

1. Give each PH a unique staff email matching their Access sign-in. Enable phase leadership on their position and select them as Lead in Phases.
2. Set explicit phase memberships for staff, including subject heads. Link each subject to a department and assign its head using HeadDepartments. Resolve any overlapping programme ownership before editing.
3. Set SUPERADMIN_EMAIL to an independent SMT reviewer. Reviewers use Allocations and the phase selector to find pending requests. The review queue is in the portal.
4. For email, configure the Worker secret RESEND_API_KEY and set ALLOCATION_FROM to a sender verified in Resend. Without these settings, sending stays disabled. A release sends one message per assigned teacher, copying the PH and relevant phase department heads. The batch limit is 100 teachers. Each email includes groups, subjects, modes and that teacher’s own weekly schedule.

## Plan the week

Complete all group and subject assignments, then open **Allocations → Timetable → Generate timetable**. The shared sandbox uses the Live and Flipped grids in DEFAULT_TIME_GRIDS. Personal changes in the standalone editor do not change these periods. Live runs Monday to Friday, excluding lunch and breaks. Flipped combines morning and afternoon lessons Monday to Thursday. Self-paced groups need no timetable. Other scheduled modes require a matching grid.

Each subject’s weekly period count determines the number of half-hour sessions. Co-teachers share one session. The generator prioritises limited availability and spreads sessions across days. It can leave gaps even if an alternative arrangement would fit. Filter by group or teacher and select a lesson to move it. Temporarily choose **Unscheduled** to free a slot. **Fill open periods** keeps current placements, while regeneration replaces them. Editing the phase’s assignments clears the schedule so the PH can generate a new one.

Saved schedules reserve shared teachers across phases, including drafts. Other PHs see busy times for shared teachers only. If another phase needs a reserved period, coordinate a move with its PH. The Worker checks the times again when saving, submitting, approving and sending.

## Review and delivery

The PH submits a complete matrix and clash-free timetable together. SMT can switch between the matrix and timetable during review. SMT can return it with feedback or approve. Reopening an approved matrix requires another review. The Worker checks the active setup, authenticated role, phase, current revision, assignments and recipient information on each action. Approval applies to the reviewed phase only. After tentative email acceptance the PH starts final preparation and requests another review. The Worker stores each accepted release separately with the allocation rows, timetable, counts, review and provider receipt.

Provider acceptance does not confirm inbox delivery. A retry uses the same idempotency key for up to 23 hours. After that, an administrator must reconcile the provider receipt with the saved batch before attempting any manual recovery. This release does not include a recovery console.
