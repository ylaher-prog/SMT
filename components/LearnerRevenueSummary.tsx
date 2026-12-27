import { RevenueInsights } from './PlanningInsights';
import { useMemo } from 'react';
import { buildLearnerGrowthModel, formatProjectedMoney, summarizeRevenue, type GrowthResults, type WorksheetRow } from '../utils/learnerGrowthModel';
import type { Cohort, LearnerProjection } from '../utils/learnerProjectionSchema';
import { writeCsvRows } from '../utils/subjectPeriods2027';
import type { HistoricRow } from './HistoricLearnerNumbers';

type Estimate = ReturnType<typeof summarizeRevenue>;
const status = (estimate: Estimate) => estimate.incomplete ? 'Incomplete' : estimate.amount === undefined ? 'No estimate' : 'Complete';

export default function LearnerRevenueSummary({ rawRows, plan, results, targets, pendingRollover, hasDraft, openInput, onOpenGrowth }: {
    rawRows: HistoricRow[];
    plan: LearnerProjection;
    results: GrowthResults;
    targets: Map<string, Cohort>;
    pendingRollover: boolean;
    hasDraft: boolean;
    openInput: (year: number, label: string, fees: boolean, key?: string) => void;
    onOpenGrowth: () => void;
}) {
    const { targetYear, planYears, records }: ReturnType<typeof buildLearnerGrowthModel> = useMemo(
        () => buildLearnerGrowthModel(rawRows, plan, results, targets), [rawRows, plan, results, targets]);
    const active = records.filter(record => record.needsDestination || planYears.some(year => record.annual(year).active));
    const groups = new Map<string, WorksheetRow[]>();
    for (const record of active) {
        const name = record.cohort.curriculum;
        const entries = groups.get(name) ?? [];
        entries.push(record);
        groups.set(name, entries);
    }
    const rows = [...groups].map(([name, entries]) => ({
        name,
        estimates: planYears.map(year => summarizeRevenue(entries, year, year === targetYear &&
            entries.some(entry => entry.needsDestination))),
    }));
    const totals = planYears.map(year => summarizeRevenue(active, year, year === targetYear && pendingRollover));

    function exportCsv() {
        const amounts = (estimates: Estimate[]) => estimates.flatMap(estimate => [
            estimate.amount?.toFixed(2) ?? '', status(estimate),
        ]);
        const csv = writeCsvRows([
            ['Curriculum', ...planYears.flatMap(year => [year + ' projected revenue (ZAR)', year + ' status'])],
            ...rows.map(row => [/^[\s]*[=+@-]/.test(row.name) ? "'" + row.name : row.name, ...amounts(row.estimates)]),
            ['Grand total', ...amounts(totals)],
        ]);
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'Learner_Revenue_Summary.csv';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function yearCells(name: string, estimates: Estimate[]) {
        return estimates.map((estimate, index) => <td key={planYears[index]}
            aria-label={[name, planYears[index], formatProjectedMoney(estimate.amount), status(estimate)].join(' · ')}
            className="min-w-36 whitespace-nowrap border-b border-slate-200 px-4 py-3 text-right tabular-nums dark:border-slate-700">
            <span className="font-semibold">{formatProjectedMoney(estimate.amount)}</span>
            {estimate.incomplete && <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-950">Incomplete</span>}
        </td>);
    }

    const action = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600';
    return <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <header className="academic-stage-surface flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-700">
            <div>
                <h2 className="text-xl font-bold">Revenue Summary</h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Compare projected revenue in rand by curriculum across the years in this plan.</p>
                {hasDraft && <p className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-300">Includes unsaved projection edits.</p>}
            </div>
            <div className="flex gap-2">
                <button type="button" className={action} onClick={onOpenGrowth}>Open Learner Growth</button>
                <button type="button" className="rounded-lg bg-brand-primary px-3 py-2 text-sm font-semibold text-white"
                    onClick={exportCsv}>Export revenue CSV</button>
            </div>
        </header>
        <RevenueInsights years={planYears} records={active} totals={totals} pending={pendingRollover} open={openInput} />
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Revenue comparison">
            <table aria-label="Projected revenue by curriculum and year" className="w-full border-separate border-spacing-0 text-sm">
                <thead className="bg-brand-navy text-white">
                    <tr>
                        <th scope="col" className="sticky left-0 z-[1] min-w-44 bg-inherit px-4 py-2.5 text-left">Curriculum</th>
                        {planYears.map(year => <th scope="col" key={year} className="px-4 py-2.5 text-right">{year}</th>)}
                    </tr>
                </thead>
                <tbody>
                    {rows.map(row => <tr key={row.name} className="odd:bg-white even:bg-slate-50 dark:odd:bg-slate-900 dark:even:bg-slate-800">
                        <th scope="row" className="sticky left-0 z-[1] border-b border-slate-200 bg-inherit px-4 py-3 text-left font-medium dark:border-slate-700">{row.name}</th>
                        {yearCells(row.name, row.estimates)}
                    </tr>)}
                    {!rows.length && <tr><td colSpan={planYears.length + 1} className="px-4 py-5 text-sm">Open Learner Growth to prepare a projection for this setup.</td></tr>}
                </tbody>
                <tfoot className="bg-teal-950 text-white">
                    <tr><th scope="row" className="sticky left-0 z-[1] bg-inherit px-4 py-3 text-left">Grand total</th>{yearCells('Grand total', totals)}</tr>
                </tfoot>
            </table>
        </div>
        {totals.some(estimate => estimate.incomplete) && <p className="px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
            Incomplete totals include the amounts currently calculable. Review missing fees, counts or rollover destinations in Learner Growth.
        </p>}
    </section>;
}
