import { normalized, programmeCandidates } from './allocation2027';
import { setupYear, splitValues, type SetupData, type SetupRow } from './academicSetup2027';
import { readCsv } from './readCsv';

type ImportStep = 'groups' | 'teachers' | 'allocations';

const fieldKey = (label: string) => normalized(label).replace(/[^a-z0-9]/g, '');

function matchCode(value: string, rows: SetupRow[], keys: string[], result: string, label: string) {
    const query = normalized(value);
    const matches = rows.filter(row => keys.some(key => normalized(row[key]) === query));
    if (matches.length !== 1) throw new Error(`Check ${label} “${value || '(blank)'}”. It needs one matching record in Setup.`);
    return matches[0][result];
}

function mergeRows(existing: SetupRow[], updates: SetupRow[], identity: (row: SetupRow) => string) {
    const merged = new Map(existing.map(row => [identity(row), row]));
    const seen = new Set<string>();
    for (const row of updates) {
        const key = identity(row);
        if (!key || seen.has(key)) throw new Error(`Duplicate or missing code in the CSV: ${key || '(blank)'}.`);
        seen.add(key);
        merged.set(key, { ...merged.get(key), ...row });
    }
    return [...merged.values()];
}

export function importAiStudioSetup(step: ImportStep, csv: string, data: SetupData) {
    const [header, ...rows] = readCsv(csv);
    if (!header) throw new Error('The CSV has no headers.');
    const columns = header.map(fieldKey);
    const required = {
        groups: ['name', 'program', 'mode', 'learnercapacity'],
        teachers: ['fullname', 'position', 'programmes'],
        allocations: ['subjectcode', 'classgroup', 'assignededucators'],
    };
    if (!required[step].every(key => columns.includes(key))) throw new Error('Choose the matching CSV export from AI Studio.');
    const records = rows.map((values, index) => {
        if (values.length !== columns.length) throw new Error(`Check the CSV columns on row ${index + 2}.`);
        return Object.fromEntries(columns.map((key, i) => [key, values[i]]));
    });

    if (step === 'groups') {
        const updates = records.filter(row => !row.academicyear || ['2027', normalized(setupYear)].includes(normalized(row.academicyear)))
            .map(row => {
                const programmes = programmeCandidates(row.program, data.programmes, row.name);
                if (programmes.length !== 1) throw new Error(`Choose a 2027 programme code for “${row.name}” in the class groups CSV.`);
                const existing = data.groups.find(group => normalized(group.Name) === normalized(row.name));
                const code = existing?.Code ?? normalized(row.name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
                return {
                    Code: code, Name: row.name, Programme: programmes[0].Code,
                    Mode: matchCode(row.mode, data.modes, ['Mode'], 'Mode', 'delivery mode'),
                    Learners: row.learnercapacity, Subjects: splitValues(row.subjects).map(subject =>
                        matchCode(subject, data.subjects, ['CourseCode', 'CourseSubjectName'], 'CourseCode', 'subject')).join(';'),
                };
            });
        return { count: updates.length, skipped: records.length - updates.length, data: { ...data, groups: mergeRows(data.groups, updates, row => row.Code) } };
    }
    if (step === 'teachers') {
        const updates = records.map(row => {
            const existing = data.teachers.find(teacher => normalized(teacher.Name) === normalized(row.fullname));
            const teachingSubjects = row.teachingsubjectsoptional ?? row.teachingsubjects;
            const phaseCodes = row.phasecode ?? row.phases;
            return {
                Code: row.employeecode || existing?.Code || normalized(row.fullname).replace(/[^a-z0-9]+/g, '-'),
                Name: row.fullname,
                Email: row.emailaddress ?? row.email ?? existing?.Email ?? '',
                Gender: row.gender ?? existing?.Gender ?? '',
                DateOfBirth: row.dateofbirth ?? row.dob ?? existing?.DateOfBirth ?? '',
                Position: matchCode(row.position, data.positions, ['Name', 'Code'], 'Code', 'position'),
                Programmes: splitValues(row.programmes).map(programme =>
                    matchCode(programme, data.programmes, ['Code', 'ProgramName', 'SourceCode'], 'Code', 'programme')).join(';'),
                TeachingSubjects: teachingSubjects === undefined ? existing?.TeachingSubjects ?? '' : splitValues(teachingSubjects).map(subject =>
                    matchCode(subject, data.subjects, ['CourseCode', 'CourseSubjectName'], 'CourseCode', 'subject')).join(';'),
                LeadSubjects: row.leadsubjects === undefined ? existing?.LeadSubjects ?? '' : splitValues(row.leadsubjects).map(subject =>
                    matchCode(subject, data.subjects, ['CourseCode', 'CourseSubjectName'], 'CourseCode', 'subject')).join(';'),
                PreferredGrades: row.preferredgrades ?? '', MaxLearners: row.maxnumberoflearners ?? row.maxlearners ?? row.learnercapacity ?? existing?.MaxLearners ?? '',
                MaxPeriods: row.maxperiodsbymode ?? '', Status: row.employmentstatus ?? '', JoinDate: row.joineddate ?? row.joindate ?? existing?.JoinDate ?? '',
                Phases: phaseCodes === undefined ? existing?.Phases ?? '' : splitValues(phaseCodes).map(phase =>
                    matchCode(phase, data.phases, ['Code', 'Name'], 'Code', 'phase')).join(';'),
            };
        });
        return { count: updates.length, skipped: 0, data: { ...data, teachers: mergeRows(data.teachers, updates, row => row.Code) } };
    }

    const groups = new Set(data.groups.map(group => normalized(group.Name)));
    const selected = records.filter(row => groups.has(normalized(row.classgroup)) && row.assignededucators &&
        normalized(row.assignededucators) !== 'unassigned');
    const updates = selected.flatMap(row => splitValues(row.assignededucators).map(teacher => ({
        Class: matchCode(row.classgroup, data.groups, ['Name'], 'Code', 'class group'),
        Subject: matchCode(row.subjectcode, data.subjects, ['CourseCode'], 'CourseCode', 'subject'),
        Teacher: matchCode(teacher, data.teachers, ['Name', 'Code'], 'Code', 'teacher'),
    })));
    return { count: updates.length, skipped: records.length - selected.length, data: {
        ...data, allocations: mergeRows(data.allocations, updates, row => JSON.stringify([row.Class, row.Subject, row.Teacher])),
    } };
}
