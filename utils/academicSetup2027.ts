import { z } from 'zod';
import { projectionSchema, type LearnerProjection } from './learnerProjectionSchema';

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
        Grade: 'Grade', SubjectCodes: 'Subject codes', SubjectNames: 'Subject names', Description: 'Description', SourceCode: 'Imported programme code',
    }, 'Code', 'PROGRAMS'),
    subjects: collection({
        CourseCode: 'Subject code', CourseSubjectName: 'Subject', Type: 'Type', TeamName: 'Team',
        TeamLeader: 'Team leader', Curricula: 'Curricula', Grades: 'Grades', Periods: 'Weekly periods by mode (Live:4)',
    }, 'CourseCode', 'COURSE_SUBJECTS'),
    departments: collection({ Code: 'Department code', Name: 'Department name', Subjects: 'Subjects' }, 'Code'),
    groups: collection({
        Code: 'Class code', Name: 'Class name', Programme: 'Programme code', Mode: 'Delivery mode', Learners: 'Maximum learners',
        Subjects: 'Class subject codes (blank uses programme subjects)',
    }, 'Code'),
    positions: collection({ Code: 'Position code', Name: 'Position', Manager: 'Reports to (position code)', CanHeadDepartment: 'Can head subject departments', CanHeadPhase: 'Can head phases' }, 'Code'),
    teachers: collection({
        Code: 'Staff code', Name: 'Teacher name', Email: 'Email address', Position: 'Position code', Phases: 'Phase code',
        Gender: 'Gender', DateOfBirth: 'Date of birth', TeachingSubjects: 'Teaching subjects (optional)', MaxLearners: 'Max number of learners', Status: 'Employment status', JoinDate: 'Joined date',
        MaxPeriods: 'Weekly period limits by mode (Live:24)',
        Departments: 'Subject departments', HeadDepartments: 'Department head for', Programmes: 'Programmes', LeadSubjects: 'Subjects led', PreferredGrades: 'Preferred grades',
    }, 'Code'),
    phases: collection({ Code: 'Phase code', Name: 'Phase', Curricula: 'Curricula', Programmes: 'Programmes', Grades: 'Grades', Lead: 'Phase Head (staff code)' }, 'Code'),
    allocations: collection({ Class: 'Class code', Subject: 'Subject code', Teacher: 'Staff code' }, 'Class'),
};

export type CollectionName = keyof typeof setupCollections;
export type SetupRow = Record<string, string>;
export interface ProgrammeRule {
    curriculumId: string;
    grades: { grade: string; modes: string[] }[];
}

const electiveSchema = z.object({
    name: z.string().trim().min(1).max(100),
    options: z.array(z.object({code:z.string().min(1), percent:z.number().positive().max(100).refine(p=>Number(p.toFixed(2))===p).optional(), count:z.number().int().positive().max(1000000).optional()})).min(2).max(1000),
});
export type ElectiveGroup = z.infer<typeof electiveSchema>;
const mergeSchema = z.object({
    subjectOnly: z.literal(true).optional(),
    layouts: z.array(z.object({
        subject:z.string().min(1),
        sets:z.array(z.object({code:z.string().min(1).max(100),members:z.array(z.string().min(1)).min(2).max(1000)})).max(500),
    })).max(1000).optional(),
    code:z.string().trim().min(1).max(100), name:z.string().trim().min(1).max(100),
    members:z.array(z.string().min(1)).min(2).max(1000),
    subjects:z.array(z.string().min(1)).min(1).max(1000),
});
export type GroupMerge = z.infer<typeof mergeSchema>;
export type SetupData = Record<CollectionName, SetupRow[]> & { subjectTypes?: string[]; groupMerges?:GroupMerge[]; electiveGroups?: ElectiveGroup[]; programmeRules?: ProgrammeRule[]; academicYear?: string; projection?: LearnerProjection; allocationProjection?: LearnerProjection };
export const collectionNames = Object.keys(setupCollections) as CollectionName[];
export const emptySetup = Object.fromEntries(collectionNames.map(name => [name, []])) as unknown as SetupData;

const row = z.record(z.string(), z.string().max(2400));
const teacherEmail = z.string().email().max(254);
export const validTeacherEmail = (value: string) => teacherEmail.safeParse(value).success;
const lists = Object.fromEntries(collectionNames.map(name => [name, z.array(row).max(1000)])) as
    Record<CollectionName, z.ZodArray<typeof row>>;

export const setup2027Save = z.object({
    version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    data: z.object({
        ...lists,
        departments: lists.departments.default([]),
        projection: projectionSchema.optional(),
        allocationProjection: projectionSchema.optional(),
        academicYear: z.string().trim().min(1).max(120).optional(),
        subjectTypes: z.array(z.string().trim().min(1).max(2400)).max(2000).optional(),
        groupMerges: z.array(mergeSchema).max(1000).optional(),
        electiveGroups: z.array(electiveSchema).max(500).optional(),
        programmeRules: z.array(z.object({
            curriculumId: z.string().min(1).max(160),
            grades: z.array(z.object({
                grade: z.string().min(1).max(160),
                modes: z.array(z.string().min(1).max(160)).max(100),
            })).max(100),
        })).max(100).optional(),
    }).transform(data => data as SetupData),
    complete: z.boolean(),
});

export interface Setup2027 {
    version: number;
    data: SetupData;
    completedAt: string | null;
    audit: { version: number; at: string; action: 'Saved' | 'Completed' }[];
}

// Include types from older setups and CSV imports. An explicitly empty catalogue stays empty.
export function subjectTypeOptions(data: SetupData) {
    const types = new Set(data.subjectTypes ?? ['Core', 'Elective', 'Mandatory Elective']);
    for (const subject of data.subjects) {
        if (subject.Type?.trim()) types.add(subject.Type.trim());
    }
    return [...types].sort((a, b) => a.localeCompare(b));
}

export function normalizeAcademicSetup(record: Setup2027): Setup2027 {
    if (record.data.departments) return record;
    return { ...record, data: { ...record.data, departments: [] } };
}

export const configuredSetupYear = (data: Pick<SetupData, 'academicYear'>) => data.academicYear ?? setupYear;

export const initialSetup2027: Setup2027 = { version: 0, data: emptySetup, completedAt: null, audit: [] };

export const setupSteps: { title: string; collections: CollectionName[]; description: string; guide: string }[] = [
    { title: 'Base Items', collections: ['years', 'curricula', 'grades', 'modes'], description: 'Set the academic years, curricula, grades, and delivery modes.', guide: 'Import a CSV in each Base Items table or add the records individually. Use Programme Rules to choose each curriculum’s grades and delivery modes.' },
    { title: 'Programmes', collections: ['programmes'], description: 'Link each programme to an academic year, curriculum, grade, and subjects.', guide: 'Review the programmes generated from your rules. Edit a programme to rename its code and keep its links. In CSV imports, keep Original programme code as it appears in the export and edit Programme code.' },
    { title: 'Subjects', collections: ['subjects'], description: 'Link subjects to programmes and set weekly periods for scheduled modes.', guide: 'Use one CSV row per subject. In Periods, list only the modes the subject is taught in, for example Live:4;Flipped Morning:2. Use Self-Paced:2 for two weekly periods or Self-Paced:0 for allocation only.' },
    { title: 'Subject Departments', collections: ['departments'], description: 'Organise subjects into departments.', guide: 'Add a department and select its subjects. In Hierarchy, enable the positions that can head departments, then assign heads in Teachers.' },
    { title: 'Groups', collections: ['groups'], description: 'Create groups from your programmes.', guide: 'Choose a programme and an allowed delivery mode. Review its subjects, then enter the group name and maximum learner capacity. The Groups template uses programme codes. For Merged Groups, use one row per merge and separate group names and elective group names with semicolons, for example Grade 10 F1;Grade 10 F2 and Languages;Mathematics. For a single subject, leave elective group names blank and enter its subject code.' },
    { title: 'Hierarchy', collections: ['positions'], description: 'Set up staff positions and who they report to.', guide: 'Enter a position code and name. Once saved, the position can be selected in Reports to for other positions. Leave Reports to blank in the CSV for positions that report directly to SMT.' },
    { title: 'Phases', collections: ['phases'], description: 'Create phases from curricula and programmes.', guide: 'Select the curricula first, then choose the programmes in each phase. Assign Phase Heads after adding staff in Teachers.' },
    { title: 'Teachers', collections: ['teachers'], description: 'Set each teacher’s position, phases, subject departments and weekly period limits. Programmes follow the selected phases.', guide: 'Add or import teachers and choose their positions and phases. Select any subject departments they belong to. In CSV files, separate department codes with semicolons.' },
    { title: 'Summary & Audit', collections: [], description: 'Check what is still outstanding and complete the setup.', guide: 'Review the save history and choose Complete Setup to save the verified academic configuration.' },
];

export const employmentStatuses = ['Permanent', 'Part Time', 'Locum', 'Contract'];
export const defaultTeacherLearnerLimit = 250;
export const teacherLearnerRanges = new Map([
    ['0-100', 100], ['100-150', 150], ['150-200', 200], ['200-250', 250], ['250-300', 300],
    ['300-350', 350], ['350-400', 400], ['400-450', 450], ['450-500', 500], ['500+', Infinity],
]);

export function teacherLearnerLimit(value = '') {
    if (!value) return defaultTeacherLearnerLimit;
    if (/^\d{1,5}$/.test(value)) return Number(value);
    return teacherLearnerRanges.get(value);
}

export const teacherFields = ['Code', 'Name', 'Email', 'Position', 'Phases', 'Gender', 'DateOfBirth', 'TeachingSubjects', 'MaxLearners', 'Status', 'JoinDate', 'MaxPeriods', 'HeadDepartments', 'Departments'] as const;

function academicDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : undefined;
}

export function teacherAge(value = '', today = new Date()) {
    const birth = academicDate(value);
    if (!birth) return undefined;
    const age = today.getFullYear() - birth.getUTCFullYear() - Number(
        today.getMonth() < birth.getUTCMonth() || (today.getMonth() === birth.getUTCMonth() && today.getDate() < birth.getUTCDate()),
    );
    return age < 0 ? undefined : age;
}

export const isTeacherAvailable = (row: SetupRow) => !/^(on leave|exited|inactive)$/i.test(row.Status?.trim() ?? '');

export const splitValues = (value = '') => value.split(';').map(item => item.trim()).filter(Boolean);

export type BaseItemCollection = 'years' | 'curricula' | 'grades' | 'modes';

export function baseItemRemovalBlockers(data: SetupData, collection: BaseItemCollection, rows = data[collection]): string[] {
    const selected = new Set(rows.map(row => row[setupCollections[collection].primary]));
    const hasListEntry = (value: string | undefined) => splitValues(value).some(item => selected.has(item));
    const hasPeriod = (value: string | undefined) => [...periodLimits(value).keys()].some(mode => selected.has(mode));
    const links: [string, number][] = [];
    switch (collection) {
        case 'years':
            links.push(['programmes', data.programmes.filter(row => selected.has(row.AcademicYear)).length]);
            break;
        case 'curricula': {
            const names = new Set(rows.map(row => row.CurriculumName));
            links.push(['programmes', data.programmes.filter(row => names.has(row.Curriculum)).length],
                ['subjects', data.subjects.filter(row => splitValues(row.Curricula).some(name => names.has(name))).length],
                ['phases', data.phases.filter(row => splitValues(row.Curricula).some(name => names.has(name))).length],
                ['programme rules', (data.programmeRules ?? []).filter(rule => selected.has(rule.curriculumId)).length]);
            break;
        }
        case 'grades':
            links.push(['programmes', data.programmes.filter(row => selected.has(row.Grade)).length],
                ['subjects', data.subjects.filter(row => hasListEntry(row.Grades)).length],
                ['phases', data.phases.filter(row => hasListEntry(row.Grades)).length],
                ['teacher preferences', data.teachers.filter(row => hasListEntry(row.PreferredGrades)).length],
                ['programme rules', (data.programmeRules ?? []).filter(rule => rule.grades.some(row => selected.has(row.grade))).length]);
            break;
        case 'modes':
            links.push(['class groups', data.groups.filter(row => selected.has(row.Mode)).length],
                ['subjects with weekly periods', data.subjects.filter(row => hasPeriod(row.Periods)).length],
                ['teacher period limits', data.teachers.filter(row => hasPeriod(row.MaxPeriods)).length],
                ['programme rules', (data.programmeRules ?? []).filter(rule => rule.grades.some(row => row.modes.some(mode => selected.has(mode)))).length]);
            break;
    }
    return links.flatMap(([label, count]) => count ? [`${label} (${count})`] : []);
}

export function clearGradesAndLinks(data: SetupData): SetupData {
    return {
        ...data,
        grades: [],
        programmeRules: [],
        programmes: data.programmes.map(row => row.Grade ? { ...row, Grade: '' } : row),
        subjects: data.subjects.map(row => row.Grades ? { ...row, Grades: '' } : row),
        phases: data.phases.map(row => row.Grades ? { ...row, Grades: '' } : row),
        teachers: data.teachers.map(row => row.PreferredGrades ? { ...row, PreferredGrades: '' } : row),
    };
}

export function removeCurriculum(data: SetupData, id: string): SetupData {
    const curriculum = data.curricula.find(row => row.ID === id);
    if (!curriculum) throw new Error('This curriculum is no longer in the setup. Open the latest saved setup.');
    const programmes = data.programmes.filter(row => row.Curriculum === curriculum.CurriculumName);
    if (programmes.length) {
        const codes = programmes.slice(0, 5).map(row => row.Code).join(', ');
        const more = programmes.length > 5 ? ` and ${programmes.length - 5} more` : '';
        throw new Error(`Reassign the programmes using ${curriculum.CurriculumName} before removing it (${codes}${more}).`);
    }
    return {
        ...data,
        curricula: data.curricula.filter(row => row.ID !== id),
        programmeRules: data.programmeRules?.filter(rule => rule.curriculumId !== id),
        phases: data.phases.map(phase => splitValues(phase.Curricula).includes(curriculum.CurriculumName)
            ? { ...phase, Curricula: splitValues(phase.Curricula).filter(name => name !== curriculum.CurriculumName).join(';') } : phase),
        subjects: data.subjects.map(subject => {
            const names = splitValues(subject.Curricula);
            return names.includes(curriculum.CurriculumName)
                ? { ...subject, Curricula: names.filter(name => name !== curriculum.CurriculumName).join(';') }
                : subject;
        }),
    };
}

export function clearSubjectsAndLinks(data: SetupData): SetupData {
    return {
        ...data,
        subjects: [], electiveGroups: [], groupMerges: [],
        programmes: data.programmes.map(row => ({ ...row, SubjectCodes: '', SubjectNames: '' })),
        groups: data.groups.map(row => ({ ...row, Subjects: '' })),
        teachers: data.teachers.map(row => ({ ...row, TeachingSubjects: '', LeadSubjects: '' })),
        departments: (data.departments ?? []).map(row => ({ ...row, Subjects: '' })),
        allocations: [],
    };
}

export function gradeReferences(data: SetupData, grade: string) {
    return [
        ['programmes', data.programmes.filter(row => row.Grade === grade).length],
        ['curriculum rules', (data.programmeRules ?? []).filter(rule => rule.grades.some(row => row.grade === grade)).length],
        ['subjects', data.subjects.filter(row => splitValues(row.Grades).includes(grade)).length],
        ['phases', data.phases.filter(row => splitValues(row.Grades).includes(grade)).length],
        ['teacher preferences', data.teachers.filter(row => splitValues(row.PreferredGrades).includes(grade)).length],
    ].flatMap(([label, count]) => count ? [`${count} ${label}`] : []);
}

export function removeGrade(data: SetupData, grade: string, replacement?: string): SetupData {
    const grades = data.grades.filter(row => row.Grade !== grade);
    const references = gradeReferences(data, grade);
    if (!replacement) {
        if (references.length) throw new Error(`${grade} is used in ${references.join(', ')}. Choose a replacement grade first.`);
        return { ...data, grades };
    }
    if (!grades.some(row => row.Grade === replacement)) throw new Error('Choose an existing replacement grade.');
    const programmeKeys = new Set(data.programmes.filter(row => row.Grade === replacement)
        .map(row => JSON.stringify([row.AcademicYear, row.Curriculum])));
    const conflict = data.programmes.find(row => row.Grade === grade &&
        programmeKeys.has(JSON.stringify([row.AcademicYear, row.Curriculum])));
    if (conflict) throw new Error(`${conflict.Curriculum} already has a programme for ${replacement} in ${conflict.AcademicYear}. Resolve the overlapping programmes first.`);
    const replaceInList = (value: string | undefined) => [...new Set(splitValues(value)
        .map(item => item === grade ? replacement : item))].join(';');
    const replaceListField = (rows: SetupRow[], field: string) => rows.map(row =>
        splitValues(row[field]).includes(grade) ? { ...row, [field]: replaceInList(row[field]) } : row);
    const programmeRules = data.programmeRules?.map(rule => {
        const source = rule.grades.find(row => row.grade === grade);
        if (!source) return rule;
        const target = rule.grades.find(row => row.grade === replacement);
        if (target && (target.modes.length !== source.modes.length || source.modes.some(mode => !target.modes.includes(mode)))) {
            const curriculum = data.curricula.find(row => row.ID === rule.curriculumId)?.CurriculumName ?? rule.curriculumId;
            throw new Error(`${curriculum} uses different modes for these grades. Align their modes in Programme Rules first.`);
        }
        return { ...rule, grades: target ? rule.grades.filter(row => row !== source) :
            rule.grades.map(row => row === source ? { ...row, grade: replacement } : row) };
    });
    return {
        ...data,
        grades,
        programmeRules,
        programmes: data.programmes.map(row => row.Grade === grade ? {
            ...row, Grade: replacement,
            ProgramName: row.ProgramName === `${row.Curriculum} · ${grade}` ? `${row.Curriculum} · ${replacement}` : row.ProgramName,
        } : row),
        subjects: replaceListField(data.subjects, 'Grades'),
        phases: replaceListField(data.phases, 'Grades'),
        teachers: replaceListField(data.teachers, 'PreferredGrades'),
    };
}

function findProgrammeRule(data: SetupData, programme?: SetupRow) {
    if (!programme || programme.AcademicYear !== configuredSetupYear(data)) return undefined;
    const curriculum = data.curricula.find(item => item.CurriculumName === programme.Curriculum);
    return data.programmeRules?.find(item => item.curriculumId === curriculum?.ID);
}

export function programmeNeedsModeReview(data: SetupData, programme: SetupRow) {
    const grade = findProgrammeRule(data, programme)?.grades.find(item => item.grade === programme.Grade);
    return grade?.modes.length === 0;
}

/** Undefined preserves the existing class choices until the modes are confirmed. */
export function programmeModes(data: SetupData, programme?: SetupRow): string[] | undefined {
    const rule = findProgrammeRule(data, programme);
    if (!rule || !programme?.Grade) return undefined;
    const grade = rule.grades.find(item => item.grade === programme.Grade);
    return grade ? (grade.modes.length ? grade.modes : undefined) : [];
}

export function programmeRuleStatus(data: SetupData, programme: SetupRow) {
    if (programmeNeedsModeReview(data, programme)) return 'Needs mode review';
    const allowed = programmeModes(data, programme);
    if (!allowed) return 'No rules set';
    return allowed.length ? 'Configured' : 'Outside rules';
}

export function programmeAllowsMode(data: SetupData, programme: SetupRow | undefined, mode: string) {
    const allowed = programmeModes(data, programme);
    return !allowed || allowed.includes(mode);
}

export function synchronizeProgrammes(data: SetupData): SetupData {
    if (!data.programmeRules?.length) return data;
    const programmes = [...data.programmes];
    const usedCodes = new Set(programmes.map(row => row.Code.toLowerCase()));
    const curricula = new Map(data.curricula.map(row => [row.ID, row.CurriculumName]));
    const key = (curriculum: string, grade: string) => JSON.stringify([curriculum, grade]);
    const year = configuredSetupYear(data);
    const existing = new Set(programmes.filter(row => row.AcademicYear === year).map(row => key(row.Curriculum, row.Grade)));
    const awaitingGrade = new Set(programmes.filter(row => row.AcademicYear === year && !row.Grade).map(row => row.Curriculum));
    for (const rule of data.programmeRules) {
        const curriculum = curricula.get(rule.curriculumId);
        if (!curriculum || awaitingGrade.has(curriculum)) continue;
        for (const { grade, modes } of rule.grades) {
            if (!modes.length) continue;
            const tuple = key(curriculum, grade);
            if (existing.has(tuple)) continue;
            const codePart = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '');
            const prefix = `${codePart(rule.curriculumId.replace(/^curr-/i, '')) || 'PROGRAMME'}-${codePart(grade) || 'GRADE'}-Y${year.match(/(?:19|20)\d{2}/)?.[0].slice(-2) ?? ''}`.replace(/-Y$/, '');
            let code = prefix;
            for (let suffix = 2; usedCodes.has(code.toLowerCase()); suffix++) code = `${prefix}-${suffix}`;
            usedCodes.add(code.toLowerCase());
            existing.add(tuple);
            programmes.push({
                Code: code, ProgramName: `${curriculum} · ${grade}`, AcademicYear: year,
                Curriculum: curriculum, Grade: grade, SubjectCodes: '', SubjectNames: '', Description: '',
            });
        }
    }
    return programmes.length === data.programmes.length ? data : { ...data, programmes };
}

export const classSubjects = (group?: SetupRow, programme?: SetupRow) =>
    [...new Set(splitValues(group?.Subjects?.trim() || programme?.SubjectCodes))];

export function phaseCurricula(phase: SetupRow, programmes: SetupRow[]) {
    const selected = splitValues(phase.Curricula);
    if (selected.length) return selected;
    const codes = new Set(splitValues(phase.Programmes));
    return [...new Set(programmes.filter(row => codes.has(row.Code)).map(row => row.Curriculum))];
}

export function canHeadPhase(position: SetupRow) {
    // Preserve the eligibility of positions created before the checkbox was added.
    if (position.CanHeadPhase !== undefined) return position.CanHeadPhase === 'Yes';
    return [position.Name, position.Code].some(value => {
        const words = (value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        return /\b(?:phase heads?|heads? of phase)\b/.test(words) && !/\b(?:deputy|assistant)\b/.test(words);
    });
}

export function phaseHeadTeachers(data: Pick<SetupData, 'positions' | 'teachers'>) {
    const headPositions = new Set(data.positions.filter(canHeadPhase).map(position => position.Code));
    return data.teachers.filter(teacher => headPositions.has(teacher.Position) && isTeacherAvailable(teacher));
}

export function phaseIncludesProgramme(phase: SetupRow, programme: SetupRow) {
    const codes = splitValues(phase.Programmes);
    if (codes.length) return codes.includes(programme.Code);
    const curricula = splitValues(phase.Curricula);
    return (!curricula.length || curricula.includes(programme.Curriculum)) && splitValues(phase.Grades).includes(programme.Grade);
}

export function teacherProgrammeCodes(teacher: SetupRow, data: Pick<SetupData, 'phases' | 'programmes' | 'academicYear'>) {
    const phaseCodes = new Set(splitValues(teacher.Phases));
    if (!phaseCodes.size) return splitValues(teacher.Programmes); // Older imports may only have direct programme links.
    const phases = data.phases.filter(phase => phaseCodes.has(phase.Code));
    return data.programmes.filter(programme => programme.AcademicYear === configuredSetupYear(data) &&
        phases.some(phase => phaseIncludesProgramme(phase, programme))).map(programme => programme.Code);
}

export function phaseTeachingSubjectCodes(phases: string, data: Pick<SetupData, 'phases' | 'programmes' | 'academicYear'>) {
    const programmes = new Set(teacherProgrammeCodes({ Phases: phases }, data));
    return new Set(data.programmes.filter(row => programmes.has(row.Code)).flatMap(row => classSubjects(undefined, row)));
}

export function teachingOptions(data: SetupData, teacher: SetupRow) {
    const phase = phaseTeachingSubjectCodes(teacher.Phases ?? '', data);
    const departments = data.departments.filter(d => splitValues(d.Subjects).some(code => phase.has(code)));
    const selected = new Set([...splitValues(teacher.Departments), ...splitValues(teacher.HeadDepartments)]);
    const subjects = new Set(departments.filter(d => selected.has(d.Code))
        .flatMap(d => splitValues(d.Subjects)).filter(code => phase.has(code)));
    return { departments, subjects };
}

export function setupSavePayload(saved: Setup2027, data: SetupData, complete: boolean) {
    const {teachers: before, ...previous} = saved.data;
    const {teachers, ...rest} = data;
    if (teachers.length === before.length && JSON.stringify(previous) === JSON.stringify(rest)) {
        const changed = teachers.flatMap((row,index) => row !== before[index] &&
            JSON.stringify(row) !== JSON.stringify(before[index]) ? [index] : []);
        if (changed.length === 1) {
            const index = changed[0];
            return {version:saved.version, complete, teacherPatch:{index, row:teachers[index]}};
        }
    }
    return {version:saved.version, complete, data};
}

export const isSelfPaced = (mode = '') => /^self[\s-]*paced$/i.test(mode.trim());

// Self-paced delivery uses an explicit mode entry (Self-Paced:0) to opt in without booking time.
export function allocationSubjects(group:SetupRow, programme:SetupRow|undefined, periods:ReadonlyMap<string,ReadonlyMap<string,number>>) {
    const codes=classSubjects(group,programme);
    return !isSelfPaced(group.Mode) ? codes : codes.filter(c=>periods.get(c)?.has(group.Mode));
}

export function scheduledGroupSubjects(group: SetupRow, programme: SetupRow | undefined, periods: ReadonlyMap<string, ReadonlyMap<string, number>>) {
    return classSubjects(group, programme).flatMap(code => {
        const count = periods.get(code)?.get(group.Mode) ?? 0;
        return count > 0 ? [{ code, periods: count }] : [];
    });
}

export function nextSetupCode(name: string, rows: Iterable<SetupRow>, fallback: string) {
    const used = new Set(Array.from(rows, row => row.Code.toLowerCase()));
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 120) || fallback;
    let code = base;
    for (let suffix = 2; used.has(code); suffix++) code = `${base}-${suffix}`;
    return code;
}

export function validReportingLine(parents: ReadonlyMap<string, string>, positionCode: string, manager = '') {
    const visited = new Set([positionCode]);
    let parent = manager;
    while (parent && !visited.has(parent) && parents.has(parent)) {
        visited.add(parent);
        parent = parents.get(parent) ?? '';
    }
    return !parent;
}

export function subjectTeams(data: SetupData) {
    const teams = new Map<string, { members: string[]; leads: string[] }>();
    for (const teacher of data.teachers.filter(isTeacherAvailable)) {
        const leadCourses = new Set(splitValues(teacher.LeadSubjects));
        for (const code of new Set([...splitValues(teacher.TeachingSubjects), ...leadCourses])) {
            const team = teams.get(code) ?? { members: [], leads: [] };
            team.members.push(teacher.Name);
            if (leadCourses.has(code)) team.leads.push(teacher.Name);
            teams.set(code, team);
        }
    }
    return teams;
}

export function periodLimits(value = '') {
    return new Map(splitValues(value).flatMap(entry => {
        const match = /^(.+?)\s*[:=]\s*(\d+)$/.exec(entry);
        return match ? [[match[1].trim(), Number(match[2])] as const] : [];
    }));
}

export function invalidPeriodEntries(value: string | undefined, modes?: ReadonlySet<string>, modeKey = (mode: string) => mode) {
    const seen = new Set<string>();
    return splitValues(value).filter(entry => {
        const mode = periodLimits(entry).keys().next().value;
        if (mode === undefined) return true;
        const key = modeKey(mode);
        if (seen.has(key) || (modes && !modes.has(key))) return true;
        seen.add(key);
        return false;
    });
}

export type SetupIssueReporter = (collection: CollectionName, row: SetupRow, fields: string[], message: string, values?: Record<string, string[]>) => void;

// Largest remainders keep the rounded class total exact. Ties follow the configured order.
export function manualSplit(group:ElectiveGroup) {
    return group.options.some(o=>o.count!==undefined);
}

export function splitTotal(group:ElectiveGroup) {
    if(manualSplit(group)) return group.options.reduce((sum,o)=>sum+(o.count??0),0);
    return group.options.reduce((sum,o)=>sum+Math.round((o.percent??0)*100),0)/100;
}

export function electiveCounts(group:ElectiveGroup,total:number) {
    if(manualSplit(group)) return new Map(group.options.map(o=>[o.code,o.count??0]));
    // Round the participating share once, then award remaining seats by largest remainder.
    const rows=group.options.map(({code,percent})=>{
        const scaled=total*Math.round((percent??0)*100);
        return {code,count:Math.floor(scaled/10000),rest:scaled%10000};
    });
    const target=Math.round(total*Math.round(splitTotal(group)*100)/10000);
    const extra=target-rows.reduce((sum,r)=>sum+r.count,0);
    rows.sort((a,b)=>b.rest-a.rest);
    return new Map(rows.map((r,i)=>[r.code,r.count+Number(i<extra)]));
}

export function classElectives(data:SetupData, codes:string[]) {
    const links=new Map<string,ElectiveGroup>();
    for (const group of data.electiveGroups??[]) {
        if(group.options.every(o=>codes.includes(o.code))) {
            for(const {code} of group.options) links.set(code,group);
        }
    }
    return links;
}

// One editable merge can produce several independently staffed lessons.
// Subjects without an override use the full selection. Omitted classes stay separate.
export function mergeLessons(merge:GroupMerge):GroupMerge[] {
    if(!merge.layouts?.length) return [merge];
    const custom=new Set(merge.layouts.map(l=>l.subject));
    const subjects=merge.subjects.filter(c=>!custom.has(c));
    const lessons:GroupMerge[]=subjects.length ? [{...merge,layouts:undefined,subjects,subjectOnly:undefined}] : [];
    for(const layout of merge.layouts) layout.sets.forEach((set,i)=>lessons.push({
        ...set,name:merge.name+' · '+layout.subject+' '+(i+1),subjects:[layout.subject],subjectOnly:true,
    }));
    return lessons;
}

export function teachingMerges(data:SetupData) {
    return (data.groupMerges??[]).flatMap(mergeLessons);
}

// Each original class links its elective options. A subject merge can connect
// several classes, so all connected lessons must occupy the same weekly slots.
export function splitElectiveBlocks(data:SetupData) {
    type Block={elective:ElectiveGroup; keys:string[]; members:string[]};
    const result=new Map<string,Block>();
    const merges=teachingMerges(data);
    const participating=new Set(data.groupMerges?.filter(m=>m.subjectOnly || m.layouts?.length).flatMap(m=>m.members));
    if(!participating.size || !data.electiveGroups?.length) return result;
    const owner=new Map<string,string>();
    const programmes=new Map(data.programmes.map(p=>[p.Code,p]));
    for(const m of merges) for(const subject of m.subjects)
        for(const id of m.members) owner.set(JSON.stringify([id,subject]),m.code);
    for(const g of data.groups) {
        if(!participating.has(g.Code)) continue;
        const offered=classSubjects(g,programmes.get(g.Programme));
        for(const elective of new Set(classElectives(data,offered).values())) {
            const keys=elective.options.map(({code})=>JSON.stringify([owner.get(JSON.stringify([g.Code,code]))??g.Code,code]));
            const connected=new Set(keys.map(key=>result.get(key)).filter((b):b is Block=>!!b));
            if(!connected.size && !elective.options.some(o=>owner.has(JSON.stringify([g.Code,o.code])))) continue;
            if(new Set(keys.map(key=>JSON.parse(key)[0])).size===1) continue;
            const block={elective,keys:[...new Set([...connected].flatMap(b=>b.keys).concat(keys))],
                members:[...connected].flatMap(b=>b.members).concat(g.Code)};
            for(const key of block.keys) result.set(key,block);
        }
    }
    return result;
}

// Merged classes exist only in teaching views. Projections and enrolment still use the original classes.
export function teachingGroups(data:SetupData):SetupRow[] {
    if (!data.groupMerges?.length) return data.groups;
    const originals=new Map(data.groups.map(g=>[g.Code,g]));
    const merged=teachingMerges(data).flatMap(m=>{
        const first=originals.get(m.members[0]);
        if(!first) return [];
        const capacity=m.members.reduce((sum,c)=>sum+Number(originals.get(c)?.Learners||0),0);
        return [{Code:m.code,Name:'Merged · '+m.name,
            Programme:first.Programme,Mode:first.Mode,Learners:String(capacity),Subjects:m.subjects.join(';')}];
    });
    return [...data.groups,...merged];
}

export function mergeCounts(data:SetupData,counts:Map<string,number>) {
    if(!data.groupMerges?.length) return counts;
    const result=new Map(counts);
    for(const m of teachingMerges(data)) if(m.members.every(c=>counts.has(c)))
        result.set(m.code,m.members.reduce((sum,c)=>sum+counts.get(c)!,0));
    return result;
}

// Split each original class before adding learners so rounding and per-class manual counts stay intact.
export function mergeBreakdown(data:SetupData,counts:ReadonlyMap<string,number>,blocks=splitElectiveBlocks(data)) {
    const result=new Map<string,Map<string,Map<string,number>>>();
    for(const m of teachingMerges(data)) {
        const options=classElectives(data,m.subjects);
        const subjects=new Map<string,Map<string,number>>();
        for(const code of m.subjects) {
            const elective=blocks.get(JSON.stringify([m.code,code]))?.elective??options.get(code);
            const loads=new Map<string,number>();
            for(const member of m.members) {
                const count=counts.get(member);
                if(count===undefined && !(elective && manualSplit(elective))) continue;
                loads.set(member,elective ? electiveCounts(elective,count??0).get(code)! : count!);
            }
            if(loads.size===m.members.length) subjects.set(code,loads);
        }
        result.set(m.code,subjects);
    }
    return result;
}

export function mergeIssues(data:SetupData) {
    const issues:string[]=[];
    const groups=new Map(data.groups.map(g=>[g.Code,g]));
    const programmes=new Map(data.programmes.map(p=>[p.Code,p]));
    const used=new Set<string>();
    const ids=new Set(groups.keys());
    const names=new Set<string>();
    const assigned=new Set(data.allocations.map(a=>JSON.stringify([a.Class,a.Subject])));
    for(const m of data.groupMerges??[]) {
        if(!mergeSchema.safeParse(m).success || (m.subjectOnly && m.subjects.length!==1) || new Set(m.members).size!==m.members.length ||
            new Set(m.subjects).size!==m.subjects.length || ids.has(m.code) || names.has(m.name.trim().toLowerCase())) {
            issues.push('Choose a unique merge name, at least two different groups and a shared subject.');
            continue;
        }
        ids.add(m.code);
        names.add(m.name.trim().toLowerCase());
        const layouts=new Map(m.layouts?.map(l=>[l.subject,l]));
        if(m.layouts?.length) {
            if(m.subjectOnly || layouts.size!==m.layouts.length || !mergeLessons(m).length)
                issues.push('Choose at least one valid class combination for '+m.name+'.');
            for(const layout of m.layouts) {
                const members=layout.sets.flatMap(set=>set.members);
                if(!m.subjects.includes(layout.subject) || members.some(id=>!m.members.includes(id)) ||
                    new Set(members).size!==members.length) issues.push('Check the classes for '+layout.subject+' in '+m.name+'.');
                for(const set of layout.sets) {
                    if(ids.has(set.code)) issues.push('Duplicate lesson identifier in '+m.name+'.');
                    ids.add(set.code);
                }
            }
        }
        const first=groups.get(m.members[0]);
        for(const member of m.members) {
            const g=groups.get(member);
            if(!first || !g || !g.Programme || g.Programme!==first.Programme || g.Mode!==first.Mode) {
                issues.push(m.name+' needs groups from the same programme and delivery mode.');
                break;
            }
            const offered=classSubjects(g,programmes.get(g.Programme));
            const electives=classElectives(data,offered);
            for(const subject of m.subjects) {
                const key=JSON.stringify([member,subject]);
                if(!offered.includes(subject)) issues.push(g.Name+' does not offer '+subject+'.');
                const layout=layouts.get(subject);
                if(layout && !layout.sets.some(set=>set.members.includes(member))) continue;
                if(used.has(key)) issues.push(g.Name+' already has a merge for '+subject+'.');
                if(assigned.has(key)) issues.push('Unassign '+subject+' from '+g.Name+' before merging.');
                if(!m.subjectOnly && electives.get(subject)?.options.some(o=>!m.subjects.includes(o.code)))
                    issues.push('Include every option from '+electives.get(subject)!.name+' to keep paired lessons together.');
                used.add(key);
            }
        }
    }
    return issues;
}

export function electiveIssues(data:SetupData, counts?:ReadonlyMap<string,number>) {
    const errors:string[]=[];
    const subjects=new Map(data.subjects.map(s=>[s.CourseCode,periodLimits(s.Periods)]));
    const used=new Set<string>();
    const names=new Set<string>();
    for(const group of data.electiveGroups??[]) {
        const name=group.name.trim().toLowerCase();
        const manual=manualSplit(group);
        if(!electiveSchema.safeParse(group).success || group.options.some(o=>manual ? !o.count || o.percent!==undefined : !o.percent))
            errors.push('Enter a group name and at least two positive splits. Use whole learner counts or percentages with up to two decimals.');
        else if(!manual && splitTotal(group)>100)
            errors.push('The split for '+group.name+' exceeds 100%.');
        if(names.has(name)) errors.push('Choose a unique elective group name.');
        names.add(name);
        for(const {code} of group.options) {
            if(!subjects.has(code)) errors.push('Remove the missing subject from '+group.name+' or restore '+code+'.');
            if(used.has(code)) errors.push(code+' can only belong to one elective group.');
            used.add(code);
        }
    }
    if(errors.length || !used.size) return errors;
    const programmes=new Map(data.programmes.map(p=>[p.Code,p]));
    const assigned=new Map<string,Set<string>>();
    for(const a of data.allocations) {
        const key=JSON.stringify([a.Class,a.Subject]);
        if(!assigned.has(key)) assigned.set(key,new Set());
        assigned.get(key)!.add(a.Teacher);
    }
    for(const block of new Set(splitElectiveBlocks(data).values())) {
        const teachers=block.keys.flatMap(key=>[...(assigned.get(key)??[])]);
        if(new Set(teachers).size!==teachers.length)
            errors.push(block.elective.name+' needs different teachers for simultaneous classes.');
    }
    for(const row of teachingGroups(data)) {
        const codes=allocationSubjects(row,programmes.get(row.Programme),subjects);
        for(const group of new Set(classElectives(data,codes).values())) {
            const limit=counts?.get(row.Code) ?? Number(row.Learners || Infinity);
            if(manualSplit(group) && splitTotal(group)>limit)
                errors.push(group.name+' · '+row.Name+' has room for '+limit+' learners. Reduce the split of '+splitTotal(group)+'.');
            const periods=group.options.map(o=>subjects.get(o.code)?.get(row.Mode)??0);
            if(!periods.some(Boolean)) continue;
            if(new Set(periods).size>1) errors.push(group.name+' · '+row.Name+' needs matching '+row.Mode+' periods ('+periods.join(' / ')+').');
            const teachers=group.options.flatMap(o=>[...(assigned.get(JSON.stringify([row.Code,o.code]))??[])]);
            if(new Set(teachers).size!==teachers.length) errors.push(group.name+' · '+row.Name+' needs different teachers for simultaneous subjects.');
        }
    }
    return errors;
}

export function checkSetup(data: SetupData, requireRecords: boolean, report?: SetupIssueReporter) {
    const year = configuredSetupYear(data);
    const issues = Object.fromEntries(collectionNames.map(name => [name, []])) as unknown as Record<CollectionName, string[]>;
    function addIssue(name: CollectionName, row: SetupRow, fields: string[], message: string, values?: Record<string, string[]>) {
        issues[name].push(message);
        report?.(name, row, fields, message, values);
    }
    const lookup = (name: CollectionName, key: string) => new Map(data[name].map(row => [row[key], row]));
    const years = lookup('years', 'Year');
    const curricula = lookup('curricula', 'CurriculumName');
    const curriculumIds = lookup('curricula', 'ID');
    const grades = lookup('grades', 'Grade');
    const modes = lookup('modes', 'Mode');
    const programmes = lookup('programmes', 'Code');
    const subjects = lookup('subjects', 'CourseCode');
    const groups = lookup('groups', 'Code');
    const teaching=new Map(teachingGroups(data).map(g=>[g.Code,g]));
    const positions = lookup('positions', 'Code');
    const teachers = lookup('teachers', 'Code');
    const phases = lookup('phases', 'Code');
    function checkEntries(name: CollectionName, row: SetupRow, message: string, entries: Record<string, string[]>) {
        const fields = Object.keys(entries).filter(field => entries[field].length);
        if (fields.length) addIssue(name, row, fields, message, entries);
    }
    const positionParents = new Map(data.positions.map(position => [position.Code, position.Manager]));

    const requiredFields: Record<CollectionName, string[]> = {
        years: ['Year'], curricula: ['ID', 'CurriculumName'], grades: ['Grade'], modes: ['Mode'],
        programmes: ['Code', 'ProgramName', 'AcademicYear', 'Curriculum'],
        subjects: ['CourseCode', 'CourseSubjectName'],
        departments: ['Code', 'Name'], groups: ['Code', 'Name', 'Mode', 'Learners'],
        positions: ['Code', 'Name'], teachers: ['Code', 'Name', 'Position'],
        phases: ['Code', 'Name'], allocations: ['Class', 'Subject', 'Teacher'],
    };
    for (const name of collectionNames) {
        const keys = new Set<string>();
        const fields = setupCollections[name].fields as Record<string, string>;
        for (const row of data[name] ?? []) {
            const key = name === 'allocations' ? JSON.stringify([row.Class, row.Subject, row.Teacher]) : row[setupCollections[name].primary];
            const displayKey=name==='groups' ? row.Name : name==='allocations'
                ? (teaching.get(row.Class)?.Name ?? 'unknown group')+' / '+row.Subject : key;
            const missing = requiredFields[name].filter(field => !row[field]?.trim());
            const unknown = Object.keys(row).filter(field =>
                !Object.hasOwn(fields, field) && !(name === 'curricula' && field === 'ColourKey'));
            if (missing.length || unknown.length) {
                addIssue(name, row, [...missing, ...unknown], `Check the fields for ${displayKey || 'the new row'}.`);
            }
            if (keys.has(key)) issues[name].push(`Duplicate entry for ${displayKey}.`);
            keys.add(key);
        }
        if (requireRecords && name !== 'allocations' && name !== 'departments' && data[name].length === 0) issues[name].push('Add at least one entry.');
    }
    if (curricula.size !== data.curricula.length) issues.curricula.push('Curriculum names must be unique.');
    if (data.programmes.length > 1000) issues.programmes.push('Keep the setup to 1,000 programmes or fewer.');
    const ruleIds = new Set<string>();
    for (const rule of data.programmeRules ?? []) {
        const curriculum = curriculumIds.get(rule.curriculumId);
        if (!curriculum || ruleIds.has(rule.curriculumId)) {
            issues.curricula.push(`Check the programme rules for ${rule.curriculumId}.`);
            continue;
        }
        ruleIds.add(rule.curriculumId);
        const ruleGrades = new Set<string>();
        for (const { grade, modes: allowed } of rule.grades) {
            if (!grades.has(grade) || ruleGrades.has(grade) ||
                allowed.some(mode => !modes.has(mode)) || new Set(allowed).size !== allowed.length) {
                issues.curricula.push(`Check the grades and delivery modes in the programme rules for ${curriculum.CurriculumName}.`);
            }
            if (requireRecords && !allowed.length) {
                issues.curricula.push(`Confirm delivery modes for ${curriculum.CurriculumName} · ${grade} in Programme Rules.`);
            }
            ruleGrades.add(grade);
        }
    }
    if (requireRecords && !years.has(year)) issues.years.push(`Add ${year} to the academic years.`);
    if (requireRecords && !data.programmes.some(programme => programme.AcademicYear === configuredSetupYear(data) && programme.Grade && programmeModes(data, programme)?.length !== 0)) {
        issues.programmes.push(`Add at least one programme for ${year}.`);
    }
    const subjectPeriods = new Map(data.subjects.map(row => [row.CourseCode, periodLimits(row.Periods)]));
    const programmesWithScheduledSubjects = new Set<string>();
    const managedTuples = new Set<string>();
    for (const row of data.programmes) {
        if (programmeModes(data, row) !== undefined) {
            const key = JSON.stringify([row.AcademicYear, row.Curriculum, row.Grade]);
            if (managedTuples.has(key)) addIssue('programmes', row, ['AcademicYear', 'Curriculum', 'Grade'], `There is more than one programme for ${row.Curriculum} / ${row.Grade}.`);
            managedTuples.add(key);
        }
        const invalidFields = [];
        if (!years.has(row.AcademicYear)) invalidFields.push('AcademicYear');
        if (!curricula.has(row.Curriculum)) invalidFields.push('Curriculum');
        if (row.Grade && !grades.has(row.Grade)) invalidFields.push('Grade');
        if (invalidFields.length) addIssue('programmes', row, invalidFields, `Check the year, curriculum, and grade for ${row.Code}.`);
        if (requireRecords && !row.Grade) issues.programmes.push(`Assign a grade to programme ${row.Code}.`);
        const codes = splitValues(row.SubjectCodes);
        const offered = programmeModes(data, row)?.length !== 0;
        if (requireRecords && offered) {
            const missing = codes.filter(code => !subjects.has(code));
            if (missing.length) issues.subjects.push(`Add or correct the subjects for programme ${row.Code}: ${missing.join(', ')}.`);
        }
        if (requireRecords && offered && row.AcademicYear === year && !codes.length) {
            issues.subjects.push(`Link at least one subject to programme ${row.Code}.`);
        }
    }
    for (const row of data.subjects) {
        checkEntries('subjects', row, `Check the curricula and grades for ${row.CourseCode}.`, {
            Curricula: splitValues(row.Curricula).filter(name => !curricula.has(name)),
            Grades: splitValues(row.Grades).filter(grade => !grades.has(grade)),
        });
    }
    const subjectPeriodModes = requireRecords ? new Set(modes.keys()) : undefined;
    for (const row of data.subjects) {
        checkEntries('subjects', row, `Check the weekly periods and delivery modes for ${row.CourseCode}.`, {
            Periods: invalidPeriodEntries(row.Periods, subjectPeriodModes),
        });
    }
    for (const row of data.groups) {
        const programme = programmes.get(row.Programme);
        if (requireRecords && !row.Programme) issues.groups.push(`Choose a programme for ${row.Name || 'unnamed group'}.`);
        const invalidFields = [];
        if (row.Programme && programme?.AcademicYear !== year) invalidFields.push('Programme');
        if (!modes.has(row.Mode)) invalidFields.push('Mode');
        if (!/^\d{1,5}$/.test(row.Learners)) invalidFields.push('Learners');
        if (invalidFields.length) addIssue('groups', row, invalidFields, `Check the programme, mode, and learner count for ${row.Name}.`);
        if (!programmeAllowsMode(data, programme, row.Mode)) {
            addIssue('groups', row, ['Mode'], `${row.Name || 'unnamed group'} uses ${row.Mode || 'a delivery mode'} outside the rules for ${row.Programme}. Update the programme rules or change the class first.`);
        }
        const courses = classSubjects(row, programme);
        checkEntries('groups', row, `Check the subjects for ${row.Name}.`, { Subjects: courses.filter(code => !subjects.has(code)) });
        if (requireRecords && !courses.length) issues.groups.push(`Link subjects to ${row.Name}.`);
        if (requireRecords) {
            const scheduled = scheduledGroupSubjects(row, programme, subjectPeriods);
            if (scheduled.length) programmesWithScheduledSubjects.add(row.Programme);
        }
    }
    const departments = new Map((data.departments ?? []).map(row => [row.Code, row]));
    const subjectDepartments = new Set<string>();
    for (const row of departments.values()) {
        for (const code of new Set(splitValues(row.Subjects))) {
            if (!subjects.has(code)) addIssue('departments', row, ['Subjects'], `Choose an existing subject for ${row.Name}: ${code}.`, { Subjects: [code] });
            if (subjectDepartments.has(code)) addIssue('departments', row, ['Subjects'], `Assign ${code} to one department.`, { Subjects: [code] });
            subjectDepartments.add(code);
        }
    }
    const departmentHeads = new Set<string>();
    for (const row of data.positions) {
        if (row.CanHeadPhase && row.CanHeadPhase !== 'Yes') addIssue('positions', row, ['CanHeadPhase'], 'Use Yes or leave the phase-head permission blank.');
        if (row.CanHeadDepartment && row.CanHeadDepartment !== 'Yes') addIssue('positions', row, ['CanHeadDepartment'], 'Use Yes or leave the department-head permission blank.');
        if (!validReportingLine(positionParents, row.Code, row.Manager)) addIssue('positions', row, ['Manager'], `Check the reporting line for ${row.Code}.`);
    }
    for (const row of data.teachers) {
        if (!positions.has(row.Position)) addIssue('teachers', row, ['Position'], `Choose a position for ${row.Code}.`);
        checkEntries('teachers', row, `Check the subject departments for ${row.Code}.`, {
            Departments: splitValues(row.Departments).filter(code => !departments.has(code)),
        });
        for (const code of new Set(splitValues(row.HeadDepartments))) {
            if (positions.get(row.Position)?.CanHeadDepartment !== 'Yes') {
                addIssue('teachers', row, ['Position', 'HeadDepartments'], `The position for ${row.Code} cannot head subject departments.`);
                break;
            }
            if (!departments.has(code)) addIssue('teachers', row, ['HeadDepartments'], `Choose an existing department for ${row.Code}: ${code}.`, { HeadDepartments: [code] });
            if (departmentHeads.has(code)) addIssue('teachers', row, ['HeadDepartments'], `Choose one head for department ${code}.`, { HeadDepartments: [code] });
            departmentHeads.add(code);
        }
        if (row.Email && !validTeacherEmail(row.Email)) {
            addIssue('teachers', row, ['Email'], `Enter a valid email address for ${row.Code}.`);
        }
        checkEntries('teachers', row, `Check the phase and programme links for ${row.Code}.`, {
            Phases: splitValues(row.Phases).filter(code => !phases.has(code)),
            Programmes: teacherProgrammeCodes(row, data).filter(code => !programmes.has(code)),
        });
        checkEntries('teachers', row, `Check the teaching subjects for ${row.Code}.`, {
            TeachingSubjects: splitValues(row.TeachingSubjects).filter(code => !subjects.has(code)),
        });
        for (const field of ['DateOfBirth', 'JoinDate']) {
            const value = row[field];
            if (!value) continue;
            if (!academicDate(value)) {
                const label = setupCollections.teachers.fields[field].toLowerCase();
                addIssue('teachers', row, [field], `Enter a valid ${label} for ${row.Code} in YYYY-MM-DD format.`);
            } else if (field === 'DateOfBirth' && teacherAge(value) === undefined) {
                addIssue('teachers', row, [field], `Date of birth for ${row.Code} cannot be in the future.`);
            }
        }
        if (teacherLearnerLimit(row.MaxLearners) === undefined) {
            addIssue('teachers', row, ['MaxLearners'], `Choose a valid learner capacity range for ${row.Code}.`);
        }
        checkEntries('teachers', row, `Check the period limits for ${row.Code}.`, { MaxPeriods: invalidPeriodEntries(row.MaxPeriods) });
    }
    for (const [code, team] of subjectTeams(data)) {
        if (team.leads.length > 1) issues.teachers.push(`Choose one subject team leader for ${code}.`);
    }
    if (requireRecords) {
        const linkedProgrammes = new Set(data.teachers.filter(isTeacherAvailable).flatMap(row => teacherProgrammeCodes(row, data)));
        for (const code of programmesWithScheduledSubjects) {
            if (programmes.has(code) && !linkedProgrammes.has(code)) issues.teachers.push(`Link an available teacher to programme ${code}.`);
        }
    }
    const phaseHeadCodes = new Set(phaseHeadTeachers(data).map(row => row.Code));
    for (const row of data.phases) {
        const selectedProgrammes = splitValues(row.Programmes);
        const selectedCurricula = splitValues(row.Curricula);
        if (requireRecords && !selectedProgrammes.length && (selectedCurricula.length || !splitValues(row.Grades).length)) {
            issues.phases.push(`Assign programmes to phase ${row.Code}.`);
        }
        checkEntries('phases', row, `Check the grades and programmes for ${row.Code}.`, {
            Grades: splitValues(row.Grades).filter(grade => !grades.has(grade)),
            Programmes: selectedProgrammes.filter(code => !programmes.has(code)),
        });
        checkEntries('phases', row, `Check the curricula for ${row.Code}.`, {
            Curricula: selectedCurricula.filter(name => !curricula.has(name)),
            Programmes: selectedCurricula.length ? selectedProgrammes.filter(code =>
                !selectedCurricula.includes(programmes.get(code)?.Curriculum ?? '')) : [],
        });
        if (row.Lead && !teachers.has(row.Lead)) issues.teachers.push(`Check the Phase Head for ${row.Name || row.Code}.`);
        else if (requireRecords && !phaseHeadCodes.has(row.Lead)) issues.teachers.push(`Choose an available Phase Head for ${row.Name || row.Code}.`);
    }
    if (requireRecords) {
        for (const code of new Set(data.groups.map(group => group.Programme))) {
            const programme = programmes.get(code);
            if (programme && !data.phases.some(phase => phaseIncludesProgramme(phase, programme))) issues.phases.push(`Assign programme ${code} to a phase.`);
        }
    }
    issues.groups.push(...mergeIssues(data));
    for (const row of data.allocations) {
        const group = teaching.get(row.Class);
        const teacher = teachers.get(row.Teacher);
        const invalidFields = [];
        if (!teacher) invalidFields.push('Teacher');
        if (!classSubjects(group, programmes.get(group?.Programme ?? '')).includes(row.Subject)) invalidFields.push(group ? 'Subject' : 'Class');
        if (invalidFields.length) {
            addIssue('allocations', row, invalidFields, `Check the class, subject, and teacher for ${group?.Name ?? 'unknown group'} / ${row.Subject}.`);
        }
    }
    issues.subjects.push(...electiveIssues(data));
    return issues;
}
