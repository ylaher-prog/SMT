import {teacherGroup,teacherSubject} from '../utils/phaseTimetable';
import type { DurableObjectStorage } from '@cloudflare/workers-types';
import type { SetupData } from '../utils/academicSetup2027';
import type { StaffAccess } from '../utils/sandboxAccess';
import { order, slotLabel } from '../utils/phaseRules';
import { changeKey, effective, today, type Entry, type Snapshot } from './phaseChanges';

type Release = Snapshot & {
    identities?: [string, string][];
    groups?: [string, string][];
    subjects?: [string, string][];
};

// Match both identifiers at publication and now. A recycled staff code must
// never transfer a previous employee's timetable to another account.
export async function publishedWeek(storage: Pick<DurableObjectStorage, 'get'>, data: SetupData,
    staff: StaffAccess, email: string, day = today()) {
    const lessons: {time:number; group:string; subject:string; phase:string}[] = [];
    for (const phase of data.phases) {
        const changes = changeKey(staff.setupId, phase.Code);
        const entry = effective(await storage.get<Entry[]>(changes) ?? [], day);
        const key = entry ? changes + ':' + entry.id : 'phase-review:' + JSON.stringify([staff.setupId, phase.Code]) + ':final';
        const plan = await storage.get<Release>(key);
        if (!plan?.identities?.some(([code, address]) => code === staff.code && address === email)) continue;
        const groups = new Map(plan.groups);
        const subjects = new Map(plan.subjects);
        plan.lessons.forEach((lesson, index) => {
            const time = plan.times[index];
            if (!lesson.teachers.includes(staff.code) || !Number.isInteger(time) || time < 0) return;
            lessons.push({ time, phase: phase.Name, group: groups.get(teacherGroup(lesson,staff.code)) || teacherGroup(lesson,staff.code),
                subject: subjects.get(teacherSubject(lesson,staff.code)) || teacherSubject(lesson,staff.code) });
        });
    }
    return lessons.sort((a,b) => order(a.time,b.time)).map(({time, ...lesson}) => ({...lesson, slot:slotLabel(time)}));
}
