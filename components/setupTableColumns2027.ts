import { canHeadPhase, classSubjects, phaseCurricula, programmeModes, programmeRuleStatus, setupCollections, splitValues, teacherAge, type CollectionName, type SetupData, type SetupRow } from '../utils/academicSetup2027';
import { hierarchyRoot, reportingPositionLabels } from '../utils/hierarchy2027';

interface ViewColumn {
    key: string;
    label: string;
    filter?: boolean;
    list?: boolean;
    numeric?: boolean;
    value: (row: SetupRow) => string;
}

export function setupViewColumns(name: CollectionName, data: SetupData): ViewColumn[] {
    const programmes = new Map(data.programmes.map(row => [row.Code, row]));
    const groups = new Map(data.groups.map(row => [row.Code, row]));
    const teachers = new Map(data.teachers.map(row => [row.Code, row]));
    const subjects = new Map(data.subjects.map(row => [row.CourseCode, row]));
    const subjectProgrammes = new Map<string, string[]>();
    for (const programme of data.programmes) {
        for (const subject of splitValues(programme.SubjectCodes)) {
            const codes = subjectProgrammes.get(subject) ?? [];
            codes.push(programme.Code);
            subjectProgrammes.set(subject, codes);
        }
    }
    const field = (key: string, filter = false, list = false, numeric = false): ViewColumn => ({
        key, label: setupCollections[name].fields[key], filter, list, numeric, value: row => row[key] ?? '',
    });
    const derived = (
        key: string, label: string, value: ViewColumn['value'],
        options: Pick<ViewColumn, 'filter' | 'list' | 'numeric'> = {},
    ): ViewColumn => ({ key, label, value, ...options });
    const count = (key: string, label: string) => derived(key, label, row => String(splitValues(row[key]).length), { numeric: true });

    switch (name) {
        case 'programmes':
            return [field('ProgramName'), field('Grade', true), derived('AllowedModes', 'Delivery modes',
                    row => programmeModes(data, row)?.join(';') || '', { filter: true, list: true }),
                field('Curriculum', true), field('Code'), field('AcademicYear', true),
                derived('RuleStatus', 'Programme rules', row => programmeRuleStatus(data, row), { filter: true }), count('SubjectCodes', 'Subjects')];
        case 'subjects':
            return [field('CourseCode'), field('CourseSubjectName'), field('Type', true), field('Curricula', true, true),
                field('Grades', true, true), derived('ProgrammeLinks', 'Programmes', row => (subjectProgrammes.get(row.CourseCode) ?? []).join(';'), { filter: true, list: true }),
                derived('Periods', 'Weekly periods', row => row.Periods ?? '')];
        case 'departments': {
            const headsByDepartment = new Map<string, string>();
            for (const teacher of data.teachers) {
                for (const code of splitValues(teacher.HeadDepartments)) {
                    if (!headsByDepartment.has(code)) headsByDepartment.set(code, teacher.Name);
                }
            }
            return [field('Code'), field('Name'), derived('Subjects', 'Subjects', row => splitValues(row.Subjects)
                .map(code => subjects.get(code)?.CourseSubjectName ?? code).join(';'), { list: true, filter: true }),
                derived('Head', 'Department head', row => headsByDepartment.get(row.Code) || 'Unassigned', { filter: true })];
        }
        case 'groups':
            return [derived('Name', 'Group name', row => row.Name),
                derived('Programme', 'Programme', row => programmes.get(row.Programme)?.ProgramName ?? row.Programme ?? '', { filter: true }),
                field('Mode', true), derived('Subjects', 'Subjects', row => classSubjects(row, programmes.get(row.Programme))
                    .map(code => subjects.get(code)?.CourseSubjectName ?? code).join(';'), { list: true }),
                field('Learners', false, false, true)];
        case 'positions': {
            const labels = reportingPositionLabels(data.positions);
            return [field('Code'), field('Name'), derived('Manager', 'Reports to', row => row.Manager ? labels.get(row.Manager) ?? row.Manager : hierarchyRoot, { filter: true }), field('CanHeadDepartment', true),
                derived('CanHeadPhase', setupCollections.positions.fields.CanHeadPhase, row => canHeadPhase(row) ? 'Yes' : '', { filter: true })];
        }
        case 'teachers': {
            const departmentNames = new Map(data.departments.map(row => [row.Code, row.Name]));
            const phasesByHead = new Map<string, string[]>();
            for (const phase of data.phases) {
                if (!phase.Lead) continue;
                const phases = phasesByHead.get(phase.Lead) ?? [];
                phases.push(phase.Name || phase.Code);
                phasesByHead.set(phase.Lead, phases);
            }
            return [field('Name'), field('Position', true), field('Phases', true, true),
                derived('Departments', setupCollections.teachers.fields.Departments, row => splitValues(row.Departments)
                    .map(code => departmentNames.get(code) || code).join(';'), { list: true, filter: true }),
                field('Code'), field('Email'), field('Gender', true), field('DateOfBirth'),
                derived('Age', 'Age', row => String(teacherAge(row.DateOfBirth) ?? ''), { numeric: true }), field('TeachingSubjects', true, true),
                field('MaxLearners'), derived('HeadPhases', 'Phase head for', row => phasesByHead.get(row.Code)?.join(', ') ?? ''),
                field('HeadDepartments', true, true), field('Status', true), field('JoinDate'),
                derived('MaxPeriods', 'Weekly period limits', row => row.MaxPeriods ?? '')];
        }
        case 'phases':
            return [field('Code'), field('Name'), derived('Curricula', 'Curricula', row => phaseCurricula(row, data.programmes).join(';'), { filter: true, list: true }),
                field('Programmes', true, true), field('Grades', false, true),
                derived('Lead', 'Phase Head', row => teachers.get(row.Lead)?.Name ?? row.Lead ?? '', { filter: true })];
        case 'allocations':
            return [derived('Class', 'Class group', row => groups.get(row.Class)?.Name ?? row.Class, { filter: true }),
                derived('Subject', 'Subject', row => subjects.get(row.Subject)?.CourseSubjectName ?? row.Subject, { filter: true }),
                derived('Teacher', 'Teacher', row => teachers.get(row.Teacher)?.Name ?? row.Teacher, { filter: true }),
                derived('Programme', 'Programme', row => groups.get(row.Class)?.Programme ?? '', { filter: true }),
                derived('Curriculum', 'Curriculum', row => programmes.get(groups.get(row.Class)?.Programme ?? '')?.Curriculum ?? '', { filter: true }),
                derived('Mode', 'Mode', row => groups.get(row.Class)?.Mode ?? '', { filter: true })];
        default:
            return Object.keys(setupCollections[name].fields).map(key => field(key));
    }
}
