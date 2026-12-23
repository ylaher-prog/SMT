import { classSubjects, programmeModes, programmeNeedsModeReview, setupCollections, splitValues, subjectTeams, type CollectionName, type SetupData, type SetupRow } from '../utils/academicSetup2027';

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
    const positions = new Map(data.positions.map(row => [row.Code, row]));
    const teachers = new Map(data.teachers.map(row => [row.Code, row]));
    const subjects = new Map(data.subjects.map(row => [row.CourseCode, row]));
    const teams = name === 'subjects' ? subjectTeams(data) : undefined;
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
                derived('RuleStatus', 'Programme rules', row => {
                    if (programmeNeedsModeReview(data, row)) return 'Needs mode review';
                    const allowed = programmeModes(data, row);
                    return allowed ? allowed.length ? 'Configured' : 'Outside rules' : 'No rules set';
                }, { filter: true }), count('SubjectCodes', 'Subjects')];
        case 'subjects':
            return [field('CourseCode'), field('CourseSubjectName'), field('Type', true), field('Curricula', true, true),
                field('Grades', true, true), derived('ProgrammeLinks', 'Programmes', row => (subjectProgrammes.get(row.CourseCode) ?? []).join(';'), { filter: true, list: true }),
                derived('TeamName', 'Team', row => data.teachers.length ? teams?.get(row.CourseCode)?.members.join(';') ?? '' : row.TeamName ?? '', { filter: true, list: true }),
                derived('TeamLeader', 'Team leader', row => data.teachers.length ? teams?.get(row.CourseCode)?.leads.join(';') ?? '' : row.TeamLeader ?? '', { filter: true, list: true }),
                field('Periods')];
        case 'groups':
            return [field('Code'), field('Name'), field('Programme', true),
                derived('Curriculum', 'Curriculum', row => programmes.get(row.Programme)?.Curriculum ?? '', { filter: true }),
                derived('Grade', 'Grade', row => programmes.get(row.Programme)?.Grade ?? '', { filter: true }),
                field('Mode', true), field('Learners', false, false, true),
                derived('SubjectCount', 'Subjects', row => String(classSubjects(row, programmes.get(row.Programme)).length), { numeric: true })];
        case 'positions':
            return [field('Code'), field('Name'), derived('Manager', 'Reports to', row => positions.get(row.Manager)?.Name ?? row.Manager ?? '', { filter: true })];
        case 'teachers':
            return [field('Code'), field('Name'), derived('PositionName', 'Position', row => positions.get(row.Position)?.Name ?? row.Position ?? '', { filter: true }),
                field('Programmes', true, true), field('Phases', true, true), field('Status', true), field('TeachingSubjects', true, true), field('LeadSubjects', true, true), field('MaxLearners', false, false, true), field('MaxPeriods')];
        case 'phases':
            return [field('Code'), field('Name'), field('Grades', true, true), field('Programmes', true, true),
                derived('Lead', 'Phase lead', row => teachers.get(row.Lead)?.Name ?? row.Lead ?? '', { filter: true })];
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
