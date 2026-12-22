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
        TeamLeader: 'Team leader', Curricula: 'Curricula', Grades: 'Grades',
    }, 'CourseCode', 'COURSE_SUBJECTS'),
    groups: collection({
        Code: 'Class code', Name: 'Class name', Programme: 'Programme code', Mode: 'Delivery mode', Learners: 'Learners',
    }, 'Code'),
    positions: collection({ Code: 'Position code', Name: 'Position', Manager: 'Reports to (position code)' }, 'Code'),
    teachers: collection({ Code: 'Staff code', Name: 'Teacher', Position: 'Position code' }, 'Code'),
    phases: collection({ Code: 'Phase code', Name: 'Phase', Grades: 'Grades', Lead: 'Phase lead (staff code)' }, 'Code'),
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

export const setupSteps: { title: string; collections: CollectionName[]; description: string }[] = [
    { title: 'Base Items', collections: ['years', 'curricula', 'grades', 'modes'], description: 'Set the academic years, curricula, grades, and delivery modes.' },
    { title: 'Programmes', collections: ['programmes'], description: 'Link each programme to an academic year, curriculum, grade, and subjects.' },
    { title: 'Subjects', collections: ['subjects'], description: 'Check subject codes, curriculum and grade coverage, and teaching teams.' },
    { title: 'Class Groups', collections: ['groups'], description: 'Set up class groups for the 2027 programmes.' },
    { title: 'Hierarchy', collections: ['positions'], description: 'Define staff positions and reporting lines.' },
    { title: 'Teachers', collections: ['teachers'], description: 'Add staff who will teach or lead a phase.' },
    { title: 'Phases', collections: ['phases'], description: 'Group grades into phases and assign phase leads.' },
    { title: 'Allocations', collections: ['allocations'], description: 'Assign teachers to the subjects each class takes.' },
    { title: 'Summary & Audit', collections: [], description: 'Check what is still outstanding and complete the setup.' },
];

export const splitValues = (value = '') => value.split(';').map(item => item.trim()).filter(Boolean);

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
            const key = setupKey(name, row);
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
    for (const row of data.programmes) {
        if (!years.has(row.AcademicYear) || !curricula.has(row.Curriculum) || !grades.has(row.Grade)) {
            issues.programmes.push(`Check the year, curriculum, and grade for ${row.Code}.`);
        }
        const codes = splitValues(row.SubjectCodes);
        if ((requireRecords && !codes.length) || codes.some(code => !subjects.has(code))) {
            issues.programmes.push(`Check the subject codes for ${row.Code}.`);
        }
    }
    for (const row of data.subjects) {
        if (splitValues(row.Curricula).some(name => !curricula.has(name)) || splitValues(row.Grades).some(grade => !grades.has(grade))) {
            issues.subjects.push(`Check the curricula and grades for ${row.CourseCode}.`);
        }
    }
    for (const row of data.groups) {
        const programme = programmes.get(row.Programme);
        if (programme?.AcademicYear !== setupYear || !modes.has(row.Mode) || !/^\d{1,5}$/.test(row.Learners)) {
            issues.groups.push(`Check the 2027 programme, mode, and learner count for ${row.Code}.`);
        }
        if (requireRecords) {
            const unassigned = splitValues(programme?.SubjectCodes).filter(code =>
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
    }
    for (const row of data.phases) {
        if (splitValues(row.Grades).some(grade => !grades.has(grade)) || ((row.Lead || requireRecords) && !teachers.has(row.Lead))) {
            issues.phases.push(`Check the grades and phase lead for ${row.Code}.`);
        }
    }
    for (const row of data.allocations) {
        if (!teachers.has(row.Teacher) || !splitValues(programmes.get(groups.get(row.Class)?.Programme ?? '')?.SubjectCodes).includes(row.Subject)) {
            issues.allocations.push(`Check the class, subject, and teacher for ${row.Class} / ${row.Subject}.`);
        }
    }
    return issues;
}
