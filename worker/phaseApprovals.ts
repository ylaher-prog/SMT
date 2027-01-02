import { changeKey, changeSchema, effective, impact, replacePhase, today, type Draft, type Entry, type Snapshot } from './phaseChanges';
import { defaults, order, rulesProblem, rulesSchema, type PhaseRules } from '../utils/phaseRules';
import { teacherGroup, teacherSubject, lessonSignature, suggestAllFixes, suggestFix, blockedSlots, lessonsFor, reservations, slotLabel, timetable, type Bookings, type Lesson } from '../utils/phaseTimetable';
import type { DurableObjectStorage, Request as WorkerRequest } from '@cloudflare/workers-types';
import { z } from 'zod';
import { mergeLessons, teachingGroups, teachingOptions, electiveIssues, phaseTeachingSubjectCodes, phaseIncludesProgramme, phaseHeadTeachers, splitValues, isTeacherAvailable, normalizeAcademicSetup, initialSetup2027, type SetupData, type Setup2027 } from '../utils/academicSetup2027';
import { planningLoad, academicAllocationModel, academicAllocationSave, allocationKey, applyAcademicAllocations } from '../utils/allocation2027';
import { allocationLearnerCounts } from '../utils/learnerProjections';
import { catalogueStorageKey, initialCatalogue, setupStorageKey, sharedActiveSetup, type SetupCatalogue, type SetupMetadata } from '../utils/setupCatalogue';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const deny = (error: string, status = 403) => reply({error}, status);
const emailOf = (row: Record<string,string>) => (row.Email || '').trim().toLowerCase();

export function ledPhases(data: SetupData, email: string) {
    const matches = data.teachers.filter(t => email && emailOf(t) === email);
    if (matches.length !== 1 || !phaseHeadTeachers(data).includes(matches[0])) return [];
    return data.phases.filter(p => p.Lead === matches[0].Code);
}

export function phaseData(metadata: SetupMetadata, record: Setup2027, codes: string[]) {
    const active = sharedActiveSetup(metadata, record, true);
    const data = active.data!;
    const phases = data.phases.filter(p => codes.includes(p.Code));
    const programmes = data.programmes.filter(row => phases.some(p => phaseIncludesProgramme(p,row)));
    const programmeIds = new Set(programmes.map(row => row.Code));
    const groups = data.groups.filter(row => programmeIds.has(row.Programme));
    const classes = new Set(groups.map(row => row.Code));
    const groupMerges=data.groupMerges?.filter(m=>m.members.every(c=>classes.has(c)));
    for(const merge of (groupMerges??[]).flatMap(mergeLessons)) classes.add(merge.code);
    const teachers: SetupData['teachers'] = data.teachers.filter(t => splitValues(t.Phases).some(code => codes.includes(code)) ||
        phases.some(p => p.Lead === t.Code)).map(t => ({
            ...t, Phases: splitValues(t.Phases).filter(code => codes.includes(code)).join(';'),
            Programmes: splitValues(t.Programmes).filter(code => programmeIds.has(code)).join(';'),
        }));
    const staff = new Set(teachers.map(t => t.Code));
    const allocations = data.allocations.filter(a => classes.has(a.Class) && staff.has(a.Teacher));
    const scoped: SetupData = {
        academicYear: data.academicYear, years: data.years, curricula: data.curricula, modes: data.modes, grades: data.grades,
        positions: data.positions, departments: data.departments, subjects: data.subjects.map(s => ({...s, TeamLeader: ''})),
        phases, programmes, groups, groupMerges, teachers, allocations, electiveGroups:data.electiveGroups,
    };
    return { ...active, data: scoped, phaseHead: phases.length > 0 };
}

type Stage = 'tentative' | 'final' | 'change';
type Status = 'draft' | 'pending' | 'returned' | 'approved' | 'sending' | 'sent';
type Review = { stage: Stage; status: Status; revision: number; fingerprint: string; note?: string;
    requester?: string; reviewer?: string; requestedAt?: string; reviewedAt?: string; sentAt?: string; batch?: string; started?: number };
type StoredWeek = { pinned?:number[]; signature:string; times:number[]; busy:Bookings };
const weekKey = (id:string, phase:string) => 'phase-week:' + JSON.stringify([id,phase]);
async function digest(value:unknown) {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.');
}
const command = academicAllocationSave.pick({version:true}).extend({
    revision: z.number().int().nonnegative(), stage: z.enum(['tentative','final','change']), change:changeSchema.optional(),
    fix:z.array(z.tuple([z.number().int(),z.number().int(),z.number().int()])).min(1).max(20000).optional(),
    teacherEdit:z.object({code:z.string(),departments:z.array(z.string()).max(1000).optional(),subjects:z.array(z.string()).max(1000)}).strict().optional(),
    action: z.enum(['teacherSubjects','fixAll','fix','startChange','cancelChange','configure','optimise','generate','fill','move','save','request','approve','return','withdraw','send','startFinal']),
    lesson:z.number().int().nonnegative().optional(), slot:z.number().int().min(-1).max(15000000).optional(), rules:rulesSchema.optional(),
    changes: academicAllocationSave.shape.changes.optional(), note: z.string().trim().max(500).optional(),
}).strict();
export interface MailConfig { RESEND_API_KEY?: string; ALLOCATION_FROM?: string }
const escapeHtml = (s: string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

function distribution(data: SetupData, scoped: SetupData, stage: Stage, from: string, lessons:Lesson[], times:number[], draft?:Draft, differences:ReturnType<typeof impact>=[]) {
    const names=new Map(teachingGroups(scoped).map(g=>[g.Code,g]));
    const phase = scoped.phases[0];
    const members = new Set(scoped.teachers.map(t => t.Code));
    const team = data.teachers.filter(t => members.has(t.Code) && isTeacherAvailable(t));
    const lead = team.find(t => t.Code === phase.Lead);
    const valid = (address: string) => z.string().email().safeParse(address).success &&
        data.teachers.filter(t => emailOf(t) === address).length === 1;
    if (!lead || !valid(emailOf(lead))) throw Error('Check the phase head email in Academic Setup.');
    const title = draft ? 'Updated allocations and timetable' : stage === 'final' ? 'Final allocations' : 'Tentative allocations';
    const recipients = draft ? differences.map(d=>d.teacher) : [...new Set(scoped.allocations.map(a=>a.Teacher))];
    return recipients.map(code => {
        const teacher = data.teachers.find(t => t.Code === code && members.has(code) && !/^(exited|inactive)$/i.test(t.Status?.trim()??''));
        const delta=differences.find(d=>d.teacher===code);
        const changes=draft && delta ? '<p>Effective '+draft.change.start+' through '+draft.change.end+' (inclusive).</p>'+
            [ ...delta.removed.map(v=>'Removed · '+v), ...delta.added.map(v=>'Added · '+v) ]
                .map(line=>'<div>'+escapeHtml(line)+'</div>').join('') : '';
        if (!teacher || !valid(emailOf(teacher))) throw Error('Check teacher email addresses in Academic Setup.');
        const copies = new Set([emailOf(lead)]);
        const rows = scoped.allocations.filter(a => a.Teacher === code).map(a => {
            const department = scoped.departments.find(d => splitValues(d.Subjects).includes(a.Subject));
            const heads = team.filter(t => department && splitValues(t.HeadDepartments).includes(department.Code));
            if (!heads.length || heads.some(t => !valid(emailOf(t)))) throw Error('Check subject department heads and their email addresses for this phase.');
            heads.forEach(t => copies.add(emailOf(t)));
            const group = names.get(a.Class)!;
            const subject = scoped.subjects.find(s => s.CourseCode === a.Subject)!;
            return '<tr><td style="padding:10px">' + escapeHtml(group.Name) + '</td><td>' + escapeHtml(subject.CourseSubjectName) + '</td><td>' + escapeHtml(group.Mode) + '</td></tr>';
        });
        const weekly = lessons.map((lesson,i)=>({...lesson,time:times[i]})).filter(l=>l.teachers.includes(code))
            .sort((a,b)=>order(a.time,b.time)).map(l=>'<tr><td style="padding:8px">'+slotLabel(l.time)+'</td><td>'+
                escapeHtml(names.get(teacherGroup(l,code))!.Name)+'</td><td>'+
                escapeHtml(scoped.subjects.find(s=>s.CourseCode===teacherSubject(l,code))!.CourseSubjectName)+'</td></tr>');
        for(const a of draft?.before.allocations??[]) if(a.Teacher===code) {
            const department=scoped.departments.find(d=>splitValues(d.Subjects).includes(a.Subject));
            if(department) for(const head of team.filter(t=>splitValues(t.HeadDepartments).includes(department.Code))) {
                if(!valid(emailOf(head))) throw Error('Check subject head email addresses.');
                copies.add(emailOf(head));
            }
        }
        copies.delete(emailOf(teacher));
        return {from, to:[emailOf(teacher)], ...(copies.size ? {cc:[...copies]} : {}),
            subject: title + ' · ' + phase.Name,
            html: '<div style="font:16px Arial;color:#14324a;max-width:640px;margin:auto"><h2 style="background:#10344a;color:white;padding:24px">' +
                title + ' · ' + escapeHtml(phase.Name) + '</h2><p>Hello ' + escapeHtml(teacher.Name) +
                ',</p><p>SMT has approved your ' + (draft?'updated':stage) + ' teaching allocation. Please contact your phase head with any questions.</p>' + changes +
                '<table style="width:100%;text-align:left;background:#eef9f7"><tr><th>Group</th><th>Subject</th><th>Mode</th></tr>' +
                rows.join('') + '</table><h3>Weekly timetable</h3>' +
                (weekly.length ? '<table style="width:100%;text-align:left"><tr><th>Day and time</th><th>Group</th><th>Subject</th></tr>' +
                    weekly.join('') + '</table>' : '<p>No scheduled periods.</p>') + '</div>' };
    });
}

export async function phaseWorkflow(storage: DurableObjectStorage, request: WorkerRequest, env: MailConfig) {
    const query = new URL(request.url).searchParams;
    const email = request.headers.get('X-Smt-Email') || '';
    const admin = request.headers.get('X-Smt-Admin') === '1';
    const input = request.method === 'PUT' ? command.safeParse(await request.json().catch(() => null)) : undefined;
    if (input && !input.success) return deny('Invalid allocation action.',400);
    const action = input?.success ? input.data : undefined;
    const result = await storage.transaction(async tx => {
        const catalogue = await tx.get<SetupCatalogue>(catalogueStorageKey) ?? initialCatalogue;
        const metadata = catalogue.setups.find(s => s.id === catalogue.activeId);
        if (!metadata || metadata.id !== query.get('id')) return deny('The active setup changed. Reload Allocations.',409);
        const key = setupStorageKey(metadata.id);
        const record = normalizeAcademicSetup(await tx.get<Setup2027>(key) ?? initialSetup2027);
        let data = record.data;
        const allowed = admin ? data.phases : ledPhases(data,email);
        if (admin && !allowed.length) return deny('Configure phases and assign a phase head in Academic Setup.',400);
        const phase = allowed.find(p => p.Code === (query.get('phase') || allowed[0]?.Code));
        if (!phase || !email) return deny('No phase is linked to this account. Ask SMT to check the phase lead and staff email.');
        const baseKey = 'phase-review:' + JSON.stringify([metadata.id,phase.Code]);
        const logKey=changeKey(metadata.id,phase.Code);
        const history=await tx.get<Entry[]>(logKey)??[];
        const draftKey=logKey+':draft';
        const draft=await tx.get<Draft>(draftKey);
        const day=query.get('asOf') || today();
        const asOf=day<metadata.startDate?metadata.startDate:day>metadata.endDate?metadata.endDate:day;
        const active=effective(history,asOf);
        const release=active ? await tx.get<Snapshot>(logKey+':'+active.id) : undefined;
        const baseReview=await tx.get<Review>(baseKey);
        const reviewKey=draft?draftKey+':review':baseKey;
        const saved=draft?await tx.get<Review>(reviewKey):baseReview;
        const baseScheduleKey=weekKey(metadata.id,phase.Code);
        const baseRulesKey='phase-rules:' + JSON.stringify([metadata.id,phase.Code]);
        if(draft || release) data=replacePhase(data,phase.Code,(draft??release)!.allocations);
        const absent = new Set(history.filter(h=>h.start<=(draft?.change.start??asOf) && h.end>=(draft?.change.start??asOf)).map(h=>h.original));
        if(draft) absent.add(draft.change.original);
        const planningData={...data,teachers:data.teachers.map(t=>absent.has(t.Code)?{...t,Status:'On leave'}:t)};
        const setup = phaseData(metadata,{...record,data:planningData},[phase.Code]);
        const scoped = setup.data;
        const classes = new Set(teachingGroups(scoped).map(g => g.Code));
        const counts = [...allocationLearnerCounts(data)].filter(([code]) => classes.has(code));
        const staff = new Set(scoped.teachers.map(t => t.Code));
        const subjectCodes=phaseTeachingSubjectCodes(phase.Code,data);
        const editableTeachers=data.teachers.filter(t=>staff.has(t.Code) && isTeacherAvailable(t) &&
            splitValues(t.Phases).length===1 && splitValues(t.Phases)[0]===phase.Code &&
            splitValues(t.TeachingSubjects).every(code=>subjectCodes.has(code))).map(t=>t.Code);
        const full = academicAllocationModel(planningData);
        const slots = full.slots.filter(s => classes.has(s.group.Code));
        const slotsByKey = new Map(slots.map(s=>[s.key,s]));
        const invalidRows = data.allocations.filter(a => classes.has(a.Class) && (!staff.has(a.Teacher) ||
            !slotsByKey.get(allocationKey(a.Class,a.Subject))?.eligible.some(t => t.row.Code === a.Teacher)));
        const invalid = invalidRows.length > 0;
        const invalidKeys = new Set(invalidRows.map(a => allocationKey(a.Class,a.Subject)));
        const openKeys = slots.filter(s => !full.assignments.has(s.key)).map(s => s.key);
        const open = openKeys.length;
        const outstanding = {open:openKeys, invalid:slots.filter(s=>invalidKeys.has(s.key)).map(s=>s.key)};
        const overlapping = slots.some(s => s.phases.length !== 1);
        const issues = [overlapping && 'SMT must resolve overlapping phase programmes.',
            invalid && 'SMT must resolve an ineligible or out-of-phase assignment.',
            !slots.length && 'No teaching slots have been configured.', open > 0 && open + ' open teaching slots.'].filter(Boolean);
        if(draft) {
            if(!staff.has(draft.change.original) || !staff.has(draft.change.replacement)) issues.push('SMT must check staff membership for this change.');
            if(scoped.allocations.some(a=>a.Teacher===draft.change.original)) issues.push('Reassign the outgoing teacher’s remaining lessons.');
            if(!scoped.allocations.some(a=>a.Teacher===draft.change.replacement)) issues.push('Assign the nominated replacement or restart the change.');
        }
        issues.push(...electiveIssues(scoped,new Map(counts)));
        const matrixIssues = [...issues];
        const ready = !issues.length;
        const rulesKey = draft?draftKey+':rules':baseRulesKey;
        const storedRules = !draft && release ? release.rules : await tx.get<PhaseRules>(rulesKey);
        const rules = storedRules ? {...storedRules, unavailable:storedRules.unavailable.filter(r=>staff.has(r.teacher))} : defaults;
        let lessons:Lesson[];
        try { lessons = lessonsFor(scoped,rules); }
        catch { return deny('Check weekly periods in Academic Setup before timetabling.',400); }
        const signature = await digest(lessonSignature(lessons));
        const scheduleKey = draft?draftKey+':week':baseScheduleKey;
        const releasedMatches=release && release.lessons.length===lessons.length && release.lessons.every((l,i)=>
            l.group===lessons[i].group && l.subject===lessons[i].subject && JSON.stringify(l.parts)===JSON.stringify(lessons[i].parts) && JSON.stringify(l.teachers)===JSON.stringify(lessons[i].teachers));
        const week:StoredWeek|undefined = !draft && release ?
            {signature:releasedMatches?signature:'',times:release.times,busy:release.busy} : await tx.get<StoredWeek>(scheduleKey);
        const generated = week?.signature === signature;
        const windowStart=draft?.change.start ?? (action?.action==='startChange'?action.change?.start:undefined) ?? (baseReview?.status==='sent' && baseReview.stage==='final'?asOf:metadata.startDate);
        const windowEnd=draft?.change.end ?? (action?.action==='startChange'?action.change?.end:undefined) ?? (baseReview?.status==='sent' && baseReview.stage==='final'?asOf:metadata.endDate);
        const external = new Map<string,Set<number>>();
        for (const other of data.phases) {
            if (other.Code===phase.Code || !data.teachers.some(t=>staff.has(t.Code) && splitValues(t.Phases).includes(other.Code))) continue;
            const otherWeek = await tx.get<StoredWeek>(weekKey(metadata.id,other.Code));
            const otherKey=changeKey(metadata.id,other.Code);
            const plans:Bookings[]=[];
            const otherHistory=await tx.get<Entry[]>(otherKey)??[];
            // Recheck each date where the other phase's published week can change.
            const boundaries=new Set([windowStart]);
            for(const entry of otherHistory) {
                if(entry.start>windowStart && entry.start<=windowEnd) boundaries.add(entry.start);
                if(entry.end>=windowStart && entry.end<windowEnd) boundaries.add(new Date(Date.parse(entry.end)+86400000).toISOString().slice(0,10));
            }
            const relevant=new Set([...boundaries].map(day=>effective(otherHistory,day)?.id));
            for(const releaseId of relevant) {
                if(!releaseId) {plans.push(otherWeek?.busy??[]);continue;}
                const snapshot=await tx.get<Snapshot>(otherKey+':'+releaseId);
                if(snapshot) plans.push(snapshot.busy);
            }
            const proposed=await tx.get<Draft>(otherKey+':draft');
            if(proposed && proposed.change.start<=windowEnd && proposed.change.end>=windowStart) {
                const pending=await tx.get<StoredWeek>(otherKey+':draft:week');
                if(pending) plans.push(pending.busy);
            }
            for (const [code,periods] of plans.flat()) {
                if (!staff.has(code)) continue;
                const used = external.get(code) ?? new Set<number>();
                periods.forEach(t=>used.add(t));
                external.set(code,used);
            }
        }
        const outside:Bookings = [...external].map(([code,periods])=>[code,[...periods]]);
        const blocked=blockedSlots(lessons,outside,rules);
        const checked = timetable(lessons,generated ? week.times : [],blocked);
        const pinned = generated ? (week.pinned ?? []).filter(i=>checked.times[i]>=0) : [];
        const schedule = {generated, times:checked.times, blocked, rules, pinned};
        if (lessons.length && !generated) issues.push('Generate the timetable for the current allocations.');
        else if (checked.missing) issues.push(checked.missing + ' unscheduled periods. Resolve clashes before review.');
        const differences=draft ? impact(draft.before,{allocations:scoped.allocations,lessons,times:checked.times,rules,busy:[]},scoped) : [];
        const affected=differences.filter(d=>!data.teachers.some(t=>t.Code===d.teacher && /^(exited|inactive)$/i.test(t.Status?.trim()??'')));
        if(draft && !affected.length) issues.push('No active teachers are affected by this change.');
        const fingerprint = await digest([...(draft?[draft.id,draft.change,differences]:[]),scoped,counts,data.teachers.filter(t => staff.has(t.Code)).map(emailOf),issues,schedule.times,...(storedRules?[rules]:[])]);
        const stage = saved?.stage ?? 'tentative';
        const review: Review = saved && (saved.fingerprint === fingerprint || ['sent','sending'].includes(saved.status)) ? saved :
            {stage, fingerprint, revision: saved?.revision ?? 0, status:'draft'};
        const changed = !draft && release ? !releasedMatches : review.fingerprint !== fingerprint;
        const mailReady = Boolean(env.RESEND_API_KEY && env.ALLOCATION_FROM);
        if (!action) {
            const phases = await Promise.all(allowed.map(async p => {
                const entry = await tx.get<Review>(changeKey(metadata.id,p.Code)+':draft:review') ?? await tx.get<Review>('phase-review:' + JSON.stringify([metadata.id,p.Code]));
                return {code:p.Code, name:p.Name, pending: entry?.status === 'pending'};
            }));
            // Share totals only for this phase’s teachers. Never expose other phases’ class lists.
            const schoolLoads=[...full.teachers].filter(([code])=>staff.has(code)).map(([code,t])=>[code,planningLoad(t)]);
            return reply({setup, schoolLoads, ready, editableTeachers, outstanding, matrixIssues, open, schedule, counts, phases, admin, stage, issues, changed, mailReady,
                asOf, history:history.map(h=>({...h,original:staff.has(h.original)?h.original:'',replacement:staff.has(h.replacement)?h.replacement:'',affected:h.affected.filter(code=>staff.has(code))})),
                change:draft && {...draft.change,original:staff.has(draft.change.original)?draft.change.original:'',replacement:staff.has(draft.change.replacement)?draft.change.replacement:''}, differences, recipients:affected.map(d=>d.teacher), editable: !admin && !overlapping &&
                ['draft','returned'].includes(review.status), review: {revision:review.revision,status:review.status,note:review.note,
                    requestedAt:review.requestedAt, reviewedAt:review.reviewedAt, sentAt:review.sentAt}});
        }
        if (query.get('phase') !== phase.Code || action.version !== record.version || action.revision !== review.revision ||
            action.stage !== stage) return deny('This plan has changed. Refresh before continuing.',409);
        const now = new Date().toISOString();
        const next = { ...review, revision:review.revision+1 };
        let optimisation: {before:number; after:number; moved:number; released:number} | undefined;
        function summary(times:number[],keep:number[]) {
            return {
                before: schedule.times.filter(t=>t<0).length,
                after: times.filter(t=>t<0).length,
                moved: times.filter((t,i)=>t>=0 && schedule.times[i]>=0 && t!==schedule.times[i]).length,
                released: pinned.length-keep.length,
            };
        }
        if (admin) {
            if (review.status !== 'pending' || review.requester === email || !['approve','return'].includes(action.action)) return deny('Only an independent SMT review is allowed.');
            if (action.action === 'return' && !action.note) return deny('Explain what the phase head should change.',400);
            if (action.action === 'approve' && issues.length) return deny('Resolve the open issues before approval.',409);
            Object.assign(next,{status:action.action === 'approve' ? 'approved' : 'returned',note:action.note,reviewer:email,reviewedAt:now});
        } else if(action.action==='startChange' && action.change && !draft && stage==='final' && review.status==='sent' && !overlapping) {
            const c=action.change;
            if(c.start<metadata.startDate || c.end>metadata.endDate || c.start>c.end ||
                (c.reason==='Resignation' && c.end!==metadata.endDate)) return deny('Check the effective dates against the academic calendar.',400);
            if(!staff.has(c.original)||!staff.has(c.replacement)||c.original===c.replacement) return deny('Choose two different teachers in this phase.');
            const prior=effective(history,c.start);
            if(history.some(h=>h.start>c.start && h.start<=c.end) || (prior && prior.end<c.end))
                return deny('This period crosses a published change. Split the request at that date.',409);
            const before=await tx.get<Snapshot>(prior?logKey+':'+prior.id:baseKey+':final');
            if(!before?.lessons || !before.rules) return deny('A final timetable and allocation snapshot is required.',409);
            if(!before.allocations.some(a=>a.Teacher===c.original)) return deny('The selected teacher has no assignments for this period.',400);
            if(before.allocations.some(a=>!staff.has(a.Teacher)||!classes.has(a.Class))) return deny('Review changed phase membership before starting an override.',409);
            const priorAbsences=new Set(history.filter(h=>h.start<=c.start && h.end>=c.start).map(h=>h.original));
            if(priorAbsences.has(c.replacement)) return deny('This teacher is unavailable during the selected period.',400);
            const candidates=academicAllocationModel(data).slots;
            let transferred=0;
            const allocations=before.allocations.flatMap(a=>{
                if(a.Teacher!==c.original) return [a];
                if(before.allocations.some(b=>b.Teacher===c.replacement && b.Class===a.Class && b.Subject===a.Subject)) return [];
                if(!candidates.some(s=>s.key===allocationKey(a.Class,a.Subject) && s.eligible.some(t=>t.row.Code===c.replacement))) return [];
                transferred++;
                return [{...a,Teacher:c.replacement}];
            });
            if(!transferred) return deny('Choose a replacement eligible for at least one assignment.',400);
            const problem=electiveIssues({...scoped,allocations},new Map(counts))[0];
            if(problem) return deny(problem,400);
            const revised=lessonsFor({...scoped,allocations},before.rules);
            const baseline=new Map<string,number[]>();
            before.lessons.forEach((l,i)=>{
                const k=allocationKey(l.group,l.subject);
                baseline.set(k,[...(baseline.get(k)??[]),before.times[i]]);
            });
            const originalTimes=revised.map(l=>baseline.get(allocationKey(l.group,l.subject))?.[l.occurrence-1]??-1);
            const adjusted=timetable(revised,originalTimes,blockedSlots(revised,outside,before.rules),true);
            const sig=await digest(lessonSignature(revised));
            await tx.put(draftKey,{id:crypto.randomUUID(),change:c,before,allocations});
            await tx.put(draftKey+':week',{signature:sig,times:adjusted.times,busy:reservations(revised,adjusted.times)});
            await tx.put(draftKey+':rules',before.rules);
            await tx.put(draftKey+':review',{stage:'change',status:'draft',fingerprint:'',revision:next.revision});
            return reply({ok:true});
        } else if(action.action==='cancelChange' && draft && baseReview && ['draft','returned'].includes(review.status)) {
            for(const k of [draftKey,reviewKey,rulesKey,scheduleKey]) await tx.delete(k);
            await tx.put(baseKey,{...baseReview,revision:next.revision});
            return reply({ok:true});
        } else if (action.action==='configure' && action.rules && ready && ['draft','returned'].includes(review.status)) {
            const problem=rulesProblem(action.rules,staff);
            if(problem) return deny(problem,400);
            const revised=lessonsFor(scoped,action.rules);
            const limits=blockedSlots(revised,outside,action.rules);
            if(generated) {
                const valid=timetable(revised,schedule.times,limits);
                const keep=pinned.filter(i=>valid.times[i]>=0);
                const plan=timetable(revised,valid.times,limits,true,true,keep);
                optimisation=summary(plan.times,keep);
                await tx.put(scheduleKey,{signature,times:plan.times,pinned:keep,busy:reservations(revised,plan.times)});
            }
            await tx.put(rulesKey,action.rules);
            next.status='draft';
        } else if (['generate','move','fill','optimise','fix','fixAll'].includes(action.action) && ready &&
            ['draft','returned'].includes(review.status)) {
            const candidate = action.action==='generate' ? [] : [...schedule.times];
            const applyingFix = action.action==='fix' || action.action==='fixAll';
            if (applyingFix) {
                const fix = action.action==='fixAll' ? suggestAllFixes(lessons,schedule) : suggestFix(lessons,schedule,action.lesson ?? -1);
                if (!fix.length || JSON.stringify(action.fix)!==JSON.stringify(fix))
                    return deny('The suggested fix changed. Review the latest timetable.',409);
                for (const [i,,to] of fix) candidate[i]=to;
            }
            if (action.action==='move') {
                if (!generated || action.lesson===undefined || !lessons[action.lesson] || action.slot===undefined)
                    return deny('Reload the timetable and select a lesson.',409);
                candidate[action.lesson]=action.slot;
            }
            const keep=action.action==='generate'?[]:pinned.filter(i=>action.action!=='move' || i!==action.lesson);
            if(action.action==='move' && action.slot!>=0) keep.push(action.lesson!);
            const proposed = timetable(lessons,candidate,blocked,action.action!=='move' && !applyingFix,
                action.action==='generate' || action.action==='optimise',keep);
            if (proposed.conflicts.length) return deny('This period is unavailable for the teacher, group or mode.',409);
            if(action.action!=='move') optimisation=summary(proposed.times,keep);
            await tx.put(scheduleKey,{signature,pinned:keep,times:proposed.times,busy:reservations(lessons,proposed.times)});
            next.status='draft';
        } else if (action.action==='teacherSubjects' && action.teacherEdit && !draft && !overlapping &&
            ['draft','returned'].includes(review.status)) {
            const {code,subjects}=action.teacherEdit;
            if (!editableTeachers.includes(code) || subjects.some(c=>!subjectCodes.has(c) || !data.subjects.some(s=>s.CourseCode===c)))
                return deny('Only SMT can change shared or out-of-phase teaching subjects.');
            const teacher=data.teachers.find(t=>t.Code===code)!;
            const options=teachingOptions(data,teacher);
            const linked=new Set(options.departments.map(d=>d.Code));
            const existing=splitValues(teacher.Departments);
            const requested=action.teacherEdit.departments ?? existing.filter(c=>linked.has(c));
            if(requested.some(c=>!linked.has(c))) return deny('Choose departments linked to your phase.');
            const Departments=[...new Set([...existing.filter(c=>!linked.has(c)),...requested])].join(';');
            const allowed=teachingOptions(data,{...teacher,Departments}).subjects;
            if(subjects.some(c=>!allowed.has(c))) return deny('Choose subjects in the selected departments.');
            const updated={...data,teachers:data.teachers.map(t=>t.Code===code ? {...t,Departments,TeachingSubjects:[...new Set(subjects)].join(';')} : t)};
            const revised=academicAllocationModel(updated);
            const allowedKeys=new Set(revised.slots.filter(s=>s.eligible.some(t=>t.row.Code===code)).map(s=>s.key));
            if (data.allocations.some(a=>a.Teacher===code && !allowedKeys.has(allocationKey(a.Class,a.Subject))))
                return deny('Reassign this teacher’s affected lessons before removing a subject.',409);
            const version=record.version+1;
            await tx.put(key,{...record,version,data:updated,audit:[{version,at:now,action:'Saved'},...record.audit].slice(0,25)});
            next.status='draft';
        } else if (action.action === 'save' && action.changes && !overlapping && ['draft','returned'].includes(review.status)) {
            if (action.changes.some(a => !slotsByKey.has(allocationKey(a.Class,a.Subject)) ||
                (a.Teacher && !staff.has(a.Teacher)) || full.assignments.get(allocationKey(a.Class,a.Subject))?.some(t => !staff.has(t.Teacher)))) return deny('This assignment is outside your phase.');
            try {
                const updated = applyAcademicAllocations(planningData,action.changes);
                const version = record.version+1;
                await tx.delete(scheduleKey);
                if(draft) await tx.put(draftKey,{...draft,allocations:updated.allocations.filter(a=>classes.has(a.Class))});
                else await tx.put(key,{...record,version,data:updated,audit:[{version,at:now,action:'Saved'},...record.audit].slice(0,25)});
            } catch { return deny('Check teacher eligibility and the selected assignments.',400); }
        } else if (action.action === 'request' && ['draft','returned'].includes(review.status) && !issues.length) {
            Object.assign(next,{status:'pending',requester:email,requestedAt:now,note:'',reviewer:'',reviewedAt:''});
        } else if (action.action === 'withdraw' && ['pending','approved'].includes(review.status)) {
            next.status='draft';
        } else if (action.action === 'startFinal' && stage === 'tentative' && review.status === 'sent') {
            await tx.put(reviewKey,{stage:'final',status:'draft',fingerprint,revision:next.revision});
            return reply({ok:true});
        } else if (action.action === 'send' && ['approved','sending'].includes(review.status) && !issues.length && !changed && review.reviewer && review.reviewer !== email) {
            if (!mailReady) return deny('SMT must configure email delivery first.',503);
            if (review.started && Date.now()-review.started > 23*3600000) return deny('Ask SMT to reconcile delivery before retrying.',409);
            try {
                const messages = distribution(data,scoped,stage,env.ALLOCATION_FROM!,lessons,schedule.times,draft,affected);
                if (!messages.length || messages.length > 100) return deny('Email batches require 1–100 teachers.',400);
                next.status='sending';
                next.batch ||= crypto.randomUUID();
                next.started ||= Date.now();
                await tx.put(reviewKey,next);
                const identities = data.teachers.filter(t => staff.has(t.Code)).map(t => [t.Code, emailOf(t)]);
                return {identities,messages,next,reviewKey,scoped,counts,lessons,rules,times:schedule.times,draft,draftKey,baseKey,baseReview,logKey,affected};
            } catch (error) { return deny(error instanceof Error ? error.message : 'Check the phase contacts.',400); }
        } else return deny('This step is locked. Check the current SMT review status.');
        await tx.put(reviewKey,next);
        return reply({ok:true,optimisation});
    });
    if (!('messages' in result)) return result;
    const {identities,messages,next,reviewKey,scoped,counts,lessons,times,rules,draft,draftKey,baseKey,baseReview,logKey,affected} = result;
    try {
        const response = await fetch('https://api.resend.com/emails/batch',{method:'POST',
            headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':next.batch!},
            body:JSON.stringify(messages), signal:AbortSignal.timeout(15000)});
        if (response.ok) {
            const receipt = await response.json() as {data?: {id:string}[]};
            if (receipt.data?.length === messages.length) {
                const sent = {...next,status:'sent',sentAt:new Date().toISOString()};
                await storage.transaction(async tx => {
                    const current = await tx.get<Review>(reviewKey);
                    if (current?.batch !== next.batch || current.status !== 'sending') return;
                    const snapshot={sent,receipt,
                        identities,
                        groups:teachingGroups(scoped).map(g=>[g.Code,g.Name]),
                        subjects:scoped.subjects.map(s=>[s.CourseCode,s.CourseSubjectName]),
                        allocations:scoped.allocations,counts,times,rules,busy:reservations(lessons,times),
                        lessons:lessons.map(({group,subject,teachers,parts})=>({group,subject,teachers,parts}))};
                    if(draft && baseReview) {
                        const history=await tx.get<Entry[]>(logKey)??[];
                        await tx.put(logKey+':'+draft.id,snapshot);
                        await tx.put(logKey,[...history,{...draft.change,id:draft.id,sentAt:sent.sentAt,affected:affected.map(d=>d.teacher)}]);
                        await tx.put(baseKey,{...baseReview,revision:sent.revision});
                        for(const k of [draftKey,reviewKey,draftKey+':rules',draftKey+':week']) await tx.delete(k);
                    } else {
                        await tx.put(reviewKey,sent);
                        await tx.put(reviewKey+':'+next.stage,snapshot);
                    }
                });
                return reply({ok:true});
            }
        }
    } catch { /* Keep the same batch key for a safe retry. */ }
    return deny('Email acceptance is unconfirmed. Retry this same batch within 23 hours.',502);
}
