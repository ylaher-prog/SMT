import { checkCsvHeader, csvColumns, csvInvalidValues, CsvImportError, readCsvRecord, type CsvIssue } from './csvIssues';
import type { SetupCsvSource } from './setupCsvSource';
import { normalized, programmeCandidates } from './allocation2027';
import { configuredSetupYear, splitValues, type SetupData, type SetupRow } from './academicSetup2027';

type ImportStep = 'groups' | 'teachers' | 'allocations';

const fieldKey = (label: string) => normalized(label).replace(/[^a-z0-9]/g, '');

export function importAiStudioSetup(step: ImportStep, header: string[], rows: string[][], data: SetupData, issues: CsvIssue[], track?: SetupCsvSource) {
    function matchCode(value: string, candidates: SetupRow[], keys: string[], result: string, label: string, csvRow: number, columns: number[]) {
        const query = normalized(value);
        const matches = candidates.filter(row => keys.some(key => normalized(row[key]) === query));
        if (matches.length === 1) return matches[0][result];
        issues.push(new CsvImportError(`Check ${label} “${value || '(blank)'}”. It needs one matching record in Setup.`, csvRow, columns,
            csvInvalidValues(columns, [value])));
        return '';
    }
    const columns = header.map(fieldKey);
    const required = {
        groups: ['name', 'program', 'mode', 'learnercapacity'],
        teachers: ['fullname', 'position', 'programmes'],
        allocations: ['subjectcode', 'classgroup', 'assignededucators'],
    };
    checkCsvHeader(columns, required[step], header, 'Choose the matching CSV export from AI Studio.');
    const records = rows.flatMap((values, index) => {
        const csvRow = index + 1;
        const row = readCsvRecord(values, columns, csvRow, issues);
        return row ? [{ row, csvRow }] : [];
    });
    const locations = new WeakMap<SetupRow, { csvRow: number; fields: string[] }>();
    function mergeRows(existing: SetupRow[], updates: SetupRow[], identity: (row: SetupRow) => string) {
        const merged = new Map(existing.map(row => [identity(row), row]));
        const seen = new Set<string>();
        for (const row of updates) {
            const key = identity(row);
            if (!key || seen.has(key)) {
                const location = locations.get(row);
                const fields = step === 'allocations' ? ['Class', 'Subject', 'Teacher'] : ['Code', 'Name'];
                issues.push(new CsvImportError(key ? 'This record appears more than once in the file.' : 'Enter a code or name for this record.',
                    location?.csvRow, csvColumns(location?.fields ?? [], fields)));
                continue;
            }
            seen.add(key);
            merged.set(key, { ...merged.get(key), ...row });
        }
        return [...merged.values()];
    }

    function capture(record: SetupRow, csvRow: number, aliases: Record<string, string>) {
        const fields = columns.map(field => aliases[field]);
        locations.set(record, { csvRow, fields });
        track?.(record, csvRow, fields);
        return record;
    }

    if (step === 'groups') {
        const updates = records.filter(({ row }) => !row.academicyear || [configuredSetupYear(data).match(/(?:19|20)\d{2}/)?.[0], normalized(configuredSetupYear(data))].includes(normalized(row.academicyear)))
            .map(({ row, csvRow }) => {
                const programmes = programmeCandidates(row.program, data.programmes, row.name, configuredSetupYear(data));
                if (programmes.length !== 1) issues.push(new CsvImportError(`Choose a programme code for this setup for “${row.name}”.`, csvRow, csvColumns(columns, ['program'])));
                const existing = data.groups.find(group => normalized(group.Name) === normalized(row.name));
                const code = existing?.Code ?? normalized(row.name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
                return capture({
                    Code: code, Name: row.name, Programme: programmes.length === 1 ? programmes[0].Code : '',
                    Mode: matchCode(row.mode, data.modes, ['Mode'], 'Mode', 'delivery mode', csvRow, csvColumns(columns, ['mode'])),
                    Learners: row.learnercapacity, Subjects: splitValues(row.subjects).map(subject =>
                        matchCode(subject, data.subjects, ['CourseCode', 'CourseSubjectName'], 'CourseCode', 'subject', csvRow, csvColumns(columns, ['subjects']))).filter(Boolean).join(';'),
                }, csvRow, { name: 'Name', program: 'Programme', mode: 'Mode', learnercapacity: 'Learners', subjects: 'Subjects' });
            });
        return { count: updates.length, skipped: records.length - updates.length, data: { ...data, groups: mergeRows(data.groups, updates, row => row.Code) } };
    }
    if (step === 'teachers') {
        const updates = records.map(({ row, csvRow }) => {
            const existing = data.teachers.find(teacher => normalized(teacher.Name) === normalized(row.fullname));
            const teachingSubjects = row.teachingsubjectsoptional ?? row.teachingsubjects;
            const phaseCodes = row.phasecode ?? row.phases;
            const departmentCodes = row.subjectdepartments ?? row.departments;
            return capture({
                Code: row.employeecode || existing?.Code || normalized(row.fullname).replace(/[^a-z0-9]+/g, '-'),
                Name: row.fullname,
                Email: row.emailaddress ?? row.email ?? existing?.Email ?? '',
                Gender: row.gender ?? existing?.Gender ?? '',
                DateOfBirth: row.dateofbirth ?? row.dob ?? existing?.DateOfBirth ?? '',
                Position: matchCode(row.position, data.positions, ['Name', 'Code'], 'Code', 'position', csvRow, csvColumns(columns, ['position'])),
                Programmes: splitValues(row.programmes).map(programme =>
                    matchCode(programme, data.programmes, ['Code', 'ProgramName', 'SourceCode'], 'Code', 'programme', csvRow, csvColumns(columns, ['programmes']))).filter(Boolean).join(';'),
                TeachingSubjects: teachingSubjects === undefined ? existing?.TeachingSubjects ?? '' : splitValues(teachingSubjects).map(subject =>
                    matchCode(subject, data.subjects, ['CourseCode', 'CourseSubjectName'], 'CourseCode', 'subject', csvRow, csvColumns(columns, ['teachingsubjects', 'teachingsubjectsoptional']))).filter(Boolean).join(';'),
                Departments: departmentCodes === undefined ? existing?.Departments ?? '' : splitValues(departmentCodes).map(department =>
                    matchCode(department, data.departments, ['Code', 'Name'], 'Code', 'subject department', csvRow, csvColumns(columns, ['subjectdepartments', 'departments']))).filter(Boolean).join(';'),
                LeadSubjects: row.leadsubjects === undefined ? existing?.LeadSubjects ?? '' : splitValues(row.leadsubjects).map(subject =>
                    matchCode(subject, data.subjects, ['CourseCode', 'CourseSubjectName'], 'CourseCode', 'subject', csvRow, csvColumns(columns, ['leadsubjects']))).filter(Boolean).join(';'),
                PreferredGrades: row.preferredgrades ?? '', MaxLearners: row.maxnumberoflearners ?? row.maxlearners ?? row.learnercapacity ?? existing?.MaxLearners ?? '',
                MaxPeriods: row.maxperiodsbymode ?? '', Status: row.employmentstatus ?? '', JoinDate: row.joineddate ?? row.joindate ?? existing?.JoinDate ?? '',
                Phases: phaseCodes === undefined ? existing?.Phases ?? '' : splitValues(phaseCodes).map(phase =>
                    matchCode(phase, data.phases, ['Code', 'Name'], 'Code', 'phase', csvRow, csvColumns(columns, ['phasecode', 'phases']))).filter(Boolean).join(';'),
            }, csvRow, {
                employeecode: 'Code', fullname: 'Name', emailaddress: 'Email', email: 'Email', gender: 'Gender',
                dateofbirth: 'DateOfBirth', dob: 'DateOfBirth', position: 'Position', programmes: 'Programmes',
                teachingsubjects: 'TeachingSubjects', teachingsubjectsoptional: 'TeachingSubjects', leadsubjects: 'LeadSubjects',
                maxnumberoflearners: 'MaxLearners', maxlearners: 'MaxLearners', learnercapacity: 'MaxLearners',
                maxperiodsbymode: 'MaxPeriods', employmentstatus: 'Status', joineddate: 'JoinDate', joindate: 'JoinDate',
                phasecode: 'Phases', phases: 'Phases', subjectdepartments: 'Departments', departments: 'Departments',
            });
        });
        return { count: updates.length, skipped: 0, data: { ...data, teachers: mergeRows(data.teachers, updates, row => row.Code) } };
    }

    const groups = new Set(data.groups.map(group => normalized(group.Name)));
    const selected = records.filter(({ row }) => groups.has(normalized(row.classgroup)) && row.assignededucators &&
        normalized(row.assignededucators) !== 'unassigned');
    const updates = selected.flatMap(({ row, csvRow }) => {
        const group = matchCode(row.classgroup, data.groups, ['Name'], 'Code', 'class group', csvRow, csvColumns(columns, ['classgroup']));
        const subject = matchCode(row.subjectcode, data.subjects, ['CourseCode'], 'CourseCode', 'subject', csvRow, csvColumns(columns, ['subjectcode']));
        return splitValues(row.assignededucators).flatMap(teacher => {
            const code = matchCode(teacher, data.teachers, ['Name', 'Code'], 'Code', 'teacher', csvRow, csvColumns(columns, ['assignededucators']));
            if (!group || !subject || !code) return [];
            return [capture({ Class: group, Subject: subject, Teacher: code }, csvRow,
                { classgroup: 'Class', subjectcode: 'Subject', assignededucators: 'Teacher' })];
        });
    });
    return { count: updates.length, skipped: records.length - selected.length, data: {
        ...data, allocations: mergeRows(data.allocations, updates, row => JSON.stringify([row.Class, row.Subject, row.Teacher])),
    } };
}
