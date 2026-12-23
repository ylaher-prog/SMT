import { importAiStudioSetup } from './aiStudioSetup2027';
import { periodLimits, setupCollections, type CollectionName, type SetupData, type SetupRow } from './academicSetup2027';
import { combinedSubjectPeriodRows, mergeSubjectPeriods, writeCsvRows } from './subjectPeriods2027';
import { readCsv } from './readCsv';

const nativeImports = {
    groups: 'Class Groups', positions: 'Hierarchy', teachers: 'Teachers', allocations: 'Allocations',
} as const;

export function isNativeImport(name: CollectionName): name is keyof typeof nativeImports {
    return Object.hasOwn(nativeImports, name);
}

export const nativeImportLabel = (name: CollectionName) => isNativeImport(name)
    ? `Import AI Studio ${nativeImports[name]} CSV` : undefined;

const subjectCsvFields = ['CourseCode', 'CourseSubjectName', 'Type', 'Curricula', 'Grades'];
const subjectHeaders = [...subjectCsvFields, 'Periods'];
const legacySubjectHeaders = [...subjectCsvFields, 'Mode', 'WeeklyPeriods', 'Team', 'TeamName', 'TeamLeader'];

export function writeSetupTableCsv(name: CollectionName, rows: SetupRow[]) {
    if (name === 'subjects') {
        return writeCsvRows([subjectHeaders, ...rows.map(row => [
            ...subjectCsvFields.map(field => row[field] ?? ''),
            [...periodLimits(row.Periods)].map(([mode, count]) => `${mode}:${count}`).join(';'),
        ])]);
    }
    const fields = Object.keys(setupCollections[name].fields);
    // Keep keys in the header so exported files can be imported again.
    return [fields.join(','), ...rows.map(row =>
        fields.map(field => `"${(row[field] ?? '').replace(/"/g, '""')}"`).join(','),
    )].join('\r\n');
}

export function importSetupTableCsv(name: CollectionName, csv: string, data: SetupData) {
    const [rawHeader, ...rows] = readCsv(csv);
    if (!rawHeader?.length) throw new Error('Choose a CSV with column headings.');
    const header = name === 'subjects' ? rawHeader.map(field =>
        legacySubjectHeaders.find(column => column.toLowerCase() === field.toLowerCase()) ?? field) : rawHeader;
    if (name === 'subjects' && (header.includes('Mode') || header.includes('WeeklyPeriods'))) {
        if (!['CourseCode', 'Mode', 'WeeklyPeriods'].every(field => header.includes(field)) ||
            new Set(header).size !== header.length || header.some(field => !legacySubjectHeaders.includes(field))) {
            throw new Error('Use the Subjects template with one Periods column. Older files need both Mode and WeeklyPeriods.');
        }
        const subjects = new Map(data.subjects.map(row => [row.CourseCode.toLowerCase(), row]));
        const seen = new Map<string, SetupRow>();
        const periodRows = rows.map((values, index) => {
            if (values.length !== header.length) throw new Error(`Row ${index + 2} has the wrong number of columns.`);
            const row = Object.fromEntries(header.map((field, i) => [field, values[i]]));
            if (!row.CourseCode) throw new Error(`Row ${index + 2} is missing a subject code.`);
            const key = row.CourseCode.toLowerCase();
            const previous = seen.get(key);
            const stored = subjects.get(key);
            const metadata = Object.fromEntries(subjectCsvFields.filter(field => field !== 'CourseCode' && row[field] !== undefined)
                .map(field => [field, row[field]]));
            if (previous && Object.keys(metadata).some(field => previous[field] && metadata[field] && previous[field] !== metadata[field])) {
                throw new Error(`Use the same subject details on every period row for ${row.CourseCode}.`);
            }
            const updated = {
                ...stored,
                ...Object.fromEntries(Object.entries(metadata).filter(([, value]) => value !== '')),
                CourseCode: stored?.CourseCode ?? row.CourseCode,
            };
            subjects.set(key, updated);
            seen.set(key, updated);
            return [updated.CourseCode, row.Mode, row.WeeklyPeriods];
        });
        const updated = mergeSubjectPeriods({ ...data, subjects: [...subjects.values()] }, periodRows);
        return { data: updated, count: seen.size, skipped: 0 };
    }
    const { fields, primary } = setupCollections[name];
    const allowed = new Map(Object.entries(fields).map(([key, label]) => [label.toLowerCase(), key]));
    for (const key of Object.keys(fields)) allowed.set(key.toLowerCase(), key);
    if (name === 'subjects') allowed.set('team', 'TeamName');
    const columns = header.map(value => allowed.get(value.toLowerCase()));
    const keyFields = name === 'allocations' ? ['Class', 'Subject', 'Teacher'] : [primary];
    if (isNativeImport(name) && (columns.some(key => !key) || keyFields.some(key => !columns.includes(key)))) {
        return importAiStudioSetup(name, csv, data);
    }
    if (columns.some(key => !key) || new Set(columns).size !== columns.length || keyFields.some(key => !columns.includes(key))) {
        throw new Error('Check the CSV headings against this table’s template.');
    }
    const keyOf = (row: SetupRow) => JSON.stringify(keyFields.map(field => row[field]?.trim().toLowerCase()));
    const current = new Map(data[name].map(row => [keyOf(row), row]));
    const updated = new Set<string>();
    const subjectPeriods: string[][] = [];
    for (let index = 0; index < rows.length; index++) {
        const values = rows[index];
        if (values.length !== columns.length) throw new Error(`Row ${index + 2} has the wrong number of columns.`);
        const row = Object.fromEntries(columns.map((key, fieldIndex) => [key!, values[fieldIndex]]));
        if (keyFields.some(field => !row[field]?.trim())) throw new Error(`Row ${index + 2} is missing its code.`);
        const key = keyOf(row);
        if (updated.has(key)) throw new Error(`Row ${index + 2} repeats a code or assignment from this file.`);
        const prior = current.get(key);
        if (name === 'subjects') {
            delete row.TeamName;
            delete row.TeamLeader;
            if (row.Periods !== undefined) subjectPeriods.push(...combinedSubjectPeriodRows(prior?.CourseCode ?? row.CourseCode, row.Periods));
        }
        // A case-insensitive match updates values while keeping any existing references valid.
        current.set(key, { ...prior, ...row, ...(prior && Object.fromEntries(keyFields.map(field => [field, prior[field]]))) });
        updated.add(key);
    }
    const nextData = { ...data, [name]: [...current.values()] };
    return { data: subjectPeriods.length ? mergeSubjectPeriods(nextData, subjectPeriods) : nextData, count: rows.length, skipped: 0 };
}
