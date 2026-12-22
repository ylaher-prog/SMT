import { periodLimits, type SetupData, type SetupRow } from './academicSetup2027';

export const subjectPeriodHeaders = ['CourseCode', 'Mode', 'WeeklyPeriods'];

export function writeCsvRows(rows: string[][]) {
    return rows.map(row => row.map(value => `"${value.replace(/"/g, '""')}"`).join(',')).join('\r\n');
}

export function subjectPeriodRows(subjects: SetupRow[]) {
    return subjects.flatMap(row => {
        const periods = [...periodLimits(row.Periods)];
        return periods.length ? periods.map(([mode, count]) => [row.CourseCode, mode, String(count)]) : [[row.CourseCode, '', '']];
    });
}

export function mergeSubjectPeriods(data: SetupData, rows: string[][]): SetupData {
    const subjects = new Map(data.subjects.map(row => [row.CourseCode.toLowerCase(), row]));
    const modes = new Map(data.modes.map(row => [row.Mode.toLowerCase(), row.Mode]));
    const bySubject = new Map<string, Map<string, string>>();
    for (const entry of rows) {
        const [code, inputMode, periods] = entry;
        if (entry.length !== 3 || !code || !subjects.has(code.toLowerCase())) throw new Error(`Check the subject code in the periods file: ${code || '(blank)'}.`);
        const key = code.toLowerCase();
        const saved = bySubject.get(key);
        const values = saved ?? new Map<string, string>();
        if (!inputMode && !periods) {
            if (saved) throw new Error(`Use one blank period row or one row per delivery mode for ${code}.`);
        } else {
            const mode = modes.get(inputMode.toLowerCase());
            if (!mode || !/^\d{1,5}$/.test(periods) || (saved && !saved.size) || values.has(mode)) {
                throw new Error(`Check delivery mode and weekly periods for ${code} / ${inputMode || '(blank)'}.`);
            }
            values.set(mode, String(Number(periods)));
        }
        bySubject.set(key, values);
    }

    return { ...data, subjects: data.subjects.map(row => {
        const values = bySubject.get(row.CourseCode.toLowerCase());
        return values ? { ...row, Periods: [...values].map(([mode, count]) => `${mode}:${count}`).join(';') } : row;
    }) };
}
