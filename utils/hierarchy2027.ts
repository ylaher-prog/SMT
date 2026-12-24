import { nextSetupCode, validReportingLine, type SetupData, type SetupRow } from './academicSetup2027';

export const hierarchyHeaders = ['Position code', 'Position', 'Reports to'];
export const hierarchyRoot = 'SMT';
const normalized = (value = '') => value.trim().toLowerCase();
const rootLabels = new Set(['', 'smt', 'none']);

export function reportingPositionLabels(positions: SetupRow[]) {
    const codes = new Map(positions.map(row => [normalized(row.Code), row.Code]));
    const names = new Map<string, number>();
    for (const row of positions) {
        const key = normalized(row.Name);
        names.set(key, (names.get(key) ?? 0) + 1);
    }
    return new Map(positions.map(row => {
        const name = normalized(row.Name);
        const code = codes.get(name);
        const needsCode = rootLabels.has(name) || names.get(name) !== 1 || (code && code !== row.Code);
        return [row.Code, needsCode ? `${row.Name} (${row.Code})` : row.Name];
    }));
}

export function updateHierarchyPosition(data: SetupData, row: SetupRow, previousCode?: string): SetupData {
    if (!row.Code || !row.Name) throw new Error('Enter a position code and position name.');
    if (data.positions.some(position => position.Code !== previousCode && normalized(position.Code) === normalized(row.Code))) {
        throw new Error(`Position code ${row.Code} is already in use.`);
    }
    if (!previousCode) return { ...data, positions: [...data.positions, row] };
    return {
        ...data,
        positions: data.positions.map(position => position.Code === previousCode ? row :
            previousCode !== row.Code && position.Manager === previousCode ? { ...position, Manager: row.Code } : position),
        teachers: previousCode === row.Code ? data.teachers : data.teachers.map(teacher =>
            teacher.Position === previousCode ? { ...teacher, Position: row.Code } : teacher),
    };
}

const positionColumns = {
    positioncode: 'Code', code: 'Code', id: 'Code',
    position: 'Name', positionname: 'Name', name: 'Name',
    reportsto: 'Manager', reportstopositioncode: 'Manager', manager: 'Manager',
    permissions: 'Permissions',
} as const;

export function importHierarchy(header: string[], rows: string[][], data: SetupData) {
    const columns = header.map(field => positionColumns[normalized(field).replace(/[^a-z0-9]/g, '') as keyof typeof positionColumns]);
    if (columns.includes(undefined) || new Set(columns).size !== columns.length || (!columns.includes('Name') && !columns.includes('Code'))) {
        throw new Error('Use the Hierarchy CSV template with Position code, Position and Reports to.');
    }
    const positions = new Map(data.positions.map(row => [normalized(row.Code), row]));
    const updates = new Map<string, string | undefined>();
    for (const [index, values] of rows.entries()) {
        if (values.length !== columns.length) throw new Error(`Row ${index + 2} has the wrong number of columns.`);
        const row = Object.fromEntries(columns.map((column, i) => [column, values[i]]));
        const matches = row.Code ? [] : [...positions.values()].filter(position => normalized(position.Name) === normalized(row.Name));
        if (matches.length > 1) throw new Error(`Row ${index + 2} matches multiple positions. Enter the Position code.`);
        const prior = row.Code ? positions.get(normalized(row.Code)) : matches[0];
        const name = row.Name ?? prior?.Name;
        if (!name) throw new Error(`Enter a position on row ${index + 2}.`);
        const code = prior?.Code ?? (row.Code || nextSetupCode(name, positions.values(), 'position'));
        const key = normalized(code);
        if (updates.has(key)) throw new Error(`Row ${index + 2} repeats position ${code}.`);
        positions.set(key, { Code: code, Name: name, Manager: prior?.Manager ?? '' });
        updates.set(key, row.Manager);
    }

    const all = [...positions.values()];
    const labels = reportingPositionLabels(all);
    for (const [key, manager] of updates) {
        if (manager === undefined) continue;
        const row = positions.get(key)!;
        const input = normalized(manager);
        if (rootLabels.has(input)) {
            row.Manager = '';
            continue;
        }
        const byCode = positions.get(input);
        const matches = byCode ? [byCode] : all.filter(position =>
            normalized(position.Name) === input || normalized(labels.get(position.Code)) === input);
        if (matches.length !== 1) throw new Error(`Choose a valid reporting position for ${row.Name}.`);
        row.Manager = matches[0].Code;
    }

    const parents = new Map(all.map(row => [row.Code, row.Manager]));
    for (const row of all) {
        if (!validReportingLine(parents, row.Code, row.Manager)) throw new Error(`Check the reporting line for ${row.Name}. It must lead to SMT without a cycle.`);
    }
    return { data: { ...data, positions: all }, count: rows.length, skipped: 0 };
}
