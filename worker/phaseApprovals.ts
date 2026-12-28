import { defaults, order, rulesProblem, rulesSchema, type PhaseRules } from '../utils/phaseRules';
import { blockedSlots, lessonsFor, reservations, slotLabel, timetable, type Bookings, type Lesson } from '../utils/phaseTimetable';
import type { DurableObjectStorage, Request as WorkerRequest } from '@cloudflare/workers-types';
import { z } from 'zod';
import { phaseIncludesProgramme, phaseHeadTeachers, splitValues, isTeacherAvailable, normalizeAcademicSetup, initialSetup2027, type SetupData, type Setup2027 } from '../utils/academicSetup2027';
import { academicAllocationModel, academicAllocationSave, allocationKey, applyAcademicAllocations } from '../utils/allocation2027';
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
        phases, programmes, groups, teachers, allocations,
    };
    return { ...active, data: scoped, phaseHead: phases.length > 0 };
}

type Stage = 'tentative' | 'final';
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
    revision: z.number().int().nonnegative(), stage: z.enum(['tentative','final']),
    action: z.enum(['configure','optimise','generate','fill','move','save','request','approve','return','withdraw','send','startFinal']),
    lesson:z.number().int().nonnegative().optional(), slot:z.number().int().min(-1).max(15000000).optional(), rules:rulesSchema.optional(),
    changes: academicAllocationSave.shape.changes.optional(), note: z.string().trim().max(500).optional(),
}).strict();
export interface MailConfig { RESEND_API_KEY?: string; ALLOCATION_FROM?: string }
const escapeHtml = (s: string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

function distribution(data: SetupData, scoped: SetupData, stage: Stage, from: string, lessons:Lesson[], times:number[]) {
    const phase = scoped.phases[0];
    const members = new Set(scoped.teachers.map(t => t.Code));
    const team = data.teachers.filter(t => members.has(t.Code) && isTeacherAvailable(t));
    const lead = team.find(t => t.Code === phase.Lead);
    const valid = (address: string) => z.string().email().safeParse(address).success &&
        data.teachers.filter(t => emailOf(t) === address).length === 1;
    if (!lead || !valid(emailOf(lead))) throw Error('Check the phase head email in Academic Setup.');
    const title = stage === 'final' ? 'Final allocations' : 'Tentative allocations';
    return [...new Set(scoped.allocations.map(a => a.Teacher))].map(code => {
        const teacher = team.find(t => t.Code === code);
        if (!teacher || !valid(emailOf(teacher))) throw Error('Check teacher email addresses in Academic Setup.');
        const copies = new Set([emailOf(lead)]);
        const rows = scoped.allocations.filter(a => a.Teacher === code).map(a => {
            const department = scoped.departments.find(d => splitValues(d.Subjects).includes(a.Subject));
            const heads = team.filter(t => department && splitValues(t.HeadDepartments).includes(department.Code));
            if (!heads.length || heads.some(t => !valid(emailOf(t)))) throw Error('Check subject department heads and their email addresses for this phase.');
            heads.forEach(t => copies.add(emailOf(t)));
            const group = scoped.groups.find(g => g.Code === a.Class)!;
            const subject = scoped.subjects.find(s => s.CourseCode === a.Subject)!;
            return '<tr><td style="padding:10px">' + escapeHtml(group.Name) + '</td><td>' + escapeHtml(subject.CourseSubjectName) + '</td><td>' + escapeHtml(group.Mode) + '</td></tr>';
        });
        const weekly = lessons.map((lesson,i)=>({...lesson,time:times[i]})).filter(l=>l.teachers.includes(code))
            .sort((a,b)=>order(a.time,b.time)).map(l=>'<tr><td style="padding:8px">'+slotLabel(l.time)+'</td><td>'+
                escapeHtml(scoped.groups.find(g=>g.Code===l.group)!.Name)+'</td><td>'+
                escapeHtml(scoped.subjects.find(s=>s.CourseCode===l.subject)!.CourseSubjectName)+'</td></tr>');
        copies.delete(emailOf(teacher));
        return {from, to:[emailOf(teacher)], ...(copies.size ? {cc:[...copies]} : {}),
            subject: title + ' · ' + phase.Name,
            html: '<div style="font:16px Arial;color:#14324a;max-width:640px;margin:auto"><h2 style="background:#10344a;color:white;padding:24px">' +
                title + ' · ' + escapeHtml(phase.Name) + '</h2><p>Hello ' + escapeHtml(teacher.Name) +
                ',</p><p>SMT has approved your ' + stage + ' teaching allocation. Please contact your phase head with any questions.</p>' +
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
        const data = record.data;
        const allowed = admin ? data.phases : ledPhases(data,email);
        if (admin && !allowed.length) return deny('Configure phases and assign a phase head in Academic Setup.',400);
        const phase = allowed.find(p => p.Code === (query.get('phase') || allowed[0]?.Code));
        if (!phase || !email) return deny('No phase is linked to this account. Ask SMT to check the phase lead and staff email.');
        const setup = phaseData(metadata,record,[phase.Code]);
        const scoped = setup.data;
        const classes = new Set(scoped.groups.map(g => g.Code));
        const counts = [...allocationLearnerCounts(data)].filter(([code]) => classes.has(code));
        const staff = new Set(scoped.teachers.map(t => t.Code));
        const full = academicAllocationModel(data);
        const slots = full.slots.filter(s => classes.has(s.group.Code));
        const invalid = data.allocations.some(a => classes.has(a.Class) && (!staff.has(a.Teacher) ||
            !slots.some(s => s.key === allocationKey(a.Class,a.Subject) && s.eligible.some(t => t.row.Code === a.Teacher))));
        const open = slots.filter(s => !full.assignments.has(s.key)).length;
        const overlapping = slots.some(s => s.phases.length !== 1);
        const issues = [overlapping && 'SMT must resolve overlapping phase programmes.',
            invalid && 'SMT must resolve an ineligible or out-of-phase assignment.',
            !slots.length && 'No teaching slots have been configured.', open > 0 && open + ' open teaching slots.'].filter(Boolean);
        const reviewKey = 'phase-review:' + JSON.stringify([metadata.id,phase.Code]);
        const saved = await tx.get<Review>(reviewKey);
        const ready = !issues.length;
        const rulesKey = 'phase-rules:' + JSON.stringify([metadata.id,phase.Code]);
        const storedRules = await tx.get<PhaseRules>(rulesKey);
        const rules = storedRules ? {...storedRules, unavailable:storedRules.unavailable.filter(r=>staff.has(r.teacher))} : defaults;
        let lessons:Lesson[];
        try { lessons = lessonsFor(scoped,rules); }
        catch { return deny('Check weekly periods in Academic Setup before timetabling.',400); }
        const signature = await digest(lessons.map(l=>[l.group,l.subject,l.teachers,l.occurrence]));
        const scheduleKey = weekKey(metadata.id,phase.Code);
        const week = await tx.get<StoredWeek>(scheduleKey);
        const generated = week?.signature === signature;
        const external = new Map<string,Set<number>>();
        for (const other of data.phases) {
            if (other.Code===phase.Code || !data.teachers.some(t=>staff.has(t.Code) && splitValues(t.Phases).includes(other.Code))) continue;
            const otherWeek = await tx.get<StoredWeek>(weekKey(metadata.id,other.Code));
            for (const [code,periods] of otherWeek?.busy ?? []) {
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
        const fingerprint = await digest([scoped,counts,data.teachers.filter(t => staff.has(t.Code)).map(emailOf),issues,schedule.times,...(storedRules?[rules]:[])]);
        const stage = saved?.stage ?? 'tentative';
        const review: Review = saved && (saved.fingerprint === fingerprint || ['sent','sending'].includes(saved.status)) ? saved :
            {stage, fingerprint, revision: saved?.revision ?? 0, status:'draft'};
        const changed = review.fingerprint !== fingerprint;
        const mailReady = Boolean(env.RESEND_API_KEY && env.ALLOCATION_FROM);
        if (!action) {
            const phases = await Promise.all(allowed.map(async p => {
                const entry = await tx.get<Review>('phase-review:' + JSON.stringify([metadata.id,p.Code]));
                return {code:p.Code, name:p.Name, pending: entry?.status === 'pending'};
            }));
            return reply({setup, ready, schedule, counts, phases, admin, stage, issues, changed, mailReady, editable: !admin && !overlapping &&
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
        } else if (action.action==='configure' && action.rules && !overlapping && ['draft','returned'].includes(review.status)) {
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
        } else if (['generate','move','fill','optimise'].includes(action.action) && !overlapping &&
            ['draft','returned'].includes(review.status) && !invalid && !open && slots.length) {
            const candidate = action.action==='generate' ? [] : [...schedule.times];
            if (action.action==='move') {
                if (!generated || action.lesson===undefined || !lessons[action.lesson] || action.slot===undefined)
                    return deny('Reload the timetable and select a lesson.',409);
                candidate[action.lesson]=action.slot;
            }
            const keep=action.action==='generate'?[]:pinned.filter(i=>action.action!=='move' || i!==action.lesson);
            if(action.action==='move' && action.slot!>=0) keep.push(action.lesson!);
            const proposed = timetable(lessons,candidate,blocked,action.action!=='move',
                action.action==='generate' || action.action==='optimise',keep);
            if (proposed.conflicts.length) return deny('This period is unavailable for the teacher, group or mode.',409);
            if(action.action!=='move') optimisation=summary(proposed.times,keep);
            await tx.put(scheduleKey,{signature,pinned:keep,times:proposed.times,busy:reservations(lessons,proposed.times)});
            next.status='draft';
        } else if (action.action === 'save' && action.changes && !overlapping && ['draft','returned'].includes(review.status)) {
            if (action.changes.some(a => !slots.some(s => s.key === allocationKey(a.Class,a.Subject)) ||
                (a.Teacher && !staff.has(a.Teacher)) || full.assignments.get(allocationKey(a.Class,a.Subject))?.some(t => !staff.has(t.Teacher)))) return deny('This assignment is outside your phase.');
            try {
                const updated = applyAcademicAllocations(data,action.changes);
                const version = record.version+1;
                await tx.delete(scheduleKey);
                await tx.put(key,{...record,version,data:updated,audit:[{version,at:now,action:'Saved'},...record.audit].slice(0,25)});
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
                const messages = distribution(data,scoped,stage,env.ALLOCATION_FROM!,lessons,schedule.times);
                if (!messages.length || messages.length > 100) return deny('Email batches require 1–100 teachers.',400);
                next.status='sending';
                next.batch ||= crypto.randomUUID();
                next.started ||= Date.now();
                await tx.put(reviewKey,next);
                return {messages,next,reviewKey,scoped,counts,lessons,rules,times:schedule.times};
            } catch (error) { return deny(error instanceof Error ? error.message : 'Check the phase contacts.',400); }
        } else return deny('This step is locked. Check the current SMT review status.');
        await tx.put(reviewKey,next);
        return reply({ok:true,optimisation});
    });
    if (!('messages' in result)) return result;
    const {messages,next,reviewKey,scoped,counts,lessons,times,rules} = result;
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
                    await tx.put(reviewKey,sent);
                    await tx.put(reviewKey+':'+next.stage,{sent,receipt,allocations:scoped.allocations,counts,times,rules,lessons:lessons.map(({group,subject,teachers})=>({group,subject,teachers}))});
                });
                return reply({ok:true});
            }
        }
    } catch { /* Keep the same batch key for a safe retry. */ }
    return deny('Email acceptance is unconfirmed. Retry this same batch within 23 hours.',502);
}
