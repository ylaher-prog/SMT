import { z } from 'zod';

export const setup2027Path = '/api/academic-setup/2027';
export const setupYear = '2027 SH Jan-Dec';

function collection(fields: Record<string, string>, primary: string, section?: string) {
    return { fields, primary, section };
}

export const setupCollections = {
    years: collection({ Year: 'Academic year' }, 'Year', 'ACADEMIC_YEARS'),
    curricula: collection({ ID: 'Code', CurriculumName: 'Curriculum' }, 'ID', 'CURRICULA'),
    grades: collection({ Grade: 'Grade' }, 'Grade', 'GRADES'),
    modes: collection({ Mode: 'Delivery mode' }, 'Mode', 'MODES'),
    programmes: collection({
        Code: 'Programme code', ProgramName: 'Programme', AcademicYear: 'Academic year', Curriculum: 'Curriculum',
        Grade: 'Grade', SubjectCodes: 'Subject codes', SubjectNames: 'Subject names', Description: 'Description',
    }, 'Code', 'PROGRAMS'),
    subjects: collection({
        CourseCode: 'Subject code', CourseSubjectName: 'Subject', Type: 'Type', TeamName: 'Team',
        TeamLeader: 'Team leader', Curricula: 'Curricula', Grades: 'Grades', Periods: 'Weekly periods by mode (Live:4)',
    }, 'CourseCode', 'COURSE_SUBJECTS'),
    groups: collection({
        Code: 'Class code', Name: 'Class name', Programme: 'Programme code', Mode: 'Delivery mode', Learners: 'Learners',
        Subjects: 'Class subject codes (blank uses programme subjects)',
    }, 'Code'),
    positions: collection({ Code: 'Position code', Name: 'Position', Manager: 'Reports to (position code)' }, 'Code'),
    teachers: collection({
        Code: 'Staff code', Name: 'Teacher', Position: 'Position code', Programmes: 'Programmes',
        Phases: 'Phases', PreferredGrades: 'Preferred grades', MaxLearners: 'Learner capacity',
        MaxPeriods: 'Weekly period limits by mode (Live:24)', Status: 'Employment status',
    }, 'Code'),
    phases: collection({ Code: 'Phase code', Name: 'Phase', Grades: 'Grades', Lead: 'Phase lead (staff code)', Programmes: 'Programmes' }, 'Code'),
    allocations: collection({ Class: 'Class code', Subject: 'Subject code', Teacher: 'Staff code' }, 'Class'),
};

export type CollectionName = keyof typeof setupCollections;
export type SetupRow = Record<string, string>;
export type SetupData = Record<CollectionName, SetupRow[]>;
export const collectionNames = Object.keys(setupCollections) as CollectionName[];
export const emptySetup = Object.fromEntries(collectionNames.map(name => [name, []])) as unknown as SetupData;

const row = z.record(z.string().max(2400));
const lists = Object.fromEntries(collectionNames.map(name => [name, z.array(row).max(1000)])) as
    Record<CollectionName, z.ZodArray<typeof row>>;

export const setup2027Save = z.object({
    version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    data: z.object(lists).transform(data => data as SetupData),
    complete: z.boolean(),
});

export interface Setup2027 {
    version: number;
    data: SetupData;
    completedAt: string | null;
    audit: { version: number; at: string; action: 'Saved' | 'Completed' }[];
}

export const initialSetup2027: Setup2027 = { version: 0, data: emptySetup, completedAt: null, audit: [] };

export const setupSteps: { title: string; collections: CollectionName[]; description: string; guide: string }[] = [
    { title: 'Base Items', collections: ['years', 'curricula', 'grades', 'modes'], description: 'Set the academic years, curricula, grades, and delivery modes.', guide: 'Import 2027 Master Data, or add the 2027 academic year, curricula, grades, and delivery modes.' },
    { title: 'Programmes', collections: ['programmes'], description: 'Link each programme to an academic year, curriculum, grade, and subjects.', guide: 'Confirm the year, curriculum, and grade for each programme. You can add its subject links in the next step.' },
    { title: 'Subjects', collections: ['subjects'], description: 'Check subject codes, curriculum and grade coverage, and teaching teams.', guide: 'Link subjects to each 2027 programme and enter weekly periods. The Master Data import can populate both.' },
    { title: 'Class Groups', collections: ['groups'], description: 'Set up class groups for the 2027 programmes.', guide: 'Import the AI Studio Class Groups CSV. Match each class to a programme, choose its delivery mode, and check inherited subjects.' },
    { title: 'Hierarchy', collections: ['positions'], description: 'Define staff positions and reporting lines.', guide: 'Import or add staff positions and check their reporting lines before adding teachers.' },
    { title: 'Teachers', collections: ['teachers'], description: 'Add staff who will teach or lead a phase.', guide: 'Import the teacher roster, assign positions, and link available teachers to each programme that has classes.' },
    { title: 'Phases', collections: ['phases'], description: 'Group grades into phases and assign phase leads.', guide: 'Add phases, select their grades or programmes, and choose an existing teacher as phase lead.' },
    { title: 'Allocations', collections: ['allocations'], description: 'Assign teachers to the subjects each class takes.', guide: 'Run Auto-Allocate and review capacity and missing links. Every class subject needs a teacher before you continue.' },
    { title: 'Summary & Audit', collections: [], description: 'Check what is still outstanding and complete the setup.', guide: 'Review the save history and choose Complete Setup to save the verified 2027 configuration.' },
];

export const isTeacherAvailable = (row: SetupRow) => !/^(on leave|exited|inactive)$/i.test(row.Status?.trim() ?? '');

export const splitValues = (value = '') => value.split(';').map(item => item.trim()).filter(Boolean);

export const classSubjects = (group?: SetupRow, programme?: SetupRow) =>
    [...new Set(splitValues(group?.Subjects?.trim() || programme?.SubjectCodes))];

export function periodLimits(value = '') {
    return new Map(splitValues(value).flatMap(entry => {
        const match = /^(.+?)\s*[:=]\s*(\d+)$/.exec(entry);
        return match ? [[match[1].trim(), Number(match[2])] as const] : [];
    }));
}

function setupKey(name: CollectionName, row: SetupRow) {
    return name === 'allocations' ? JSON.stringify([row.Class, row.Subject]) : row[setupCollections[name].primary];
}

export function checkSetup(data: SetupData, requireRecords: boolean) {
    const issues = Object.fromEntries(collectionNames.map(name => [name, []])) as unknown as Record<CollectionName, string[]>;
    const lookup = (name: CollectionName, key: string) => new Map(data[name].map(row => [row[key], row]));
    const years = lookup('years', 'Year');
    const curricula = lookup('curricula', 'CurriculumName');
    const grades = lookup('grades', 'Grade');
    const modes = lookup('modes', 'Mode');
    const programmes = lookup('programmes', 'Code');
    const subjects = lookup('subjects', 'CourseCode');
    const groups = lookup('groups', 'Code');
    const positions = lookup('positions', 'Code');
    const teachers = lookup('teachers', 'Code');
    const phases = lookup('phases', 'Code');
    const validPeriods = (value = '') => !value || periodLimits(value).size === splitValues(value).length;
    const allocatedSlots = new Set(data.allocations.map(row => setupKey('allocations', row)));
    const positionParents = new Map(data.positions.map(position => [position.Code, position.Manager]));

    const requiredFields: Record<CollectionName, string[]> = {
        years: ['Year'], curricula: ['ID', 'CurriculumName'], grades: ['Grade'], modes: ['Mode'],
        programmes: ['Code', 'ProgramName', 'AcademicYear', 'Curriculum', 'Grade'],
        subjects: ['CourseCode', 'CourseSubjectName'],
        groups: ['Code', 'Name', 'Programme', 'Mode', 'Learners'],
        positions: ['Code', 'Name'], teachers: ['Code', 'Name', 'Position'],
        phases: ['Code', 'Name', 'Grades'], allocations: ['Class', 'Subject', 'Teacher'],
    };
    for (const name of collectionNames) {
        const keys = new Set<string>();
        const fields = setupCollections[name].fields as Record<string, string>;
        for (const row of data[name]) {
            const key = name === 'allocations' ? JSON.stringify([row.Class, row.Subject, row.Teacher]) : setupKey(name, row);
            if (requiredFields[name].some(field => !row[field]?.trim()) ||
                Object.keys(row).some(field => !Object.hasOwn(fields, field))) {
                issues[name].push(`Check the fields for ${row[setupCollections[name].primary] || 'the new row'}.`);
            }
            if (keys.has(key)) issues[name].push(`Duplicate entry for ${name === 'allocations' ? row.Class + ' / ' + row.Subject : key}.`);
            keys.add(key);
        }
        if (requireRecords && data[name].length === 0) issues[name].push('Add at least one entry.');
    }
    if (curricula.size !== data.curricula.length) issues.curricula.push('Curriculum names must be unique.');
    if (requireRecords && !years.has(setupYear)) issues.years.push(`Add ${setupYear} to the academic years.`);
    if (requireRecords && !data.programmes.some(programme => programme.AcademicYear === setupYear)) {
        issues.programmes.push(`Add at least one programme for ${setupYear}.`);
    }
    const linkedSubjectCodes = new Set(data.programmes.filter(row => row.AcademicYear === setupYear)
        .flatMap(row => splitValues(row.SubjectCodes)));
    const subjectPeriods = new Map(data.subjects.map(row => [row.CourseCode, periodLimits(row.Periods)]));
    for (const row of data.programmes) {
        if (!years.has(row.AcademicYear) || !curricula.has(row.Curriculum) || !grades.has(row.Grade)) {
            issues.programmes.push(`Check the year, curriculum, and grade for ${row.Code}.`);
        }
        const codes = splitValues(row.SubjectCodes);
        if (requireRecords) {
            const missing = codes.filter(code => !subjects.has(code));
            if (missing.length) issues.subjects.push(`Add or correct the subjects for programme ${row.Code}: ${missing.join(', ')}.`);
        }
        if (requireRecords && row.AcademicYear === setupYear && !codes.length) {
            issues.subjects.push(`Link at least one subject to programme ${row.Code}.`);
        }
    }
    for (const row of data.subjects) {
        if (splitValues(row.Curricula).some(name => !curricula.has(name)) || splitValues(row.Grades).some(grade => !grades.has(grade))) {
            issues.subjects.push(`Check the curricula and grades for ${row.CourseCode}.`);
        }
    }
    for (const row of data.subjects) {
        const hasPeriods = [...(subjectPeriods.get(row.CourseCode)?.values() ?? [])].some(periods => periods > 0);
        if (!validPeriods(row.Periods) || (requireRecords && linkedSubjectCodes.has(row.CourseCode) && !hasPeriods)) {
            issues.subjects.push(`Set weekly periods for ${row.CourseCode} in at least one delivery mode.`);
        }
    }
    for (const row of data.groups) {
        const programme = programmes.get(row.Programme);
        if (programme?.AcademicYear !== setupYear || !modes.has(row.Mode) || !/^\d{1,5}$/.test(row.Learners)) {
            issues.groups.push(`Check the 2027 programme, mode, and learner count for ${row.Code}.`);
        }
        const courses = classSubjects(row, programme);
        if (courses.some(code => !subjects.has(code))) issues.groups.push(`Check the subjects for ${row.Code}.`);
        if (requireRecords && !courses.length) issues.groups.push(`Link subjects to ${row.Code}.`);
        if (requireRecords) {
            const missingPeriods = courses.filter(code => !(Number(subjectPeriods.get(code)?.get(row.Mode)) > 0));
            if (missingPeriods.length) issues.groups.push(`${row.Code} needs ${row.Mode} periods for ${missingPeriods.join(', ')}. Edit Subjects or adjust the class subject list.`);
            const unassigned = courses.filter(code =>
                !allocatedSlots.has(setupKey('allocations', { Class: row.Code, Subject: code })));
            if (unassigned.length) issues.allocations.push(`${row.Code} has ${unassigned.length} unassigned subjects.`);
        }
    }
    for (const row of data.positions) {
        const visited = new Set([row.Code]);
        let parent = row.Manager;
        while (parent && !visited.has(parent) && positionParents.has(parent)) {
            visited.add(parent);
            parent = positionParents.get(parent) ?? '';
        }
        if (parent) issues.positions.push(`Check the reporting line for ${row.Code}.`);
    }
    for (const row of data.teachers) {
        if (!positions.has(row.Position)) issues.teachers.push(`Choose a position for ${row.Code}.`);
        if (splitValues(row.Programmes).some(code => !programmes.has(code)) ||
            splitValues(row.Phases).some(code => !phases.has(code)) ||
            splitValues(row.PreferredGrades).some(grade => !grades.has(grade))) {
            issues.teachers.push(`Check the programme, phase, and preferred grade links for ${row.Code}.`);
        }
        if (!validPeriods(row.MaxPeriods) || (row.MaxLearners && !/^\d{1,5}$/.test(row.MaxLearners))) {
            issues.teachers.push(`Check the capacity limits for ${row.Code}.`);
        }
    }
    if (requireRecords) {
        const linkedProgrammes = new Set(data.teachers.filter(isTeacherAvailable).flatMap(row => splitValues(row.Programmes)));
        for (const code of new Set(data.groups.map(group => group.Programme))) {
            if (programmes.has(code) && !linkedProgrammes.has(code)) issues.teachers.push(`Link an available teacher to programme ${code}.`);
        }
    }
    for (const row of data.phases) {
        if (splitValues(row.Grades).some(grade => !grades.has(grade)) || splitValues(row.Programmes).some(code => !programmes.has(code)) || ((row.Lead || requireRecords) && !teachers.has(row.Lead))) {
            issues.phases.push(`Check the grades and phase lead for ${row.Code}.`);
        }
    }
    if (requireRecords) {
        for (const code of new Set(data.groups.map(group => group.Programme))) {
            const programme = programmes.get(code);
            if (programme && !data.phases.some(phase => {
                const linked = splitValues(phase.Programmes);
                return linked.length ? linked.includes(code) : splitValues(phase.Grades).includes(programme.Grade);
            })) issues.phases.push(`Assign programme ${code} to a phase.`);
        }
    }
    for (const row of data.allocations) {
        const group = groups.get(row.Class);
        const teacher = teachers.get(row.Teacher);
        if (!teacher || !classSubjects(group, programmes.get(group?.Programme ?? '')).includes(row.Subject)) {
            issues.allocations.push(`Check the class, subject, and teacher for ${row.Class} / ${row.Subject}.`);
        } else if (requireRecords && (!isTeacherAvailable(teacher) || !splitValues(teacher.Programmes).includes(group?.Programme ?? ''))) {
            issues.allocations.push(`Use an available teacher linked to the programme for ${row.Class} / ${row.Subject}.`);
        }
    }
    return issues;
}
