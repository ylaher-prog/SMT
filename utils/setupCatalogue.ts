import { z } from 'zod';
import { configuredSetupYear, emptySetup, initialSetup2027, normalizeAcademicSetup, setupYear, type Setup2027, type SetupData } from './academicSetup2027';

export const defaultSetupId = '2027';
export const catalogueStorageKey = 'academic-setup-catalogue';
export const localCatalogueKey = 'smt.academic-setups.v1';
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

export const catalogueChangeSchema = z.discriminatedUnion('action', [
    z.object({ action: z.literal('create'), name: z.string().trim().min(1).max(120), calendar, copyFrom: id.optional() }),
    z.object({ action: z.literal('calendar'), id, calendar }),
    z.object({ action: z.literal('activate'), id }),
]);
export type CatalogueChange = z.infer<typeof catalogueChangeSchema>;
export type SetupCalendar = z.infer<typeof calendar>;
export type SetupMetadata = SetupCalendar & { id: string; name: string };
export interface SetupCatalogue { activeId: string; setups: SetupMetadata[] }

export const initialCatalogue: SetupCatalogue = {
    activeId: defaultSetupId,
    setups: [{ id: defaultSetupId, name: setupYear, startDate: '2027-01-01', endDate: '2027-12-31', terms: [] }],
};

export function changeCatalogue(catalogue: SetupCatalogue, change: CatalogueChange) {
    if (change.action === 'create') {
        if (catalogue.setups.some(setup => setup.name.toLowerCase() === change.name.toLowerCase())) throw new Error('Choose a unique academic setup name.');
        if (catalogue.setups.length >= 50) throw new Error('The school already has 50 academic setups.');
        if (change.copyFrom && !catalogue.setups.some(setup => setup.id === change.copyFrom)) throw new Error('Choose a saved academic setup to copy.');
        const created = { id: crypto.randomUUID(), name: change.name, ...change.calendar };
        return { catalogue: { ...catalogue, setups: [...catalogue.setups, created] }, created };
    }
    if (!catalogue.setups.some(setup => setup.id === change.id)) throw new Error('That academic setup could not be found.');
    if (change.action === 'activate') return { catalogue: { ...catalogue, activeId: change.id } };
    return { catalogue: { ...catalogue, setups: catalogue.setups.map(setup => setup.id === change.id ? { ...setup, ...change.calendar } : setup) } };
}

export function createSetupRecord(name: string, source?: Setup2027): Setup2027 {
    const data = source ? normalizeAcademicSetup(source).data : emptySetup;
    const year = configuredSetupYear(data);
    return {
        version: 0, completedAt: null, audit: [],
        data: {
            ...data, academicYear: name,
            years: [...data.years.filter(entry => entry.Year !== year && entry.Year !== name), { Year: name }],
            programmes: data.programmes.map(programme => programme.AcademicYear === year ? { ...programme, AcademicYear: name } : programme),
        },
    };
}

export function readLocalCatalogue(): SetupCatalogue {
    const value = localStorage.getItem(localCatalogueKey);
    return value ? JSON.parse(value) : initialCatalogue;
}

export function readLocalSetup(metadata: SetupMetadata): Setup2027 {
    const value = localStorage.getItem(localSetupKey(metadata.id));
    return value ? normalizeAcademicSetup(JSON.parse(value)) : metadata.id === defaultSetupId ? initialSetup2027 : createSetupRecord(metadata.name);
}

export interface ActiveSetup { metadata: SetupMetadata; data?: SetupData }

export function sharedActiveSetup(metadata: SetupMetadata, record: Setup2027, showEmpty = false): ActiveSetup {
    if (!showEmpty && metadata.id === defaultSetupId && !record.version) return { metadata };
    const data = normalizeAcademicSetup(record).data;
    return {
        metadata,
        data: {
            ...data,
            teachers: data.teachers.map(row => ({
                Code: row.Code, Name: row.Name, Position: row.Position, Status: row.Status,
                Phases: row.Phases, TeachingSubjects: row.TeachingSubjects, HeadDepartments: row.HeadDepartments,
                MaxLearners: row.MaxLearners, MaxPeriods: row.MaxPeriods,
            })),
        },
    };
}
