import { importAiStudioSetup } from './aiStudioSetup2027';
import { setupCollections, type CollectionName, type SetupData, type SetupRow } from './academicSetup2027';
import { readCsv } from './masterData2027';

const nativeImports = {
    groups: 'Class Groups', positions: 'Hierarchy', teachers: 'Teachers', allocations: 'Allocations',
} as const;

export function isNativeImport(name: CollectionName): name is keyof typeof nativeImports {
    return Object.hasOwn(nativeImports, name);
}

export const nativeImportLabel = (name: CollectionName) => isNativeImport(name)
    ? `Import AI Studio ${nativeImports[name]} CSV` : undefined;

export function writeSetupTableCsv(name: CollectionName, rows: SetupRow[]) {
    const fields = Object.keys(setupCollections[name].fields);
    // Keep keys in the header so exported files can be imported again.
    return [fields.join(','), ...rows.map(row =>
        fields.map(field => `"${(row[field] ?? '').replace(/"/g, '""')}"`).join(','),
    )].join('\r\n');
}

export function importSetupTableCsv(name: CollectionName, csv: string, data: SetupData) {
    const [header, ...rows] = readCsv(csv);
    if (!header?.length) throw new Error('Choose a CSV with column headings.');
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
