import { checkCsvHeader, collectCsvIssue, csvColumns, CsvImportError, readCsvRecord, type CsvIssue } from './csvIssues';
import type { SetupCsvSource } from './setupCsvSource';
import { canHeadPhase, nextSetupCode, validReportingLine, splitValues, type SetupData, type SetupRow } from './academicSetup2027';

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

function clearRevokedPhaseHeads(previous: SetupData, next: SetupData): SetupData {
    const before = new Set(previous.positions.filter(canHeadPhase).map(position => position.Code));
    const after = new Set(next.positions.filter(canHeadPhase).map(position => position.Code));
    const eligible = new Set(next.teachers.filter(teacher => after.has(teacher.Position)).map(teacher => teacher.Code));
    const revoked = new Set(previous.teachers.filter(teacher => before.has(teacher.Position) && !eligible.has(teacher.Code)).map(teacher => teacher.Code));
    if (!revoked.size) return next;
    return { ...next, phases: next.phases.map(phase => revoked.has(phase.Lead) ? { ...phase, Lead: '' } : phase) };
}

export function updateHierarchyPosition(data: SetupData, row: SetupRow, previousCode?: string): SetupData {
    if (!row.Code || !row.Name) throw new Error('Enter a position code and position name.');
    if (data.positions.some(position => position.Code !== previousCode && normalized(position.Code) === normalized(row.Code))) {
        throw new Error(`Position code ${row.Code} is already in use.`);
    }
    if (!previousCode) return { ...data, positions: [...data.positions, row] };
    return clearRevokedPhaseHeads(data, {
        ...data,
        positions: data.positions.map(position => position.Code === previousCode ? row :
            previousCode !== row.Code && position.Manager === previousCode ? { ...position, Manager: row.Code } : position),
        teachers: data.teachers.map(teacher => teacher.Position === previousCode
            ? { ...teacher, Position: row.Code, ...(row.CanHeadDepartment === 'Yes' || !splitValues(teacher.HeadDepartments).length
                ? {} : { HeadDepartments: '' }) }
            : teacher),
    });
}

const positionColumns = {
    positioncode: 'Code', code: 'Code', id: 'Code',
    position: 'Name', positionname: 'Name', name: 'Name',
    reportsto: 'Manager', reportstopositioncode: 'Manager', manager: 'Manager',
    permissions: 'Permissions', canheadsubjectdepartments: 'CanHeadDepartment', canheaddepartment: 'CanHeadDepartment', canheadphases: 'CanHeadPhase', canheadphase: 'CanHeadPhase',
} as const;

export function importHierarchy(header: string[], rows: string[][], data: SetupData, issues: CsvIssue[], track?: SetupCsvSource) {
    const columns = header.map(field => positionColumns[normalized(field).replace(/[^a-z0-9]/g, '') as keyof typeof positionColumns]);
    checkCsvHeader(columns, columns.includes('Code') ? ['Code'] : ['Name'], header, 'Use the Hierarchy CSV template.');
    const positions = new Map(data.positions.map(row => [normalized(row.Code), row]));
    const updates = new Map<string, { manager?: string; row: number }>();
    for (const [index, values] of rows.entries()) collectCsvIssue(issues, () => {
        const row = readCsvRecord(values, columns, index + 1, issues);
        if (!row) return;
        const matches = row.Code ? [] : [...positions.values()].filter(position => normalized(position.Name) === normalized(row.Name));
        if (matches.length > 1) throw new CsvImportError('Multiple positions match. Enter the Position code.', index + 1, csvColumns(columns, ['Name', 'Code']));
        const prior = row.Code ? positions.get(normalized(row.Code)) : matches[0];
        const name = row.Name ?? prior?.Name;
        if (!name) throw new CsvImportError('Enter a position name.', index + 1, csvColumns(columns, ['Name']));
        const code = prior?.Code ?? (row.Code || nextSetupCode(name, positions.values(), 'position'));
        const key = normalized(code);
        if (updates.has(key)) throw new CsvImportError(`Position ${code} appears more than once.`, index + 1, csvColumns(columns, [row.Code ? 'Code' : 'Name']));
        positions.set(key, { ...prior, Code: code, Name: name, Manager: prior?.Manager ?? '',
            CanHeadPhase: row.CanHeadPhase ?? (prior && canHeadPhase(prior) ? 'Yes' : ''),
            ...(row.CanHeadDepartment !== undefined ? { CanHeadDepartment: row.CanHeadDepartment } : {}) });
        updates.set(key, { manager: row.Manager, row: index + 1 });
        track?.(positions.get(key)!, index + 1, columns);
    });

    const all = [...positions.values()];
    const labels = reportingPositionLabels(all);
    for (const [key, { manager, row: csvRow }] of updates) {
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
        if (matches.length !== 1) {
            issues.push(new CsvImportError(`Choose a valid reporting position for ${row.Name}.`, csvRow, csvColumns(columns, ['Manager'])));
            continue;
        }
        row.Manager = matches[0].Code;
    }

    const parents = new Map(all.map(row => [row.Code, row.Manager]));
    for (const row of all) {
        if (!validReportingLine(parents, row.Code, row.Manager)) issues.push(new CsvImportError(`Check the reporting line for ${row.Name}. It must lead to SMT without a cycle.`,
            updates.get(normalized(row.Code))?.row, updates.has(normalized(row.Code)) ? csvColumns(columns, ['Manager']) : undefined));
    }
    return { data: clearRevokedPhaseHeads(data, { ...data, positions: all }), count: rows.length, skipped: 0 };
}
