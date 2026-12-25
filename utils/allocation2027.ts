import { isTeacherAvailable, periodLimits, phaseIncludesProgramme, programmeAllowsMode, programmeModes, scheduledGroupSubjects, configuredSetupYear, splitValues, teacherLearnerLimit, teacherProgrammeCodes, usesScheduledPeriods, type SetupData, type SetupRow } from './academicSetup2027';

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

export function allocateProgrammes(data: SetupData, programmeCode = '') {
    const programmes = new Map(data.programmes.map(row => [row.Code, row]));
    const groups = new Map(data.groups.map(row => [row.Code, row]));
    const subjects = new Map(data.subjects.map(row => [row.CourseCode, periodLimits(row.Periods)]));
    const staff = new Map(data.teachers.filter(isTeacherAvailable)
        .map(row => [row.Code, {
            row, programmes: new Set(teacherProgrammeCodes(row, data)), phases: new Set(splitValues(row.Phases)),
            limits: periodLimits(row.MaxPeriods), maxLearners: teacherLearnerLimit(row.MaxLearners) ?? 0,
            loadByMode: new Map<string, number>(), classes: new Set<string>(), learners: 0, periods: 0,
        }]));
    const slotKey = (group: string, subject: string) => JSON.stringify([group, subject]);
    const occupied = new Set<string>();

    function reserve(assignment: SetupRow) {
        occupied.add(slotKey(assignment.Class, assignment.Subject));
        const group = groups.get(assignment.Class);
        const teacher = staff.get(assignment.Teacher);
        if (!group || !teacher) return;
        if (usesScheduledPeriods(group.Mode)) {
            const periods = subjects.get(assignment.Subject)?.get(group.Mode) ?? 0;
            if (periods <= 0) return;
            teacher.periods += periods;
            teacher.loadByMode.set(group.Mode, (teacher.loadByMode.get(group.Mode) ?? 0) + periods);
        }
        if (!teacher.classes.has(group.Code)) teacher.learners += Number(group.Learners);
        teacher.classes.add(group.Code);
    }

    data.allocations.forEach(reserve);
    const open = data.groups.flatMap(group => {
        const programme = programmes.get(group.Programme);
        if (!programme || programme.AcademicYear !== configuredSetupYear(data) || !programmeAllowsMode(data, programme, group.Mode) || (programmeCode && programme.Code !== programmeCode)) return [];
        const phases = data.phases.filter(phase => phaseIncludesProgramme(phase, programme)).map(phase => phase.Code);
        return scheduledGroupSubjects(group, programme, subjects)
            .filter(({ code }) => subjects.has(code) && !occupied.has(slotKey(group.Code, code)))
            .map(({ code, periods }) => ({ group, programme, phases, subject: code, periods }));
    }).sort((a, b) => b.periods - a.periods);

    const additions: SetupRow[] = [];
    let unlinked = 0;
    let overCapacity = 0;
    const preferredTeacher = new Map(data.allocations.flatMap(assignment => {
        const group = groups.get(assignment.Class);
        return group ? [[slotKey(group.Programme, assignment.Subject), assignment.Teacher] as const] : [];
    }));
    for (const { group, programme, phases, subject, periods } of open) {
        const pool = [...staff.values()].filter(teacher => teacher.programmes.has(programme.Code));
        if (!pool.length) { unlinked++; continue; }
        const programmeSubject = slotKey(programme.Code, subject);
        const choices = pool.flatMap(teacher => {
            const nextLearners = teacher.learners + (teacher.classes.has(group.Code) ? 0 : Number(group.Learners));
            const modeLoad = (teacher.loadByMode.get(group.Mode) ?? 0) + periods;
            const modeLimit = teacher.limits.get(group.Mode) ?? 0;
            if (nextLearners > teacher.maxLearners || modeLoad > modeLimit) return [];
            const totalLimit = [...teacher.limits.values()].reduce((total, limit) => total + limit, 0);
            const score = (teacher.periods + periods) / totalLimit * 100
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

    return { additions, unlinked, overCapacity };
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
