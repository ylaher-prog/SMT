import { aggregateTerm3, cohortKey, historicPredecessor, rolloverDestination, type generateLearnerProjection } from './learnerProjections';
import type { Assumption, Cohort, LearnerProjection, Snapshot, Term3Row } from './learnerProjectionSchema';

const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const rand = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 2 });
export const formatProjectedMoney = (amount?: number) => amount === undefined ? '—' : rand.format(amount);
type HistoricRow = Term3Row & { year: number };
export type GrowthResults = ReturnType<typeof generateLearnerProjection>['rows'];

function yearlyCounts(rows: HistoricRow[], sourceYear: number) {
    const history = new Map<number, Map<string, number>>();
    const cohorts = new Map<string, Cohort>();
    const units = new Map<number, Map<string, number>>();
    const byYear = new Map<number, HistoricRow[]>();
    for (const row of rows) {
        if (row.year > sourceYear) continue;
        const items = byYear.get(row.year) ?? [];
        items.push(row);
        byYear.set(row.year, items);
    }
    for (const [year, entries] of byYear) {
        const counts = new Map<string, number>();
        const classes = new Map<string, Set<string>>();
        for (const row of entries) {
            if (!row.group.trim() || /^total$/i.test(row.group.trim()) || row.learners === null) continue;
            const key = cohortKey(row);
            const names = classes.get(key) ?? new Set<string>();
            names.add(row.group.trim().toLowerCase());
            classes.set(key, names);
        }
        units.set(year, new Map([...classes].map(([key, names]) => [key, names.size])));
        for (const row of aggregateTerm3(entries)) {
            const key = cohortKey(row);
            counts.set(key, row.learners);
            cohorts.set(key, row);
        }
        history.set(year, counts);
    }
    return { history, cohorts, units };
}

export type WorksheetRow = {
    key: string;
    cohort: Cohort;
    source?: Snapshot;
    actual: (year: number) => number | undefined;
    annual: (year: number) => { units?: number; fee?: number; rollover?: number; automatic?: number; growth?: number; projected?: number; active: boolean };
    needsDestination: boolean;
    settings?: Assumption;
};

export function buildLearnerGrowthModel(rawRows: HistoricRow[], plan: LearnerProjection, results: GrowthResults, targets: Map<string, Cohort>) {
    const targetYear = plan.sourceYear + 1;
    const { history, cohorts, units } = yearlyCounts(rawRows, plan.sourceYear);
    const years = [...new Set([...history.keys(), plan.sourceYear])].sort((a, b) => a - b);
    const settings = new Map(plan.assumptions.map(row => [cohortKey(row), row]));
    const matched = new Map(results.map(row => [cohortKey(row), row]));
    const sources = new Map(plan.baseline.map(row => [cohortKey(row), row]));
    const all = new Map<string, Cohort>([...cohorts, ...sources, ...targets]);
    for (const [key, row] of settings) if (!all.has(key)) all.set(key, row);
    const feesByYear = new Map(Object.entries(plan.feeSchedules ?? {}).map(([year, schedule]) => [
        Number(year), new Map(schedule.map(row => [cohortKey(row), row.fee])),
    ] as const));
    for (const schedule of Object.values(plan.feeSchedules ?? {})) {
        for (const row of schedule) if (!all.has(cohortKey(row))) all.set(cohortKey(row), row);
    }
    const archivedYears = [...new Set(plan.assumptions.flatMap(row =>
        Object.entries(row.annual ?? {}).filter(([, entry]) => entry.rollover !== undefined || entry.growth !== undefined)
            .map(([year]) => Number(year))))].filter(year => year < targetYear).sort((a, b) => a - b);
    const planYears = [...archivedYears, targetYear];
    const records: WorksheetRow[] = [...all].map(([key, cohort]) => {
        const source = sources.get(key);
        const destination = source && rolloverDestination(source, targets);
        const input = settings.get(key);
        const live = matched.get(key);
        const byYear = new Map<number, ReturnType<typeof annualForYear>>();
        return {
            key, cohort, source, settings: input,
            needsDestination: Boolean(source?.learners && (destination === undefined || (destination && !targets.has(cohortKey(destination))))),
            actual: year => history.get(year)?.get(key),
            annual: year => {
                let annual = byYear.get(year);
                if (!annual) {
                    annual = annualForYear(year);
                    byYear.set(year, annual);
                }
                return annual;
            },
        };

        function annualForYear(year: number) {
            const saved = input?.annual?.[year];
            const current = year === targetYear;
            const predecessor = historicPredecessor(cohort);
            const automatic = current ? live?.automatic : predecessor === undefined ? undefined :
                history.get(year - 1)?.get(cohortKey({ ...cohort, grade: predecessor }));
            const active = current ? Boolean(live) : Boolean(saved?.rollover !== undefined || saved?.growth !== undefined ||
                saved?.fee !== undefined || (history.get(year)?.get(key) ?? 0) > 0);
            const rollover = active ? automatic ?? saved?.rollover : undefined;
            const growth = active ? (current ? input?.growth : saved?.growth) ?? 0 : undefined;
            const projected = rollover === undefined || growth === undefined ? undefined :
                current ? live?.projected : Math.round(rollover * (1 + growth / 100));
            return { automatic, rollover, growth, projected, active,
                units: saved?.units ?? (current ? live?.groups : units.get(year)?.get(key)),
                fee: feesByYear.has(year) ? feesByYear.get(year)?.get(key) : saved?.fee ?? (current ? input?.fee : undefined) };
        }
    }).sort((a, b) => order.compare(a.cohort.curriculum, b.cohort.curriculum) ||
        order.compare(a.cohort.grade, b.cohort.grade) || order.compare(a.cohort.mode, b.cohort.mode));
    return { targetYear, history, years, planYears, feesByYear, records };
}

export function revenue(row: WorksheetRow, year: number) {
    const { projected, fee } = row.annual(year);
    if (projected === 0) return 0;
    return projected === undefined || fee === undefined ? undefined : projected * fee;
}

export function missingFeeCount(rows: WorksheetRow[], year: number) {
    return rows.filter(row => {
        const { projected, fee } = row.annual(year);
        return (projected ?? 0) > 0 && fee === undefined;
    }).length;
}

export function summarizeRevenue(rows: WorksheetRow[], year: number, pendingRollover = false) {
    const amount = rows.reduce<number | undefined>((total, row) => {
        const projectedRevenue = revenue(row, year);
        return projectedRevenue === undefined ? total : (total ?? 0) + projectedRevenue;
    }, undefined);
    const hasMissingFee = missingFeeCount(rows, year) > 0;
    const hasMissingCount = rows.some(row => row.annual(year).active && row.annual(year).projected === undefined);
    return { amount, incomplete: hasMissingFee || hasMissingCount || pendingRollover };
}
