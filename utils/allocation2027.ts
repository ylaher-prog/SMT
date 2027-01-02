import { electiveColours } from '../utils/electiveColours';
import { teachingMerges } from './academicSetup2027';
import { allocationLearnerCounts } from './learnerProjections';
import { z } from 'zod';
import { splitElectiveBlocks, allocationSubjects, mergeBreakdown, teachingGroups, mergeCounts, classElectives, manualSplit, electiveCounts, electiveIssues, classSubjects, isTeacherAvailable, periodLimits, phaseIncludesProgramme, programmeAllowsMode, programmeModes, configuredSetupYear, splitValues, teacherLearnerLimit, teacherProgrammeCodes, type SetupData, type SetupRow } from './academicSetup2027';

export const normalized = (text = '') => text.trim().toLowerCase();

export function programmeCandidates(input: string, programmes: SetupRow[], className = '', year = '2027 SH Jan-Dec') {
    const query = normalized(input);
    const yearProgrammes = programmes.filter(row => row.AcademicYear === year);
    if (query) {
        return yearProgrammes.filter(row => [row.Code, row.ProgramName, row.SourceCode].some(value => normalized(value) === query));
    }
    const name = normalized(className);
    const exact = yearProgrammes.filter(row => normalized(row.Code) && name.includes(normalized(row.Code)));
    if (exact.length) return exact;
    const tokens = new Set(name.split(/[^a-z0-9]+/).map(token => token.replace(/^0+(?=\d+$)/, '')));
    return yearProgrammes.filter(row => {
        const [curriculum] = normalized(row.Code).split('-');
        return curriculum && tokens.has(curriculum) && tokens.has(normalized(row.Grade));
    });
}

function linkClassGroups(data: SetupData) {
    let changed = false;
    const groups = data.groups.map(group => {
        const candidates = programmeCandidates(group.Programme, data.programmes, group.Name, configuredSetupYear(data));
        if (candidates.length !== 1 || !programmeAllowsMode(data, candidates[0], group.Mode)) {
            return group;
        }
        const programme = candidates[0];
        if (programme.Code === group.Programme) return group;
        changed = true;
        return { ...group, Programme: programme.Code };
    });
    return changed ? groups : data.groups;
}

export const allocationKey = (group: string, subject: string) => JSON.stringify([group, subject]);
const code = z.string().min(1).max(2400);
export const academicAllocationChange = z.object({ Class: code, Subject: code, Teacher: code.or(z.literal('')), clear: z.literal('all').optional() });
export const academicAllocationSave = z.object({
    version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1),
    changes: z.array(academicAllocationChange).min(1).max(1000),
});
export type AcademicAllocationChange = z.infer<typeof academicAllocationChange>;

export function academicAllocationModel(data: SetupData, learnerCounts = allocationLearnerCounts(data)) {
    const year = configuredSetupYear(data);
    const programmes = new Map(data.programmes.filter(row => row.AcademicYear === year).map(row => [row.Code, row]));
    const rows=teachingGroups(data);
    learnerCounts=mergeCounts(data,learnerCounts);
    const merges=teachingMerges(data);
    const memberships=new Map(merges.map(m=>[m.code,m.members]));
    const moved=new Set(merges.flatMap(m=>m.members.flatMap(c=>m.subjects.map(s=>allocationKey(c,s)))));
    const groups = new Map(rows.map(row => [row.Code, row]));
    const subjects = new Map(data.subjects.map(row => [row.CourseCode, { row, periods: periodLimits(row.Periods) }]));
    const departmentBySubject = new Map(data.departments.flatMap(row =>
        splitValues(row.Subjects).map(code => [code, row] as const)));
    const teachers = new Map(data.teachers.map(row => [row.Code, {
        row, programmes: new Set(teacherProgrammeCodes(row, data)),
        departments: new Set([...splitValues(row.Departments), ...splitValues(row.HeadDepartments)]),
        subjects: new Set(splitValues(row.TeachingSubjects)), limits: periodLimits(row.MaxPeriods),
        maxLearners: teacherLearnerLimit(row.MaxLearners) ?? 0, byMode: new Map<string, number>(),
        plannedLoads: new Map<string,number>(), missingSize:false,
        groupLoads: new Map<string,number>(), groupCodes: new Set<string>(), learners: 0, unknownLearners: false,
    }]));
    // Reserve the configured maximum only for planning. The matrix keeps showing pending counts.
    const planningCounts = new Map(learnerCounts);
    for (const group of rows) {
        const max = Number(group.Learners);
        if (!planningCounts.has(group.Code) && Number.isSafeInteger(max) && max > 0)
            planningCounts.set(group.Code,max);
    }
    const blocks=splitElectiveBlocks(data);
    const actualParts=mergeBreakdown(data,learnerCounts,blocks);
    const plannedParts=mergeBreakdown(data,planningCounts,blocks);
    function size(parts:Map<string,number>|undefined, fallback:number|undefined) {
        return parts ? [...parts.values()].reduce((a,b)=>a+b,0) : fallback;
    }
    const modePeriods=new Map([...subjects].map(([code,s])=>[code,s.periods]));
    const splits=new Map<string,{name:string; percent?:number; count?:number; planned?:number; parallel:string[]}>();
    if(data.electiveGroups?.length) for(const group of rows) {
        const total=learnerCounts.get(group.Code);
        const courses=allocationSubjects(group,programmes.get(group.Programme),modePeriods);
        for(const elective of new Set(classElectives(data,courses).values())) {
            const counts=total===undefined && !manualSplit(elective) ? undefined : electiveCounts(elective,total??0);
            const max=planningCounts.get(group.Code);
            const planned=counts ?? (max===undefined ? undefined : electiveCounts(elective,max));
            for(const {code,percent} of elective.options) splits.set(allocationKey(group.Code,code),
                {name:elective.name,percent,count:counts?.get(code),planned:planned?.get(code),parallel:elective.options.filter(o=>o.code!==code).map(o=>o.code)});
        }
    }
    for(const [key,block] of blocks) {
        const [,code]=JSON.parse(key);
        if(!splits.has(key)) splits.set(key,{name:block.elective.name,
            percent:block.elective.options.find(o=>o.code===code)?.percent,parallel:[]});
    }
    const assignments = new Map<string, SetupRow[]>();

    for (const row of data.allocations) {
        const key = allocationKey(row.Class, row.Subject);
        const existing = assignments.get(key) ?? [];
        existing.push(row);
        assignments.set(key, existing);
        const group = groups.get(row.Class);
        const teacher = teachers.get(row.Teacher);
        if (!teacher || !group) continue;
        const periods = subjects.get(row.Subject)?.periods.get(group.Mode) ?? 0;
        teacher.byMode.set(group.Mode, (teacher.byMode.get(group.Mode) ?? 0) + periods);
        const count = splits.get(key)?.count ?? learnerCounts.get(group.Code);
        const planned = splits.get(key)?.planned ?? planningCounts.get(group.Code);
        const actual=actualParts.get(group.Code)?.get(row.Subject);
        const estimate=plannedParts.get(group.Code)?.get(row.Subject);
        if (planned === undefined || (plannedParts.has(group.Code) && !estimate)) teacher.missingSize = true;
        else for(const [code,n] of estimate??[[group.Code,planned] as const])
            teacher.plannedLoads.set(code,Math.max(n,teacher.plannedLoads.get(code)??0));
        if (count === undefined || (actualParts.has(group.Code) && !actual)) teacher.unknownLearners = true;
        else for(const [code,n] of actual??[[group.Code,count] as const]) {
            const prior=teacher.groupLoads.get(code)??0;
            teacher.learners+=Math.max(0,n-prior);
            teacher.groupLoads.set(code,Math.max(prior,n));
        }
        teacher.groupCodes.add(group.Code);
    }

    // Groups on the same programme, subject and mode share the eligibility rules.
    const available = [...teachers.values()].filter(t => isTeacherAvailable(t.row));
    const eligibility = new Map<string, typeof available>();
    const slots = rows.flatMap(group => {
        const programme = programmes.get(group.Programme);
        if (!programme) return [];
        const modeAllowed = programmeAllowsMode(data, programme, group.Mode);
        const phases = data.phases.filter(phase => phaseIncludesProgramme(phase, programme));
        return classSubjects(group, programme).flatMap(code => {
            if(moved.has(allocationKey(group.Code,code))) return [];
            const linked = subjects.get(code);
            if (!linked) return [];
            const periods = linked.periods.get(group.Mode) ?? 0;
            const scheduled = periods > 0;
            const key = allocationKey(group.Code, code);
            // Keep older assignments visible so they can still be reviewed or removed.
            const offered = modeAllowed && linked.periods.has(group.Mode);
            if (!offered && !assignments.has(key)) return [];
            const department = departmentBySubject.get(code);
            const eligibilityKey = JSON.stringify([programme.Code,code,group.Mode]);
            let eligible = eligibility.get(eligibilityKey);
            if (!eligible) {
                eligible = available.filter(teacher => offered &&
                    teacher.programmes.has(programme.Code) &&
                    (!scheduled || (periods > 0 && (teacher.limits.get(group.Mode) ?? 0) > 0)) &&
                    (department ? teacher.departments.has(department.Code) && (!teacher.subjects.size || teacher.subjects.has(code))
                        : teacher.subjects.has(code)));
                eligibility.set(eligibilityKey,eligible);
            }
            const elective=splits.get(key);
            const groupCount=learnerCounts.get(group.Code);
            const parts=actualParts.get(group.Code)?.get(code);
            const estimates=plannedParts.get(group.Code)?.get(code);
            const plannedCount=size(estimates, plannedParts.has(group.Code)?undefined:elective?.planned ?? planningCounts.get(group.Code));
            const learnerCount=size(parts, actualParts.has(group.Code)?undefined:elective?.count ?? groupCount);
            return [{ key, block:blocks.get(key), group, offered, members:memberships.get(group.Code), groupCount, elective, parts, estimates, plannedCount, learnerCount, programme, phases, subject: linked.row, department, periods, scheduled,
                eligible,
            }];
        });
    });
    return { slots, teachers, assignments, groups, learnerCounts, colours:electiveColours(data) };
}

type AllocationModel = ReturnType<typeof academicAllocationModel>;
export function availableForSlot(model:AllocationModel, slot:AllocationModel['slots'][number]) {
    const {group}=slot;
    const parallel = slot.scheduled && (slot.block?.keys ?? slot.elective?.parallel.map(code=>allocationKey(group.Code,code)));
    const occupied = parallel && new Set(parallel.filter(key=>key!==slot.key).flatMap(key =>
        (model.assignments.get(key) ?? []).map(row=>row.Teacher)));
    return occupied ? slot.eligible.filter(t=>!occupied.has(t.row.Code)) : slot.eligible;
}

export type PlanningLoad = { knownLearners?:number; learners:number; periods:[string,number][]; missing:boolean; estimated:boolean };
export function planningLoad(teacher:ReturnType<typeof academicAllocationModel>['slots'][number]['eligible'][number]):PlanningLoad {
    return {knownLearners:teacher.learners,learners:[...teacher.plannedLoads.values()].reduce((a,b)=>a+b,0),periods:[...teacher.byMode],
        missing:teacher.missingSize,estimated:teacher.unknownLearners};
}

export function allocateProgrammes(data: SetupData, model: ReturnType<typeof academicAllocationModel>, visible: ReadonlySet<string>, schoolLoads?:[string,PlanningLoad][], allowEstimates=false) {
    const programmes = new Map(teachingGroups(data).map(group => [group.Code, group.Programme]));
    const open = model.slots.filter(slot => visible.has(slot.key) && !model.assignments.has(slot.key))
        .sort((a, b) => a.eligible.length - b.eligible.length || b.periods - a.periods || a.key.localeCompare(b.key));
    const totals=new Map(schoolLoads);
    const candidates=new Set(open.flatMap(slot=>slot.eligible.map(t=>t.row.Code)));
    const baseline=new Map([...model.teachers].map(([code,t])=>[code,totals.get(code)??planningLoad(t)]));
    const assigned=new Set(data.allocations.map(row=>row.Teacher));
    const opportunity=new Map<string,number>();
    for(const s of open) for(const t of s.eligible)
        opportunity.set(t.row.Code,(opportunity.get(t.row.Code)??0)+1);

    function attempt(order:typeof open, strategy:'balance'|'fill'|'spread'|'scarce'|'pack') {
        let coveredPeriods=0, exactMatches=0;
        const participating=new Set(assigned);
        const current = new Map([...model.assignments.values()].map(([row]) =>
            [allocationKey(programmes.get(row.Class) ?? '', row.Subject), row.Teacher]));
        const workloads = new Map([...model.teachers].map(([code, teacher]) => {
            const base=baseline.get(code)!;
            const load={...base, known:base.knownLearners ?? base.learners, actual:new Map(teacher.groupLoads), groups:new Map(teacher.plannedLoads), byMode:new Map(base.periods)};
            return [code,load] as const;
        }));
        const reasons=new Map<string,string>();
        const usesMaxima=model.slots.some(s=>s.learnerCount===undefined && s.plannedCount!==undefined) ||
            [...workloads.values()].some(load=>load.estimated);
        const occupied=new Map<string,Set<string>>();
        for(const slot of model.slots) if(slot.elective && slot.scheduled) {
            const key=slot.block?.keys[0]??allocationKey(slot.group.Code,slot.elective.name);
            if(!occupied.has(key)) occupied.set(key,new Set());
            for(const a of model.assignments.get(slot.key)??[]) occupied.get(key)!.add(a.Teacher);
        }
        const additions: AcademicAllocationChange[] = [];
        const blockers: { key: string; reason: string; evidence: string[] }[] = [];
        let unlinked = 0;
        let overCapacity = 0;
        let missingCounts = 0, provisional = 0;
        for (const slot of order) {
            const { group, programme, subject, periods, scheduled } = slot;
            const busy=slot.elective && scheduled ? occupied.get(slot.block?.keys[0]??allocationKey(group.Code,slot.elective.name)) : undefined;
            const eligible=busy ? slot.eligible.filter(t=>!busy.has(t.row.Code)) : slot.eligible;
            if (!eligible.length) {
                blockers.push({ key: slot.key, reason: 'No eligible teacher', evidence: [
                    '0 eligible · Check availability, phase, department, subject and mode limits for ' + group.Mode,
                ] });
                unlinked++; continue;
            }
            const count = slot.plannedCount;
            if (count === undefined || eligible.every(teacher => workloads.get(teacher.row.Code)!.missing)) {
                blockers.push({ key: slot.key, reason: 'Missing learner counts', evidence: [
                    count === undefined ? 'Group size unknown' : eligible.length + ' eligible teachers with incomplete learner totals',
                ] });
                missingCounts++; continue;
            }
            const sizes=slot.estimates??new Map([[group.Code,count]]);
            const actual=slot.parts??new Map(slot.learnerCount===undefined?[]:[[group.Code,slot.learnerCount]]);
            const extra=(prior:Map<string,number>,counts=sizes)=>[...counts].reduce((n,[code,value])=>n+Math.max(0,value-(prior.get(code)??0)),0);
            const programmeSubject = allocationKey(programme.Code, subject.CourseCode);
            const choices = eligible.flatMap(teacher => {
                if (workloads.get(teacher.row.Code)!.missing) return [];
                const load = workloads.get(teacher.row.Code)!;
                const learners = load.learners + (extra(load.groups));
                const modePeriods = (load.byMode.get(group.Mode) ?? 0) + periods;
                const limit = teacher.limits.get(group.Mode) ?? 0;
                const known=load.known+extra(load.actual,actual);
                const exceeds=learners>teacher.maxLearners;
                if ((scheduled && modePeriods > limit) || known>teacher.maxLearners ||
                    (exceeds && (!allowEstimates || !scheduled || !teacher.maxLearners))) return [];
                const code=teacher.row.Code;
                const ratio=scheduled ? modePeriods/limit : 0;
                const balance=ratio+(teacher.maxLearners>0 ? learners/teacher.maxLearners : 0);
                const continuity=current.get(programmeSubject)===code ? 0.1 : 0;
                const score=strategy==='pack' ? -(load.byMode.get(group.Mode)??0)*10000-limit :
                    strategy==='balance' ? balance-continuity :
                    strategy==='scarce' ? (opportunity.get(code)??0)-ratio/2 :
                    (strategy==='spread' && !participating.has(code) ? -3 : 0)-ratio-continuity;
                return [{ teacher, load, known, exceeds, learners, modePeriods, score, exact:teacher.subjects.has(subject.CourseCode) }];
            }).sort((a, b) => Number(a.exceeds)-Number(b.exceeds) || (strategy==='scarce' || strategy==='pack' ? 0 : Number(b.exact)-Number(a.exact)) || a.score - b.score || a.teacher.row.Name.localeCompare(b.teacher.row.Name) ||
                a.teacher.row.Code.localeCompare(b.teacher.row.Code));
            const best = choices[0];
            if (!best) {
                blockers.push({ key: slot.key, reason: 'Capacity blocked', evidence: eligible.map(teacher => {
                    const load = workloads.get(teacher.row.Code)!;
                    if (load.missing) return teacher.row.Name + ' · unknown learner total';
                    const added = extra(load.groups);
                    const limit = teacher.limits.get(group.Mode) ?? 0;
                    const blocked=[scheduled && (load.byMode.get(group.Mode)??0)+periods>limit && group.Mode+' period limit',
                        load.learners+added>teacher.maxLearners && 'learner limit'].filter(Boolean);
                    return teacher.row.Name + ' · '+blocked.join(' + ')+' · learners ' + load.learners + ' + ' + added + ' / ' + teacher.maxLearners +
                        (scheduled ? ' · ' + group.Mode + ' periods ' + (load.byMode.get(group.Mode) ?? 0) + ' + ' + periods + ' / ' + limit : '');
                }) });
                overCapacity++; continue;
            }
            const teacher = best.teacher.row.Code;
            coveredPeriods+=periods;
            if(best.exact) exactMatches++;
            participating.add(teacher);
            additions.push({ Class: group.Code, Subject: subject.CourseCode, Teacher: teacher });
            const limit=best.teacher.limits.get(group.Mode);
            if(best.exceeds) provisional++;
            best.load.known=best.known;
            for(const [code,n] of actual) best.load.actual.set(code,Math.max(n,best.load.actual.get(code)??0));
            reasons.set(slot.key, (best.exact ? 'Subject match' : 'Department match') +
                (scheduled ? ' · '+group.Mode+' '+best.modePeriods+'/'+limit+' periods' : '') +
                ' · '+best.learners+(Number.isFinite(best.teacher.maxLearners)?'/'+best.teacher.maxLearners:'')+' learners' +
                (best.exceeds ? ' · estimated over limit · '+best.known+' known' : best.known<best.learners ? ' · based on class maximum' : ''));
            best.load.learners = best.learners;
            for(const [code,n] of sizes) best.load.groups.set(code,Math.max(n,best.load.groups.get(code)??0));
            busy?.add(teacher);
            best.load.byMode.set(group.Mode, best.modePeriods);
            current.set(programmeSubject, teacher);
        }
        const capacity=[...candidates].map(code=>{
            const teacher=model.teachers.get(code)!;
            const load=workloads.get(code)!;
            let left=0,limit=0,used=0;
            for(const [mode,max] of teacher.limits) {
                const periods=load.byMode.get(mode)??0;
                limit+=max;
                used+=periods;
                left+=Math.max(0,max-periods);
            }
            const modes=[...teacher.limits].filter(([,max])=>max>0)
                .map(([mode,max])=>mode+' '+(load.byMode.get(mode)??0)+'/'+max);
            const learners=load.missing?'Learners unknown':
                load.learners+(Number.isFinite(teacher.maxLearners)?'/'+teacher.maxLearners:'')+
                (load.known<load.learners?' estimated learners':' learners');
            return {code,name:teacher.row.Name,used,limit,left,detail:[...modes,learners].join(' · ')};
        }).filter(t=>t.limit>0);
        const full=capacity.filter(t=>!t.left && t.used===t.limit).length;
        const rank=[additions.length,coveredPeriods,-provisional,participating.size,exactMatches,full];
        return {provisional,blockers,additions,unlinked,overCapacity,missingCounts,reasons,usesMaxima,capacity,full,rank,coveredPeriods};
    }

    // Retry from the saved baseline. A blocked class can take a scarce teacher first
    // and let a flexible class move to another eligible teacher in the new preview.
    let best=attempt(open,'balance');
    function tryPlan(order:typeof open, strategy:Parameters<typeof attempt>[1]) {
        const plan=attempt(order,strategy);
        const i=plan.rank.findIndex((n,i)=>n!==best.rank[i]);
        if(i>=0 && plan.rank[i]>best.rank[i]) best=plan;
    }
    if(open.length>1) {
        tryPlan(open,'spread');
        tryPlan(open,'fill');
        if(best.blockers.length) {
            tryPlan(open,'pack');
            tryPlan(open,'scarce');
            tryPlan([...open].sort((a,b)=>b.periods-a.periods),'fill');
            tryPlan([...open].sort((a,b)=>a.periods-b.periods),'spread');
            const attempts=Math.min(10,Math.floor(50000/Math.max(1,open.reduce((n,s)=>n+s.eligible.length,0))));
            const possible=new Set(open.filter(s=>s.eligible.length).map(s=>s.key));
            const promoted=new Set<string>();
            for(let i=0;i<attempts;i++) {
                const next=best.blockers.find(b=>!promoted.has(b.key) && b.reason!=='Missing learner counts' &&
                    possible.has(b.key));
                if(!next) break;
                promoted.add(next.key);
                tryPlan([...open].sort((a,b)=>Number(promoted.has(b.key))-Number(promoted.has(a.key))),'spread');
            }
        }
    }
    return best;
}

export function applyAcademicAllocations(data: SetupData, changes: AcademicAllocationChange[]): SetupData {
    const model = academicAllocationModel(data);
    const slots = new Map(model.slots.map(slot => [slot.key, slot]));
    const changed = new Set<string>();
    for (const row of changes) {
        const key = allocationKey(row.Class, row.Subject);
        if (changed.has(key)) throw new Error('Each group subject can only be updated once per save.');
        changed.add(key);
        if (row.clear === 'all') {
            if (row.Teacher || !slots.has(key)) throw Error('Invalid allocation removal.');
            model.assignments.delete(key);
            continue;
        }
        const [, ...otherTeachers] = model.assignments.get(key) ?? [];
        if (row.Teacher && !slots.get(key)?.eligible.some(teacher => teacher.row.Code === row.Teacher)) {
            throw new Error(`The selected teacher is ineligible for ${model.groups.get(row.Class)?.Name ?? 'unknown group'} / ${row.Subject}. Check the teacher’s phase, department, subjects and mode.`);
        }
        const updated = row.Teacher ? [row, ...otherTeachers.filter(teacher => teacher.Teacher !== row.Teacher)] : otherTeachers;
        if (updated.length) model.assignments.set(key, updated);
        else model.assignments.delete(key);
    }
    const allocations = [...model.assignments.values()].flat();
    if (allocations.length > 1000) throw new Error('Keep this academic setup to 1,000 allocations or fewer.');
    const updated={...data,allocations};
    const issue=electiveIssues(updated)[0];
    if(issue) throw Error(issue);
    return updated;
}

function canLinkSubjects(data: SetupData, programme: SetupRow) {
    return programme.AcademicYear === configuredSetupYear(data) && Boolean(programme.Grade) && programmeModes(data, programme)?.length !== 0;
}

export function subjectMatchesProgramme(data: SetupData, subject: SetupRow, programme: SetupRow) {
    return splitValues(subject.Grades).includes(programme.Grade) && splitValues(subject.Curricula).includes(programme.Curriculum) &&
        canLinkSubjects(data, programme);
}

export function linkSetupRecords(name: 'programmes' | 'phases', data: SetupData, changedSubjects?: ReadonlySet<string>) {
    const yearProgrammes = data.programmes.filter(programme => canLinkSubjects(data, programme));
    const subjectNames = new Map(data.subjects.map(subject => [subject.CourseCode, subject.CourseSubjectName]));
    let linked = 0;
    let unresolved = 0;
    const rows = data[name].map(row => {
        if (name === 'programmes') {
            const existing = splitValues(row.SubjectCodes);
            const eligible = canLinkSubjects(data, row);
            const candidates = eligible && (!existing.length || changedSubjects) ? data.subjects.filter(subject =>
                (!existing.length || changedSubjects?.has(subject.CourseCode)) && !existing.includes(subject.CourseCode) &&
                subjectMatchesProgramme(data, subject, row)) : [];
            if (!candidates.length) {
                if (eligible && !existing.length) unresolved++;
                if (!existing.some(code => changedSubjects?.has(code))) return row;
                const names = existing.map(code => subjectNames.get(code) ?? code).join(';');
                if (names === row.SubjectNames) return row;
                linked++;
                return { ...row, SubjectNames: names };
            }
            linked++;
            const codes = [...existing, ...candidates.map(subject => subject.CourseCode)];
            return { ...row, SubjectCodes: codes.join(';'), SubjectNames: codes.map(code => subjectNames.get(code) ?? code).join(';') };
        }
        if (splitValues(row.Programmes).length) return row;
        const codes = yearProgrammes.filter(programme => phaseIncludesProgramme(row, programme) &&
            data.phases.filter(phase => phaseIncludesProgramme(phase, programme)).length === 1,
        ).map(programme => programme.Code);
        if (!codes.length) { unresolved++; return row; }
        linked++;
        return { ...row, Programmes: [...new Set(codes)].join(';') };
    });
    return { rows, linked, unresolved };
}

export function updateSetupLinks(data: SetupData, previous: SetupData): SetupData {
    // Curriculum removal only detaches memberships. Leave other links as saved.
    if (data.curricula.length < previous.curricula.length) return data;
    const subjectsChanged = data.subjects !== previous.subjects;
    const programmesChanged = data.programmes !== previous.programmes;
    if (subjectsChanged || programmesChanged) {
        const before = new Map(previous.subjects.map(subject => [subject.CourseCode, subject]));
        const changedSubjects = new Set(data.subjects.filter(subject => before.get(subject.CourseCode) !== subject).map(subject => subject.CourseCode));
        const programmes = linkSetupRecords('programmes', data, changedSubjects);
        if (programmes.linked) data = { ...data, programmes: programmes.rows };
    }
    if (programmesChanged || data.groups !== previous.groups) {
        const groups = linkClassGroups(data);
        if (groups !== data.groups) data = { ...data, groups };
    }
    if (programmesChanged || data.phases !== previous.phases) {
        const phases = linkSetupRecords('phases', data);
        if (phases.linked) data = { ...data, phases: phases.rows };
    }
    return data;
}
