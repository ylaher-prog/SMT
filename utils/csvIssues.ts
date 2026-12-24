export interface CsvIssue {
    message: string;
    /** Index in the parsed file, with the header at index 0. */
    row?: number;
    columns?: number[];
}

export class CsvImportError extends Error implements CsvIssue {
    constructor(message: string, readonly row?: number, readonly columns?: number[]) {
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

export function csvRowError(message: string, row: number, ...columns: number[]) {
    return { error: message, csvIssue: { message, row, columns: columns.filter(column => column >= 0) } };
}

export function csvRowIssues(rows: { csvIssue?: CsvIssue }[]) {
    return rows.flatMap(row => row.csvIssue ? [row.csvIssue] : []);
}
