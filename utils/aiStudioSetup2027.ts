import { normalized, programmeCandidates } from './allocation2027';
import { setupYear, splitValues, type SetupData, type SetupRow } from './academicSetup2027';
import { readCsv } from './masterData2027';

type ImportStep = 'groups' | 'positions' | 'teachers' | 'allocations';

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
        positions: ['id', 'positionname', 'reportsto'],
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
    if (step === 'positions') {
        const positions = records.map(row => ({ Code: row.id, Name: row.positionname }));
        const available = mergeRows(data.positions, positions, row => row.Code);
        const updates = records.map((row, index) => ({
            ...positions[index],
            Manager: row.reportsto && normalized(row.reportsto) !== 'none'
                ? matchCode(row.reportsto, available, ['Code', 'Name'], 'Code', 'reporting position') : '',
        }));
        return { count: updates.length, skipped: 0, data: { ...data, positions: mergeRows(data.positions, updates, row => row.Code) } };
    }
    if (step === 'teachers') {
        const updates = records.map(row => {
            const existing = data.teachers.find(teacher => normalized(teacher.Name) === normalized(row.fullname));
            return {
                Code: row.employeecode || existing?.Code || normalized(row.fullname).replace(/[^a-z0-9]+/g, '-'),
                Name: row.fullname,
                Position: matchCode(row.position, data.positions, ['Name', 'Code'], 'Code', 'position'),
                Programmes: splitValues(row.programmes).map(programme =>
                    matchCode(programme, data.programmes, ['Code', 'ProgramName', 'SourceCode'], 'Code', 'programme')).join(';'),
                TeachingSubjects: row.teachingsubjects === undefined ? existing?.TeachingSubjects ?? '' : splitValues(row.teachingsubjects).map(subject =>
                    matchCode(subject, data.subjects, ['CourseCode', 'CourseSubjectName'], 'CourseCode', 'subject')).join(';'),
                LeadSubjects: row.leadsubjects === undefined ? existing?.LeadSubjects ?? '' : splitValues(row.leadsubjects).map(subject =>
                    matchCode(subject, data.subjects, ['CourseCode', 'CourseSubjectName'], 'CourseCode', 'subject')).join(';'),
                PreferredGrades: row.preferredgrades ?? '', MaxLearners: row.maxlearners ?? '',
                MaxPeriods: row.maxperiodsbymode ?? '', Status: row.employmentstatus ?? '',
                // A roster can be imported before the phase list. Only copy phase links already present.
                Phases: splitValues(row.phases).flatMap(name => {
                    const matches = data.phases.filter(phase => [phase.Code, phase.Name].some(value => normalized(value) === normalized(name)));
                    return matches.length === 1 ? [matches[0].Code] : [];
                }).join(';') || existing?.Phases || '',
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
