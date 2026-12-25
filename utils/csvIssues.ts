export interface CsvIssue {
    message: string;
    /** Index in the parsed file, with the header at index 0. */
    row?: number;
    columns?: number[];
    /** Offending entries within a column, when only part of a cell is invalid. */
    values?: Record<number, string[]>;
}

export class CsvImportError extends Error implements CsvIssue {
    constructor(message: string, readonly row?: number, readonly columns?: number[], readonly values?: CsvIssue['values']) {
        super(message);
    }
}

export function csvError(error: unknown): CsvIssue {
    if (error instanceof CsvImportError) return error;
    return { message: error instanceof Error ? error.message : 'The CSV could not be read.' };
}

export function csvColumns(columns: (string | undefined)[], fields: string[]) {
    return columns.flatMap((field, index) => field && fields.includes(field) ? [index] : []);
}

export function checkCsvHeader(columns: (string | undefined)[], required: string[], labels: string[], guidance?: string) {
    const missing = required.filter(field => !columns.includes(field));
    const invalid = columns.flatMap((field, index) => !field || columns.indexOf(field) !== index ? [index] : []);
    if (!missing.length && !invalid.length) return;
    const messages = [];
    if (missing.length) messages.push(`Missing required columns: ${missing.join(', ')}.`);
    if (invalid.length) messages.push(`Unrecognised or duplicate headings: ${invalid.map(index => labels[index] || `Column ${index + 1}`).join(', ')}.`);
    if (guidance) messages.push(guidance);
    throw new CsvImportError(messages.join(' '), 0, invalid);
}

export function checkCsvRowWidth(values: string[], width: number, row: number) {
    if (values.length === width) return;
    const first = Math.min(width, values.length);
    const columns = Array.from({ length: Math.abs(width - values.length) }, (_, index) => first + index);
    throw new CsvImportError(`Expected ${width} columns but found ${values.length}.`, row, columns);
}

export function collectCsvIssue<T>(issues: CsvIssue[], validate: () => T): T | undefined {
    try {
        return validate();
    } catch (error) {
        if (!(error instanceof CsvImportError)) throw error;
        issues.push(error);
    }
}

export function readCsvRecord(values: string[], columns: (string | undefined)[], row: number, issues: CsvIssue[]) {
    return collectCsvIssue(issues, () => {
        checkCsvRowWidth(values, columns.length, row);
        return Object.fromEntries(columns.map((field, index) => [field!, values[index]]));
    });
}

export function csvRowError(message: string, row: number, ...columns: number[]) {
    return { error: message, csvIssue: { message, row, columns: columns.filter(column => column >= 0) } };
}

export function csvInvalidValues(columns: number[], values: string[]) {
    return Object.fromEntries(columns.map(column => [column, values]));
}

export function csvRowValueError(message: string, row: number, column: number, value: string) {
    const result = csvRowError(message, row, column);
    return { ...result, csvIssue: { ...result.csvIssue, values: { [column]: [value] } } };
}

export function combineCsvRowErrors(errors: ReturnType<typeof csvRowError>[]) {
    return { error: errors.map(item => item.error).join(' '), csvIssues: errors.map(item => item.csvIssue) };
}

export function csvRowIssues(rows: { csvIssue?: CsvIssue; csvIssues?: CsvIssue[] }[]) {
    return rows.flatMap(row => row.csvIssues ?? (row.csvIssue ? [row.csvIssue] : []));
}
