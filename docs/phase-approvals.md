# Phase allocation approvals

The hosted sandbox identifies phase heads by their verified Cloudflare Access email, active staff record and phase lead code. Configure these in Academic Setup. The configured Super Admin reviews each phase as SMT. Tentative and final releases require separate requests and decisions.

## Setup

Use the hosted sandbox with Cloudflare Access. Local Vite uses the existing sample allocations because it has no verified identities or shared approval storage.

1. Give each PH a unique staff email matching their Access sign-in. Enable phase leadership on their position and select them as Lead in Phases.
2. Set explicit phase memberships for staff, including subject heads. Link each subject to a department and assign its head using HeadDepartments. Resolve any overlapping programme ownership before editing.
3. Set SUPERADMIN_EMAIL to an independent SMT reviewer. Reviewers use Allocations and the phase selector to find pending requests. The review queue is in the portal.
4. For email, configure the Worker secret RESEND_API_KEY and set ALLOCATION_FROM to a sender verified in Resend. Without these settings, sending stays disabled. A release sends one message per assigned teacher, copying the PH and relevant phase department heads. The batch limit is 100 teachers. Each email includes groups, subjects, modes and that teacher’s own weekly schedule.

## Plan the week

Open **Allocations → Timetable → Timetable settings**. PHs can configure the week before completing assignments. The rules belong to the selected phase and academic setup and carry into final preparation. SMT can inspect them during review. Existing weeks use the original Live and Flipped grids until customised.

- **Teaching days** enable days across the phase. Each period also needs that day selected. Weekend teaching is supported.
- **Periods** set the time, days and mode for each recurring lesson. Select All modes for a shared period. Self-paced subjects need no sessions. The matrix counts standard half-hour workload units. Timetable filters show minutes based on actual start and end times.
- **Breaks** exclude overlapping periods in all modes. A period ending exactly when a break starts is allowed.
- **Teacher availability** starts open. Choose a teacher and add recurring times when they cannot teach in this phase. All co-teachers must be available. Other phases see shared bookings only.
- **Save and optimise** rebuilds a generated week using the new rules. Valid manual placements stay fixed. A fixed lesson that no longer fits is released for rescheduling.

Complete the matrix, then select **Generate timetable**. Generation prioritises lessons with fewer available times and busier teachers, spreads repeat lessons across the week and favours shorter gaps. **Optimise timetable** can relocate automatic placements to make room for unscheduled lessons. This bounded search can leave gaps even if another arrangement would fit. Select an unscheduled lesson for conflicts by time. Move a lesson to fix it in place, or choose **Unscheduled** to release it. **Fill open periods** keeps existing placements. Regenerating replaces manual moves as well. Editing assignments clears the week but keeps the rules.

Saved schedules reserve shared teachers across phases, including drafts. Other PHs see busy times for shared teachers only. If another phase needs a reserved period, coordinate a move with its PH. The Worker checks the times again when saving, submitting, approving and sending.

## Review and delivery

The PH submits a complete matrix and clash-free timetable together. SMT can switch between the matrix and timetable during review. SMT can return it with feedback or approve. Reopening an approved matrix requires another review. The Worker checks the active setup, authenticated role, phase, current revision, assignments and recipient information on each action. Approval applies to the reviewed phase only. After tentative email acceptance the PH starts final preparation and requests another review. The Worker stores each accepted release separately with the allocation rows, timetable, counts, review and provider receipt.

Provider acceptance does not confirm inbox delivery. A retry uses the same idempotency key for up to 23 hours. After that, an administrator must reconcile the provider receipt with the saved batch before attempting any manual recovery. This release does not include a recovery console.

## Changes after final distribution

Open **Allocations → Changes & overrides** on the hosted sandbox once final email has been accepted. Select the date to view the published matrix and week for that day. Active portal allocations follow South African calendar dates. The underlying final release stays archived.

1. Choose **New change**. The date shown above the form is the first day of cover. Maternity leave and temporary replacement include the last day selected. A resignation runs through the end of this academic setup. These dates control the phase's teaching plan, without writing to HR records.
2. Choose the outgoing teacher and a replacement. The eligibility count shows how many assignments the replacement can take. Eligible assignments transfer automatically. Use the matrix to cover remaining classes with other staff. Existing lesson times carry over where possible. Review any remaining clashes in Timetable.
3. Check each teacher's added and removed assignments and lesson times. Request SMT approval. The reviewer can return the proposal with feedback or approve it. Any further edits require reopening and a new review.
4. Send the approved updates. The phase plan changes only after the email provider accepts the batch. Teachers receive their own changes, effective dates and updated week. The PH and relevant subject heads are copied. Inactive and exited teachers are excluded as direct recipients. The reason and review notes stay out of email.
5. Use **Published changes** to inspect previous releases. After temporary cover ends, the previously applicable plan resumes automatically. No second email is triggered.

Each phase can prepare one proposal at a time. A request must cover a period with a single existing plan. Split changes at existing effective-date boundaries so each proposal has an unambiguous comparison. Shared-teacher checks consider other phases' schedules over the proposed dates. The change request, approval, recipient codes, schedule and delivery receipt are retained separately from the final plan.
