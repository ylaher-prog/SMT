import { configuredSetupYear, programmeAllowsMode, programmeModes, type SetupData } from './academicSetup2027';
import { readCsv } from './readCsv';

import { assumption, historicYearSchema, term3RowSchema, type Term3Row, type Assumption, type AnnualInput, type Cohort, type LearnerProjection, type Snapshot } from './learnerProjectionSchema';

const clean = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
export function curriculumKey(value: string) {
    const key = clean(value);
    return ({ bc: 'bic', britishinternationalcurriculum: 'bic', internationalcurriculumbritish: 'bic', ic: 'integratedcurriculum',
        southafricannationalcurriculumcaps: 'caps', is: 'islamicstudies' } as Record<string, string>)[key] ?? key;
}
function gradeKey(value: string) {
    const match = /^(?:grade\s*)?0*(\d+)(?:\s*\/.*)?$/i.exec(value.trim());
    if (match) return String(Number(match[1]));
    const key = clean(value.split('/')[0]).replace(/^grade(?=rr?$)/, '');
    return ({ internationalgcseyear1: 'ig1', internationalgcseyear2: 'ig2',
        internationalaslevelsyear1: 'as', internationalaslevelsyear2: 'a2', as2: 'a2', as1: 'as' } as Record<string, string>)[key] ?? key;
}
function modeKey(value: string) {
    return clean(value.replace(/\s+total$/i, '').replace(/\bclasses\b/i, '')).replace(/^flippedlearning(?=morning|afternoon)/, 'flipped');
}
export const cohortKey = (row: Cohort) => JSON.stringify([curriculumKey(row.curriculum), gradeKey(row.grade), modeKey(row.mode)]);

function numberCell(text: string, line: number) {
    const value = text?.trim().replaceAll(',', '') ?? '';
    if (!/^\d{1,6}$/.test(value)) throw new Error(`CSV row ${line} needs a whole learner count. Found “${text ?? ''}”.`);
    return Number(value);
}

export function importMasterRpRows(csv: string): Term3Row[] {
    const [headers, ...rows] = readCsv(csv);
    const fields = ['Year', 'Grade', 'Curriculum', 'Mode', 'Class', 'Learners'].map(name => headers?.findIndex(header => clean(header) === clean(name)) ?? -1);
    if (fields.some(index => index < 0)) throw new Error('Choose the Master RP CSV with Year, Grade, Curriculum, Mode, Class and Learners.');
    const imported: Term3Row[] = [];
    const namedRows = new Set<string>();
    for (const [index, cells] of rows.entries()) {
        const [yearCell, grade, curriculum, mode, group, learners] = fields.map(field => cells[field]?.trim() ?? '');
        if (![yearCell, grade, curriculum, mode, group, learners].some(Boolean)) continue;
        const year = Number(yearCell);
        if (!/^\d{4}$/.test(yearCell) || !historicYearSchema.safeParse(year).success) throw new Error(`CSV row ${index + 2} needs a valid year.`);
        if (!grade || !curriculum || !mode) throw new Error(`CSV row ${index + 2} needs a grade, curriculum and mode.`);
        const row = term3RowSchema.parse({ id: `csv-${year}-${index}`, year, grade, curriculum, mode, group,
            learners: !learners || learners === '-' ? null : numberCell(learners, index + 2) });
        if (group && !/^total$/i.test(group)) {
            const key = JSON.stringify([year, cohortKey(row), clean(group)]);
            if (namedRows.has(key)) throw new Error(`CSV row ${index + 2} repeats class “${group}”.`);
            namedRows.add(key);
        }
        imported.push(row);
    }
    if (!imported.length) throw new Error('Master RP contains no learner records.');
    return imported;
}

export function aggregateTerm3(rows: Term3Row[], previous: Snapshot[] = []): Snapshot[] {
    const destinations = new Map(previous.map(row => [cohortKey(row), row.destination]));
    const cohorts = new Map<string, { row: Cohort; individualCount: number; hasNamedGroups: boolean; cohortCount: number }>();
    for (const row of rows) {
        const { curriculum, grade, mode, group, learners } = row;
        if (learners === null) continue;
        const key = cohortKey(row);
        const aggregate = cohorts.get(key) ?? { row: { curriculum, grade, mode }, individualCount: 0, hasNamedGroups: false, cohortCount: 0 };
        if (!group || /^total$/i.test(group)) aggregate.cohortCount += learners;
        else {
            aggregate.hasNamedGroups = true;
            aggregate.individualCount += learners;
        }
        cohorts.set(key, aggregate);
    }
    return [...cohorts].map(([key, group]) => ({ ...group.row, destination: destinations.get(key),
        learners: group.hasNamedGroups ? group.individualCount : group.cohortCount }));
}

export function withHistoricRows(plan: LearnerProjection, rows: Term3Row[], sourceYear = plan.sourceYear): LearnerProjection {
    const term3 = rows.map(row => ({ ...row, year: row.year ?? plan.sourceYear }));
    const assumptions = sourceYear === plan.sourceYear ? plan.assumptions : plan.assumptions.map(input => {
        const previousYear = plan.sourceYear + 1;
        const previous = input.annual?.[previousYear];
        const annual = { ...input.annual, [previousYear]: { fee: input.fee, ...previous, growth: input.growth } };
        return { ...input, annual, growth: annual[sourceYear + 1]?.growth ?? 0, fee: undefined, manual: undefined, entrants: 0 };
    });
    return { ...plan, assumptions, sourceYear, term3, baseline: aggregateTerm3(term3.filter(row => row.year === sourceYear),
        sourceYear === plan.sourceYear ? plan.baseline : []) };
}

export function importPivotProjection(csv: string, year: number): Assumption[] {
    const [sections, headers, ...rows] = readCsv(csv);
    const column = (section: string) => headers?.findIndex((header, index) => header.trim() === String(year) &&
        sections?.[index]?.trim().toLowerCase() === section) ?? -1;
    const growthColumn = column('growth %');
    const manualColumn = column('manual projection');
    if (growthColumn < 0) throw new Error(`Pivot Projection has no Growth % column for ${year}.`);
    const annualColumns: { index: number; year: number; field: keyof AnnualInput }[] = [];
    headers.forEach((header, index) => {
        const name = sections[index]?.trim().toLowerCase();
        const field = name === 'fees' ? 'fee' : name?.startsWith('no. of units') ? 'units' :
            name === 'rollover' ? 'rollover' : name === 'growth %' ? 'growth' : undefined;
        const columnYear = Number(header.replace(/[^0-9]/g, ''));
        if (field && historicYearSchema.safeParse(columnYear).success) annualColumns.push({ index, year: columnYear, field });
    });
    const result = new Map<string, Assumption>();
    let curriculum = '';
    let grade = '';
    for (const [index, cells] of rows.entries()) {
        const [nextCurriculum, nextGrade, rawMode, group] = cells;
        if (nextCurriculum) { curriculum = nextCurriculum; grade = ''; }
        if (nextGrade) grade = nextGrade;
        if (!curriculum || !grade || !rawMode || group?.trim() || /total$/i.test(curriculum) || /total$/i.test(grade)) continue;
        const growth = cells[growthColumn]?.trim() ?? '';
        const manual = cells[manualColumn]?.trim() ?? '';
        const annual: Record<string, AnnualInput> = {};
        for (const column of annualColumns) {
            const text = cells[column.index]?.trim();
            if (!text || text === '-') continue;
            const number = column.field === 'units' || column.field === 'rollover'
                ? numberCell(text, index + 3) : Number(text.replace(/[R,%\s]/gi, ''));
            (annual[column.year] ??= {})[column.field] = number;
        }
        if (!growth && !manual && !Object.keys(annual).length) continue;
        const row = assumption.safeParse({ curriculum, grade, mode: rawMode.replace(/\s+total$/i, ''),
            growth: growth ? Number(growth.replace(/%$/, '')) : 0, entrants: 0,
            manual: manual ? numberCell(manual, index + 3) : undefined, annual });
        if (!row.success) throw new Error(`Check the growth and learner counts on Pivot Projection row ${index + 3}.`);
        const key = cohortKey(row.data);
        if (result.has(key)) throw new Error(`Pivot Projection row ${index + 3} repeats a cohort.`);
        result.set(key, row.data);
    }
    if (!result.size) throw new Error(`Pivot Projection has no usable cohort rows for ${year}.`);
    return [...result.values()];
}

export function mergeProjectionInputs(existing: Assumption[], imported: Assumption[]) {
    const inputs = new Map(existing.map(row => [cohortKey(row), row]));
    for (const row of imported) {
        const key = cohortKey(row);
        const annual = { ...inputs.get(key)?.annual };
        for (const [year, values] of Object.entries(row.annual ?? {})) {
            annual[year] = { ...annual[year], ...values };
        }
        inputs.set(key, { ...inputs.get(key), ...row, annual });
    }
    return [...inputs.values()];
}

// Saved allocations retain their original totals until a new growth plan is applied.
export function percentagePlan(plan: LearnerProjection): LearnerProjection {
    if (!plan.useManual && !plan.assumptions.some(row => row.entrants)) return plan;
    return { ...plan, useManual: false, assumptions: plan.assumptions.map(row => ({ ...row, entrants: 0 })) };
}

export function targetCohorts(data: SetupData) {
    const targets = new Map<string, Cohort>();
    for (const programme of data.programmes.filter(row => row.AcademicYear === configuredSetupYear(data))) {
        const modes = programmeModes(data, programme) ?? data.groups.filter(group => group.Programme === programme.Code).map(group => group.Mode);
        for (const mode of modes) {
            const row = { curriculum: programme.Curriculum, grade: programme.Grade, mode };
            targets.set(cohortKey(row), row);
        }
    }
    return targets;
}

function nextGrade(grade: string) {
    const key = gradeKey(grade);
    if (key === 'rr') return 'r';
    if (key === 'r') return '1';
    if (key === 'ig1') return 'ig2';
    if (key === 'ig2' || key === 'ig3') return 'as';
    if (key === 'as') return 'a2';
    return /^\d+$/.test(key) ? String(Number(key) + 1) : '';
}

export function historicPredecessor(row: Cohort) {
    const grade = gradeKey(row.grade);
    if (grade === 'r') return 'rr';
    if (grade === '1') return 'r';
    if (curriculumKey(row.curriculum) === 'bic') {
        const stages: Record<string, string> = { ig1: '8', ig2: 'ig1', ig3: 'ig2', as: 'ig2', a2: 'as' };
        if (stages[grade]) return stages[grade];
    }
    return /^\d+$/.test(grade) && Number(grade) > 1 ? String(Number(grade) - 1) : undefined;
}

export function rolloverDestination(row: Snapshot, targets: Map<string, Cohort>) {
    if (row.destination !== undefined) return row.destination;
    if (gradeKey(row.grade) === 'ig2') {
        const ig3 = targets.get(cohortKey({ ...row, grade: 'IG3' }));
        if (ig3) return ig3;
    }
    const next = nextGrade(row.grade);
    const exact = targets.get(cohortKey({ ...row, grade: next }));
    if (exact) return exact;
    if (curriculumKey(row.curriculum) === 'bic' && gradeKey(row.grade) === '9') {
        const ig1 = targets.get(cohortKey({ ...row, grade: 'IG1' }));
        if (ig1) return ig1;
    }
    if (['12', 'a2'].includes(gradeKey(row.grade))) return null;
    return undefined;
}

export function generateLearnerProjection(data: SetupData, plan: LearnerProjection) {
    const targets = targetCohorts(data);
    const rolled = new Map<string, number>();
    const unresolved: Snapshot[] = [];
    let graduates = 0;
    for (const row of plan.baseline) {
        const destination = rolloverDestination(row, targets);
        if (destination === null) { graduates += row.learners; continue; }
        const key = destination && cohortKey(destination);
        if (!key || !targets.has(key)) { if (row.learners) unresolved.push(row); continue; }
        rolled.set(key, (rolled.get(key) ?? 0) + row.learners);
    }
    const assumptions = new Map(plan.assumptions.map(row => [cohortKey(row), row]));
    const counts = new Map<string, number>();
    const programmes = new Map(data.programmes.filter(row => row.AcademicYear === configuredSetupYear(data)).map(row => [row.Code, row]));
    const groupsByCohort = new Map<string, typeof data.groups>();
    for (const group of [...data.groups].sort((a, b) => a.Code.localeCompare(b.Code))) {
        const programme = programmes.get(group.Programme);
        if (!programme || !programmeAllowsMode(data, programme, group.Mode)) continue;
        const key = cohortKey({ curriculum: programme.Curriculum, grade: programme.Grade, mode: group.Mode });
        const groups = groupsByCohort.get(key) ?? [];
        groups.push(group);
        groupsByCohort.set(key, groups);
    }
    const rows = [...targets].map(([key, target]) => {
        const input = assumptions.get(key);
        const automatic = rolled.get(key);
        const manualRollover = input?.annual?.[plan.sourceYear + 1]?.rollover;
        const needsRollover = automatic === undefined && manualRollover === undefined;
        const rollover = automatic ?? manualRollover ?? 0;
        const calculated = Math.round(rollover + rollover * (input?.growth ?? 0) / 100) + (input?.entrants ?? 0);
        const projected = plan.useManual ? input?.manual ?? calculated : calculated;
        const groups = groupsByCohort.get(key) ?? [];
        const limits = groups.map(group => Number(group.Learners) || 0);
        const capacity = limits.reduce((sum, value) => sum + value, 0);
        const placed = Math.min(projected, capacity);
        // Find the highest equal class size that fits, then place the indivisible remainder.
        let low = 0;
        let high = Math.min(placed, Math.max(0, ...limits));
        while (low < high) {
            const middle = Math.ceil((low + high) / 2);
            if (limits.reduce((sum, limit) => sum + Math.min(limit, middle), 0) <= placed) low = middle;
            else high = middle - 1;
        }
        let remaining = placed - limits.reduce((sum, limit) => sum + Math.min(limit, low), 0);
        groups.forEach((group, index) => {
            const extra = remaining > 0 && limits[index] > low ? 1 : 0;
            remaining -= extra;
            counts.set(group.Code, Math.min(limits[index], low) + extra);
        });
        return { ...target, automatic, needsRollover, rollover, calculated, projected, capacity, groups: groups.length, unplaced: projected - placed };
    });
    return { rows, counts, graduates, unresolved, unmatchedAssumptions: plan.assumptions.filter(row => !targets.has(cohortKey(row))) };
}

export function allocationLearnerCounts(data: SetupData) {
    const plan = data.allocationProjection ?? data.projection;
    return plan?.stage === 'tentative' ? generateLearnerProjection(data, plan).counts : new Map<string, number>();
}

export function applyLearnerGrowth(data: SetupData, projection: LearnerProjection, allocationYear: number, transfer: boolean): SetupData {
    if (projection.sourceYear + 1 !== allocationYear) {
        throw new Error(`Choose a setup for ${projection.sourceYear + 1} to apply this rollover.`);
    }
    if ((data.allocationProjection ?? data.projection)?.stage === 'confirmed') {
        throw new Error('Allocations for the destination setup are already confirmed.');
    }
    const tentative = { ...percentagePlan(projection), stage: 'tentative' as const, projectionYear: allocationYear };
    const normalized = tentative.term3 ? withHistoricRows(tentative, tentative.term3) : tentative;
    if (!normalized.baseline.length || !targetCohorts(data).size) {
        throw new Error('Capture source year counts and configure programmes and modes in the destination setup.');
    }
    const result = generateLearnerProjection(data, normalized);
    if (result.unresolved.length || result.rows.some(row => row.needsRollover)) {
        throw new Error('Resolve each highlighted destination and enter missing rollover counts before applying.');
    }
    return transfer
        ? { ...data, allocationProjection: { ...normalized, term3: undefined } }
        : { ...data, projection: normalized, allocationProjection: undefined };
}

export function updateLearnerProjection(data: SetupData, projection: LearnerProjection, confirmAllocation = false): SetupData {
    if (confirmAllocation && data.allocationProjection) {
        if (data.allocationProjection.stage !== 'tentative') throw new Error('Apply projections before confirming allocations.');
        return { ...data, allocationProjection: { ...data.allocationProjection, stage: 'confirmed' } };
    }
    if (data.projection?.stage === 'confirmed' && projection.stage === 'confirmed') {
        const preserved = { ...data.projection, feeSchedules: projection.feeSchedules ?? data.projection.feeSchedules };
        return { ...data, projection: projection.term3 ? withHistoricRows(preserved, projection.term3) : preserved };
    }
    if (projection.term3) projection = withHistoricRows(projection, projection.term3);
    if (projection.stage !== 'draft' && !projection.baseline.length) throw new Error('Capture historic learner numbers first.');
    if (projection.stage === 'confirmed' && data.projection?.stage !== 'tentative') throw new Error('Apply projections before confirming allocations.');
    return { ...data, projection };
}
