import { setupCollections, type CollectionName, type SetupRow } from './academicSetup2027';
import { csvColumns, type CsvIssue } from './csvIssues';

export type SetupCsvSource = (record: SetupRow, row: number, columns: (string | undefined)[]) => void;

export function trackSetupCsv(name: CollectionName) {
    const fields = name === 'allocations' ? ['Class', 'Subject', 'Teacher'] : [setupCollections[name].primary];
    const key = (record: SetupRow) => JSON.stringify(fields.map(field => record[field]?.trim().toLowerCase()));
    const records = new Map<string, { row: number; columns: (string | undefined)[] }>();
    const track: SetupCsvSource = (record, row, columns) => records.set(key(record), { row, columns });
    function locate(record: SetupRow, fields: string[], message: string, invalidValues?: Record<string, string[]>): CsvIssue | undefined {
        const source = records.get(key(record));
        if (!source) return;
        const columns = csvColumns(source.columns, fields);
        const missing = fields.filter(field => !source.columns.includes(field))
            .map(field => setupCollections[name].fields[field] ?? field);
        const values = Object.fromEntries(columns.flatMap(index => {
            const entries = invalidValues?.[source.columns[index] ?? ''];
            return entries?.length ? [[index, entries]] : [];
        }));
        return { row: source.row, columns, values, message: missing.length ? `${message} Check ${missing.join(', ')}.` : message };
    }
    return { track, locate };
}
