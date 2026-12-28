# Invite-only sign-in

Deploy the backend and bootstrap an administrator **before** publishing the frontend. Use a staging project first. Point lib/supabase.ts at the same project using its public client key. Keep service credentials in Supabase only.

1. Apply supabase/migrations/20260801000000_teacher_access.sql. Deploy with `supabase functions deploy teacher-access`. With asymmetric signing keys use the Supabase function configuration appropriate for those keys. The handler verifies the JWT via getUser.
2. In Supabase Auth enable email, disable public signup and other providers, configure SMTP, and set Site URL to the frontend root. Both Invite and Magic Link templates should use {{ .ConfirmationURL }}. Restrict redirect URLs to trusted origins. Disable email changes for these identities or require secure confirmation. Access follows verified email.
3. Replace the placeholder below with the trusted platform administrator's lowercase address. The example uses the prototype's administrator ID and both sample schools. Adjust tenant IDs for your installation. Run once in the SQL editor.

```sql
with owner(email) as (values ('replace@example.invalid'))
insert into public.teacher_access(id,email,administrator,teacher)
select 'super-admin-01',email,true,jsonb_build_object(
 'id','super-admin-01','email',email,'fullName','Administrator',
 'avatarUrl','','employmentStatus','Permanent','startDate','2020-01-01',
 'positionId','pos-super-admin','maxLearners',999,'maxPeriodsByMode','{}'::jsonb,
 'specialties','[]'::jsonb,'markingTasks',0,
 'slas','{"messageResponse":24,"markingTurnaround":48}'::jsonb,
 'tenantIds','["tenant-1","tenant-2"]'::jsonb)
from owner;
```

4. Invite that address from Supabase Auth, or use the sign-in page for an existing confirmed account. Only trusted platform-wide administrators should have administrator=true. They can approve profiles across schools.

## Staging checks

- Open a private window. Verify no dashboard appears. An unknown address should create no account. An existing unapproved Auth user must be denied by the function.
- Add a test teacher under Academic Setup, then open Settings → User Access in the same session. Confirm Pending and no email. Approve once. Check the inbox, follow the link, verify the correct teacher and school, sign out and request a fresh link.
- Verify the teacher cannot call approve, resend or revoke. Try a duplicate email as administrator and verify rejection. Check Resend with a controlled mailbox after the provider cooldown.
- Revoke access. Verify the next session check (every minute in an active tab) closes the platform and reopening a link cannot restore access. Revocation denies platform access independently of Supabase Auth sessions. Revoke before deleting or editing an approved profile. Reapprove to save changes.

## Scope

Pending teachers exist in browser memory. Approval stores a snapshot. Later roster edits and deletions do not automatically update access. The prototype still ships mock data to the browser. Never bundle private data. Before production, move school records to protected storage and enforce current approval, tenant membership and permissions on every data operation, including with previously issued tokens. Review any existing database policies separately. Test SMTP delivery and failure handling before rollout.
