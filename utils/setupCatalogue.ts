import { z } from 'zod';
import { subjectTypeOptions, configuredSetupYear, emptySetup, initialSetup2027, normalizeAcademicSetup, setupYear, splitValues, type CollectionName, type Setup2027, type SetupData } from './academicSetup2027';

export const defaultSetupId = '2027';
export const catalogueStorageKey = 'academic-setup-catalogue';
export const localCatalogueKey = 'smt.academic-setups.v1';
export const academicAllocationsChanged = 'smt:allocations-changed';
export const academicSetupChanged = 'smt:academic-setup-changed';
export const setupStorageKey = (id: string) => id === defaultSetupId ? 'academic-setup-2027' : `academic-setup:${id}`;
export const localSetupKey = (id: string) => id === defaultSetupId ? 'smt.setup-2027.v1' : `smt.academic-setup:${id}`;

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Enter a valid calendar date.');

const id = z.string().regex(/^(?:2027|[0-9a-f-]{36})$/);
const calendar = z.object({
    startDate: date,
    endDate: date,
    terms: z.array(z.object({ name: z.string().trim().min(1).max(80), startDate: date, endDate: date })).max(24),
}).superRefine((value, ctx) => {
    function issue(message: string) { ctx.addIssue({ code: 'custom', message }); }
    if (value.startDate > value.endDate) issue('The setup end date must be on or after its start date.');
    const terms = [...value.terms].sort((left, right) => left.startDate.localeCompare(right.startDate));
    if (new Set(terms.map(term => term.name.toLowerCase())).size !== terms.length) issue('Give each term a unique name.');
    for (const [index, term] of terms.entries()) {
        if (term.startDate > term.endDate || term.startDate < value.startDate || term.endDate > value.endDate) {
            issue(`Keep ${term.name} within the setup date range, with its start on or before its end.`);
        }
        if (index && terms[index - 1].endDate >= term.startDate) issue(`${term.name} overlaps another term.`);
    }
});

export const copySectionKeys = ['base', 'programmes', 'subjects', 'departments', 'groups', 'positions', 'phases', 'teachers', 'allocations'] as const;
export type CopySection = typeof copySectionKeys[number];
export const copySectionLabels: Record<CopySection, string> = {
    base: 'Base items', programmes: 'Programmes', subjects: 'Subjects', departments: 'Subject departments',
    groups: 'Groups', positions: 'Hierarchy', phases: 'Phases', teachers: 'Teachers', allocations: 'Allocations',
};
const copyDependencies: Record<CopySection, CopySection[]> = {
    base: [], programmes: ['base'], subjects: ['base'], departments: [],
    groups: ['programmes'], positions: [], phases: ['base'], teachers: ['base', 'positions'],
    allocations: ['groups', 'subjects', 'teachers'],
};

export function resolveCopySections(sections: CopySection[]) {
    const resolved = new Set<CopySection>();
    function include(section: CopySection) {
        if (resolved.has(section)) return;
        resolved.add(section);
        copyDependencies[section].forEach(include);
    }
    sections.forEach(include);
    return [...resolved];
}

export function toggleCopySection(sections: CopySection[], section: CopySection, checked: boolean) {
    if (checked) return resolveCopySections([...sections, section]);
    return sections.filter(candidate => !resolveCopySections([candidate]).includes(section));
}

export const catalogueChangeSchema = z.discriminatedUnion('action', [
    z.object({ action: z.literal('create'), name: z.string().trim().min(1).max(120), calendar, copyFrom: id.optional(), copySections: z.array(z.enum(copySectionKeys)).max(copySectionKeys.length).optional() }),
    z.object({ action: z.literal('calendar'), id, calendar }),
    z.object({ action: z.literal('activate'), id }),
    z.object({ action: z.literal('rename'), id, name: z.string().trim().min(1).max(120) }),
    z.object({ action: z.literal('delete'), id, confirmation: z.string().trim().min(1).max(120), reviewed: z.string().min(1).max(8192) }),
]);
export type CatalogueChange = z.infer<typeof catalogueChangeSchema>;
export type SetupCalendar = z.infer<typeof calendar>;
export type SetupMetadata = SetupCalendar & { id: string; name: string; academicYear?: string };
export interface SetupCatalogue { activeId: string; setups: SetupMetadata[]; deletedNames?: string[] }

export const initialCatalogue: SetupCatalogue = {
    activeId: defaultSetupId,
    setups: [{ id: defaultSetupId, name: setupYear, startDate: '2027-01-01', endDate: '2027-12-31', terms: [] }],
};

export const academicYearForSetup = (setup: SetupMetadata) => setup.academicYear ?? setup.name;

function requireAvailableName(catalogue: SetupCatalogue, name: string, exceptId?: string) {
    const existing = catalogue.setups.filter(setup => setup.id !== exceptId)
        .flatMap(setup => [setup.name, academicYearForSetup(setup)]);
    if ([...existing, ...(catalogue.deletedNames ?? [])].some(value => value.toLowerCase() === name.toLowerCase())) {
        throw new Error('Choose a name that has not been used for another setup.');
    }
}

export function changeCatalogue(catalogue: SetupCatalogue, change: CatalogueChange) {
    if (change.action === 'create') {
        requireAvailableName(catalogue, change.name);
        if (catalogue.setups.length >= 50) throw new Error('The school already has 50 academic setups.');
        if (change.copyFrom && !catalogue.setups.some(setup => setup.id === change.copyFrom)) throw new Error('Choose a saved academic setup to copy.');
        const created = { id: crypto.randomUUID(), name: change.name, ...change.calendar };
        return { catalogue: { ...catalogue, setups: [...catalogue.setups, created] }, created };
    }
    const setup = catalogue.setups.find(entry => entry.id === change.id);
    if (!setup) throw new Error('That academic setup could not be found.');
    if (change.action === 'delete') {
        if (catalogue.activeId === setup.id) throw new Error('Make another academic setup active before deleting this one.');
        if (change.confirmation !== setup.name) throw new Error('Type the setup name exactly to confirm deletion.');
        return { catalogue: { ...catalogue, setups: catalogue.setups.filter(entry => entry.id !== setup.id),
            deletedNames: [...new Set([...(catalogue.deletedNames ?? []), setup.name, academicYearForSetup(setup)])] } };
    }
    if (change.action === 'activate') return { catalogue: { ...catalogue, activeId: change.id } };
    if (change.action === 'rename') {
        requireAvailableName(catalogue, change.name, setup.id);
        return { catalogue: { ...catalogue, setups: catalogue.setups.map(entry => entry.id === setup.id
            ? { ...entry, name: change.name, academicYear: academicYearForSetup(entry) }
            : entry) } };
    }
    return { catalogue: { ...catalogue, setups: catalogue.setups.map(setup => setup.id === change.id ? { ...setup, ...change.calendar } : setup) } };
}

export function createSetupRecord(name: string, source?: Setup2027, sections?: CopySection[]): Setup2027 {
    const data = source ? normalizeAcademicSetup(source).data : emptySetup;
    const year = configuredSetupYear(data);
    const selected = new Set(resolveCopySections(sections ?? [...copySectionKeys]));
    const copy = (section: CopySection) => selected.has(section);
    const copySubjects = copy('subjects');
    return {
        version: 0, completedAt: null, audit: [],
        data: {
            ...emptySetup,
            academicYear: name,
            years: [...(copy('base') ? data.years.filter(entry => entry.Year !== year && entry.Year !== name) : []), { Year: name }],
            curricula: copy('base') ? data.curricula : [],
            grades: copy('base') ? data.grades : [],
            subjectTypes: copy('base') || copySubjects ? subjectTypeOptions(data) : undefined,
            modes: copy('base') ? data.modes : [],
            programmeRules: copy('programmes') ? data.programmeRules : undefined,
            programmes: copy('programmes') ? data.programmes.map(programme => ({
                ...programme, AcademicYear: programme.AcademicYear === year ? name : programme.AcademicYear,
                ...(copySubjects ? {} : { SubjectCodes: '', SubjectNames: '' }),
            })) : [],
            electiveGroups: copySubjects ? data.electiveGroups : undefined,
            subjects: copySubjects ? data.subjects : [],
            departments: copy('departments') ? data.departments.map(row => copySubjects ? row : { ...row, Subjects: '' }) : [],
            groupMerges: copy('groups') && copySubjects ? data.groupMerges : undefined,
            groups: copy('groups') ? data.groups.map(row => copySubjects ? row : { ...row, Subjects: '' }) : [],
            positions: copy('positions') ? data.positions : [],
            phases: copy('phases') ? data.phases.map(row => ({
                ...row, ...(copy('teachers') ? {} : { Lead: '' }), ...(copy('programmes') ? {} : { Programmes: '' }),
            })) : [],
            teachers: copy('teachers') ? data.teachers.map(row => ({
                ...row, ...(copy('phases') ? {} : { Phases: '' }), ...(copy('programmes') ? {} : { Programmes: '' }),
                ...(copySubjects ? {} : { TeachingSubjects: '', LeadSubjects: '' }),
                ...(copy('departments') ? {} : { HeadDepartments: '', Departments: '' }),
            })) : [],
            allocations: copy('allocations') ? data.allocations : [],
        },
    };
}

const deletionSections: [CollectionName, string, string][] = [
    ['years', 'Academic years', 'Programme year links'],
    ['curricula', 'Curricula', 'Curriculum links to programme rules, subjects and phases'],
    ['grades', 'Grades', 'Grade links to programmes, subjects and phases'],
    ['modes', 'Delivery modes', 'Mode links to programmes, groups and period limits'],
    ['programmes', 'Programmes', 'Programme links to subjects, groups and phases'],
    ['subjects', 'Subjects', 'Weekly periods and subject links to departments and staff'],
    ['departments', 'Subject departments', 'Department memberships and heads'],
    ['groups', 'Groups', 'Group memberships and learner counts'],
    ['positions', 'Hierarchy positions', 'Reporting lines and department head eligibility'],
    ['phases', 'Phases', 'Phase membership and Phase Head assignments'],
    ['teachers', 'Teachers', 'Setup staff details, workload limits and teaching assignments'],
    ['allocations', 'Allocations', 'Teacher assignments to groups and subjects'],
];

export function setupDeletionImpact(setup: SetupMetadata, record: Setup2027, activeId: string) {
    const { data, version, audit, completedAt } = normalizeAcademicSetup(record);
    return {
        setup, active: setup.id === activeId,
        reviewed: JSON.stringify([version, setup.name, setup.startDate, setup.endDate, setup.terms]),
        counts: [
            ...deletionSections.map(([key, label, links]) => ({ label, links, count: data[key].length })),
            { label: 'Programme rules', count: (data.programmeRules ?? []).reduce((count, rule) => count + rule.grades.length, 0),
                links: 'Curriculum, grade and delivery mode combinations' },
            { label: 'Learner projection inputs', count: data.projection ? data.projection.baseline.length + data.projection.assumptions.length : 0,
                links: 'Historic learner numbers, rollover and growth assumptions' },
            { label: 'Terms', count: setup.terms.length, links: 'Term names and date ranges' },
            { label: 'Audit entries', count: audit.length, links: 'Save and completion history' },
            { label: 'Subject memberships in departments', count: data.departments.reduce((count, row) => count + splitValues(row.Subjects).length, 0), links: '' },
            { label: 'Teacher department memberships', count: data.teachers.reduce((count, row) => count + splitValues(row.Departments).length, 0), links: '' },
            { label: 'Department head assignments', count: data.teachers.reduce((count, row) => count + splitValues(row.HeadDepartments).length, 0), links: '' },
            { label: 'Phase Head assignments', count: data.phases.filter(row => row.Lead).length, links: '' },
        ],
        completed: Boolean(completedAt),
    };
}

export type SetupDeletionImpact = ReturnType<typeof setupDeletionImpact>;

export function readLocalCatalogue(): SetupCatalogue {
    const value = localStorage.getItem(localCatalogueKey);
    return value ? JSON.parse(value) : initialCatalogue;
}

export function readLocalSetup(metadata: SetupMetadata): Setup2027 {
    const value = localStorage.getItem(localSetupKey(metadata.id));
    return value ? normalizeAcademicSetup(JSON.parse(value)) : metadata.id === defaultSetupId ? initialSetup2027 : createSetupRecord(academicYearForSetup(metadata));
}

export interface ActiveSetup { phaseHead?: boolean; metadata: SetupMetadata; version?: number; data?: SetupData }

export function sharedActiveSetup(metadata: SetupMetadata, record: Setup2027, showEmpty = false, includeEmail = false): ActiveSetup {
    if (!showEmpty && metadata.id === defaultSetupId && !record.version) return { metadata };
    const data = normalizeAcademicSetup(record).data;
    return {
        metadata, version: record.version,
        data: {
            ...data,
            teachers: data.teachers.map(row => ({
                Code: row.Code, Name: row.Name, Position: row.Position, Status: row.Status,
                ...(includeEmail ? {Email: row.Email ?? ''} : {}),
                Phases: row.Phases, Programmes: row.Programmes, TeachingSubjects: row.TeachingSubjects, HeadDepartments: row.HeadDepartments, Departments: row.Departments,
                MaxLearners: row.MaxLearners, MaxPeriods: row.MaxPeriods,
            })),
        },
    };
}
