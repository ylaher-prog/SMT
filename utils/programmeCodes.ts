import { splitValues, type SetupData, type SetupRow } from './academicSetup2027';

export function remapProgrammeCodes(data: SetupData, changes: ReadonlyMap<string, string>): SetupData {
    if (!changes.size) return data;
    const remapList = (row: SetupRow) => {
        const codes = splitValues(row.Programmes);
        if (!codes.some(code => changes.has(code))) return row;
        return { ...row, Programmes: [...new Set(codes.map(code => changes.get(code) ?? code))].join(';') };
    };
    return {
        ...data,
        groups: data.groups.map(row => changes.has(row.Programme) ? { ...row, Programme: changes.get(row.Programme)! } : row),
        phases: data.phases.map(remapList),
        teachers: data.teachers.map(remapList),
    };
}

export function updateProgramme(data: SetupData, row: SetupRow, originalCode?: string): SetupData {
    if (!row.Code) throw new Error('Enter a programme code.');
    const code = row.Code.toLowerCase();
    if (data.programmes.some(programme => programme.Code !== originalCode && programme.Code.toLowerCase() === code)) {
        throw new Error(`Programme code ${row.Code} is already in use.`);
    }
    if (!originalCode) return { ...data, programmes: [...data.programmes, row] };
    if (!data.programmes.some(programme => programme.Code === originalCode)) {
        throw new Error('The original programme code is no longer in this setup.');
    }
    const next = { ...data, programmes: data.programmes.map(programme => programme.Code === originalCode ? row : programme) };
    return originalCode === row.Code ? next : remapProgrammeCodes(next, new Map([[originalCode, row.Code]]));
}
