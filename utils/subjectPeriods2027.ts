import { collectCsvIssue, csvInvalidValues, CsvImportError, type CsvIssue } from './csvIssues';
import { invalidPeriodEntries, periodLimits, type SetupData } from './academicSetup2027';

export function writeCsvRows(rows: string[][]) {
    return rows.map(row => row.map(value => `"${value.replace(/"/g, '""')}"`).join(',')).join('\r\n');
}

export function combinedSubjectPeriodRows(code: string, value: string, modes: ReadonlySet<string>, row: number, columns: number[]) {
    const invalid = invalidPeriodEntries(value, modes, mode => mode.toLowerCase());
    if (invalid.length) throw new CsvImportError(
        `Check Periods for ${code}. Use each configured mode once, for example Live:4;Flipped Morning:2.`,
        row, columns, csvInvalidValues(columns, invalid),
    );
    const periods = periodLimits(value);
    return periods.size ? [...periods].map(([mode, count]) => [code, mode, String(count)]) : [[code, '', '']];
}

export function mergeSubjectPeriods(data: SetupData, rows: string[][], issues: CsvIssue[], source?: (index: number, fields: string[]) => { row: number; columns: number[] }): SetupData {
    const subjects = new Map(data.subjects.map(row => [row.CourseCode.toLowerCase(), row]));
    const modes = new Map(data.modes.map(row => [row.Mode.toLowerCase(), row.Mode]));
    const bySubject = new Map<string, Map<string, string>>();
    for (const [index, entry] of rows.entries()) collectCsvIssue(issues, () => {
        const fail = (message: string, fields: string[]) => {
            const location = source?.(index, fields);
            return new CsvImportError(message, location?.row, location?.columns);
        };
        const [code, inputMode, periods] = entry;
        if (entry.length !== 3 || !code || !subjects.has(code.toLowerCase())) throw fail(`Check the subject code in the periods file: ${code || '(blank)'}.`, ['CourseCode']);
        const key = code.toLowerCase();
        const saved = bySubject.get(key);
        const values = saved ?? new Map<string, string>();
        if (!inputMode && !periods) {
            if (saved) throw fail(`Use one blank period row or one row per delivery mode for ${code}.`, ['Mode', 'WeeklyPeriods']);
        } else {
            const mode = modes.get(inputMode.toLowerCase());
            if (!mode || (saved && !saved.size) || values.has(mode)) {
                throw fail(`Check the delivery mode for ${code} / ${inputMode || '(blank)'}. Use each configured mode once.`, ['Mode']);
            }
            if (!/^\d{1,5}$/.test(periods)) throw fail(`Enter a whole number of weekly periods for ${code} / ${mode}.`, ['WeeklyPeriods']);
            values.set(mode, String(Number(periods)));
        }
        bySubject.set(key, values);
    });

    return { ...data, subjects: data.subjects.map(row => {
        const values = bySubject.get(row.CourseCode.toLowerCase());
        return values ? { ...row, Periods: [...values].map(([mode, count]) => `${mode}:${count}`).join(';') } : row;
    }) };
}
