import { classSubjects, isTeacherAvailable, periodLimits, programmeAllowsMode, programmeModes, setupYear, splitValues, type SetupData, type SetupRow } from './academicSetup2027';

export const normalized = (text = '') => text.trim().toLowerCase();

export function programmeCandidates(input: string, programmes: SetupRow[], className = '') {
    const query = normalized(input);
    const yearProgrammes = programmes.filter(row => row.AcademicYear === setupYear);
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

export function linkClassGroups(data: SetupData, keepClassSubjects = false) {
    let linked = 0;
    let unresolved = 0;
    const groups = data.groups.map(group => {
        const candidates = programmeCandidates(group.Programme, data.programmes, group.Name);
        if (candidates.length !== 1 || !programmeAllowsMode(data, candidates[0], group.Mode)) {
            unresolved++;
            return group;
        }
        const programme = candidates[0];
        const currentSubjects = group.Subjects ?? '';
        const subjects = !keepClassSubjects && currentSubjects
            ? [...new Set([...classSubjects(group), ...classSubjects(undefined, programme)])].join(';') : currentSubjects;
        if (programme.Code === group.Programme && subjects === currentSubjects) return group;
        linked++;
        return { ...group, Programme: programme.Code, Subjects: subjects };
    });
    return { groups, linked, unresolved };
}

export function allocateProgrammes(data: SetupData, programmeCode = '') {
    const programmes = new Map(data.programmes.map(row => [row.Code, row]));
    const groups = new Map(data.groups.map(row => [row.Code, row]));
    const subjects = new Map(data.subjects.map(row => [row.CourseCode, periodLimits(row.Periods)]));
    const staff = new Map(data.teachers.filter(isTeacherAvailable)
        .map(row => [row.Code, {
            row, programmes: new Set(splitValues(row.Programmes)), phases: new Set(splitValues(row.Phases)),
            grades: new Set(splitValues(row.PreferredGrades)), limits: periodLimits(row.MaxPeriods),
            loadByMode: new Map<string, number>(), classes: new Set<string>(), learners: 0, periods: 0, missingPeriods: false,
        }]));
    const periodsFor = (subject: string, mode: string) => subjects.get(subject)?.get(mode);
    const slotKey = (group: string, subject: string) => JSON.stringify([group, subject]);
    const occupied = new Set<string>();

    function reserve(assignment: SetupRow) {
        occupied.add(slotKey(assignment.Class, assignment.Subject));
        const group = groups.get(assignment.Class);
        const teacher = staff.get(assignment.Teacher);
        if (!group || !teacher) return;
        const periods = periodsFor(assignment.Subject, group.Mode);
        if (periods === undefined) teacher.missingPeriods = true;
        else {
            teacher.periods += periods;
            teacher.loadByMode.set(group.Mode, (teacher.loadByMode.get(group.Mode) ?? 0) + periods);
        }
        if (!teacher.classes.has(group.Code)) teacher.learners += Number(group.Learners);
        teacher.classes.add(group.Code);
    }

    data.allocations.forEach(reserve);
    const open = data.groups.flatMap(group => {
        const programme = programmes.get(group.Programme);
        if (!programme || programme.AcademicYear !== setupYear || !programmeAllowsMode(data, programme, group.Mode) || (programmeCode && programme.Code !== programmeCode)) return [];
        const phases = data.phases.filter(phase => {
            const linked = splitValues(phase.Programmes);
            return linked.length ? linked.includes(programme.Code) : splitValues(phase.Grades).includes(programme.Grade);
        }).map(phase => phase.Code);
        return classSubjects(group, programme)
            .filter(subject => subjects.has(subject) && !occupied.has(slotKey(group.Code, subject)))
            .map(subject => ({ group, programme, phases, subject, periods: periodsFor(subject, group.Mode) }));
    }).sort((a, b) => (b.periods ?? 0) - (a.periods ?? 0));

    const additions: SetupRow[] = [];
    let unlinked = 0;
    let overCapacity = 0;
    let missingPeriods = 0;
    const preferredTeacher = new Map(data.allocations.flatMap(assignment => {
        const group = groups.get(assignment.Class);
        return group ? [[slotKey(group.Programme, assignment.Subject), assignment.Teacher] as const] : [];
    }));
    for (const { group, programme, phases, subject, periods } of open) {
        const pool = [...staff.values()].filter(teacher => teacher.programmes.has(programme.Code));
        if (!pool.length) { unlinked++; continue; }
        if (!periods || pool.every(teacher => teacher.missingPeriods)) { missingPeriods++; continue; }
        const programmeSubject = slotKey(programme.Code, subject);
        const choices = pool.filter(teacher => !teacher.missingPeriods).flatMap(teacher => {
            const nextLearners = teacher.learners + (teacher.classes.has(group.Code) ? 0 : Number(group.Learners));
            const maxLearners = teacher.row.MaxLearners ? Number(teacher.row.MaxLearners) : 250;
            const totalLimit = [...teacher.limits.values()].reduce((total, limit) => total + limit, 0);
            const maxPeriods = teacher.limits.size ? totalLimit : 24;
            const modeLimit = teacher.limits.get(group.Mode);
            if (nextLearners > maxLearners || teacher.periods + periods > maxPeriods ||
                (teacher.limits.size > 0 && modeLimit === undefined) ||
                (modeLimit !== undefined && (teacher.loadByMode.get(group.Mode) ?? 0) + periods > modeLimit)) return [];
            const score = (teacher.periods + periods) / Math.max(1, maxPeriods) * 100
                - (teacher.grades.has(programme.Grade) ? 200 : 0)
                - (phases.some(code => teacher.phases.has(code)) ? 100 : 0)
                - (preferredTeacher.get(programmeSubject) === teacher.row.Code ? 20 : 0);
            return [{ teacher: teacher.row.Code, score }];
        }).sort((a, b) => a.score - b.score || a.teacher.localeCompare(b.teacher));
        if (!choices.length) { overCapacity++; continue; }
        const assignment = { Class: group.Code, Subject: subject, Teacher: choices[0].teacher };
        additions.push(assignment);
        reserve(assignment);
        preferredTeacher.set(programmeSubject, assignment.Teacher);
    }

    return { additions, unlinked, overCapacity, missingPeriods };
}

function canLinkSubjects(data: SetupData, programme: SetupRow) {
    return programme.AcademicYear === setupYear && Boolean(programme.Grade) && programmeModes(data, programme)?.length !== 0;
}

export function subjectMatchesProgramme(data: SetupData, subject: SetupRow, programme: SetupRow) {
    return splitValues(subject.Grades).includes(programme.Grade) && splitValues(subject.Curricula).includes(programme.Curriculum) &&
        canLinkSubjects(data, programme);
}

export function linkSetupRecords(name: 'programmes' | 'phases' | 'teachers', data: SetupData, changedSubjects?: ReadonlySet<string>) {
    const yearProgrammes = data.programmes.filter(programme => canLinkSubjects(data, programme));
    const phases = new Map(data.phases.map(phase => [phase.Code, phase]));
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
        const codes = name === 'phases' ? yearProgrammes.filter(programme =>
            splitValues(row.Grades).includes(programme.Grade) &&
            data.phases.filter(phase => splitValues(phase.Grades).includes(programme.Grade)).length === 1,
        ).map(programme => programme.Code) : splitValues(row.Phases).flatMap(code => {
            const phase = phases.get(code);
            return splitValues(phase?.Programmes);
        });
        if (name === 'teachers' && !codes.length) {
            const teaching = new Set(splitValues(row.TeachingSubjects));
            const preferred = splitValues(row.PreferredGrades);
            codes.push(...yearProgrammes.filter(programme => (!preferred.length || preferred.includes(programme.Grade)) &&
                classSubjects(undefined, programme).some(code => teaching.has(code))).map(programme => programme.Code));
        }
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
        const result = linkClassGroups(data, true);
        if (result.linked) data = { ...data, groups: result.groups };
    }
    if (programmesChanged || data.phases !== previous.phases) {
        const phases = linkSetupRecords('phases', data);
        if (phases.linked) data = { ...data, phases: phases.rows };
    }
    if (programmesChanged || subjectsChanged || data.phases !== previous.phases || data.teachers !== previous.teachers) {
        const teachers = linkSetupRecords('teachers', data);
        if (teachers.linked) data = { ...data, teachers: teachers.rows };
    }
    return data;
}
