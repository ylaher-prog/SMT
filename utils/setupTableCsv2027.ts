import { importAiStudioSetup } from './aiStudioSetup2027';
import { setupCollections, subjectTeams, type CollectionName, type SetupData, type SetupRow } from './academicSetup2027';
import { mergeSubjectPeriods, subjectPeriodRows, writeCsvRows } from './subjectPeriods2027';
import { readCsv } from './masterData2027';

const nativeImports = {
    groups: 'Class Groups', positions: 'Hierarchy', teachers: 'Teachers', allocations: 'Allocations',
} as const;

export function isNativeImport(name: CollectionName): name is keyof typeof nativeImports {
    return Object.hasOwn(nativeImports, name);
}

export const nativeImportLabel = (name: CollectionName) => isNativeImport(name)
    ? `Import AI Studio ${nativeImports[name]} CSV` : undefined;

const subjectCsvFields = ['CourseCode', 'CourseSubjectName', 'Type', 'Curricula', 'Grades'];

export function writeSetupTableCsv(name: CollectionName, rows: SetupRow[], data?: SetupData) {
    if (name === 'subjects') {
        const teams = data?.teachers.length ? subjectTeams(data) : undefined;
        const headers = [...subjectCsvFields, 'Mode', 'WeeklyPeriods', ...(data ? ['Team', 'TeamLeader'] : [])];
        return writeCsvRows([headers, ...rows.flatMap(row => {
            const team = teams?.get(row.CourseCode);
            const reporting = data ? [
                teams ? team?.members.join(';') ?? '' : row.TeamName ?? '',
                teams ? team?.leads.join(';') ?? '' : row.TeamLeader ?? '',
            ] : [];
            return subjectPeriodRows([row]).map(([, mode, periods]) =>
                [...subjectCsvFields.map(field => row[field] ?? ''), mode, periods, ...reporting]);
        })]);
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
    const subjectHeaders = [...subjectCsvFields, 'Mode', 'WeeklyPeriods', 'Team', 'TeamLeader'];
    const header = name === 'subjects' ? rawHeader.map(field =>
        subjectHeaders.find(column => column.toLowerCase() === field.toLowerCase()) ?? field) : rawHeader;
    if (name === 'subjects' && (header.includes('Mode') || header.includes('WeeklyPeriods'))) {
        if (!['CourseCode', 'Mode', 'WeeklyPeriods'].every(field => header.includes(field)) ||
            new Set(header).size !== header.length || header.some(field => !subjectHeaders.includes(field))) {
            throw new Error('Use the Subjects template with separate Mode and WeeklyPeriods columns.');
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
    for (let index = 0; index < rows.length; index++) {
        const values = rows[index];
        if (values.length !== columns.length) throw new Error(`Row ${index + 2} has the wrong number of columns.`);
        const row = Object.fromEntries(columns.map((key, fieldIndex) => [key!, values[fieldIndex]]));
        if (keyFields.some(field => !row[field]?.trim())) throw new Error(`Row ${index + 2} is missing its code.`);
        const key = keyOf(row);
        if (updated.has(key)) throw new Error(`Row ${index + 2} repeats a code or assignment from this file.`);
        const prior = current.get(key);
        // A case-insensitive match updates values while keeping any existing references valid.
        current.set(key, { ...prior, ...row, ...(prior && Object.fromEntries(keyFields.map(field => [field, prior[field]]))) });
        updated.add(key);
    }
    return { data: { ...data, [name]: [...current.values()] }, count: rows.length, skipped: 0 };
}
