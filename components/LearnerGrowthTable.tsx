import { Fragment, useMemo, useRef } from 'react';
import { aggregateTerm3, cohortKey, type generateLearnerProjection } from '../utils/learnerProjections';
import type { Assumption, Cohort, LearnerProjection } from '../utils/learnerProjectionSchema';
import type { HistoricRow } from './HistoricLearnerNumbers';
import { AcademicColourLabel } from './AcademicColours';

type Result = ReturnType<typeof generateLearnerProjection>['rows'][number];
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const integer = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
const rand = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 2 });
const cell = 'whitespace-nowrap border-b border-slate-100 px-2.5 py-1.5 text-right dark:border-slate-800';
const headings = 'border-b border-slate-200 px-2.5 py-2 text-center whitespace-nowrap dark:border-slate-700';
const input = 'w-[5.5rem] rounded border border-rose-200 bg-white px-1.5 py-1 text-right disabled:opacity-70 dark:border-slate-600 dark:bg-slate-900';
const value = (n?: number) => n === undefined ? '—' : integer.format(n);
const rate = (n?: number) => n === undefined || !Number.isFinite(n) ? '—' : percent.format(n / 100);
const money = (n?: number) => n === undefined ? '—' : rand.format(n);
const change = (current?: number, previous?: number) => current === undefined || previous === undefined ? undefined : current - previous;
const changePercent = (current?: number, previous?: number) => previous ? ((change(current, previous) ?? NaN) / previous) * 100 : undefined;
const label = (row: Cohort) => [row.curriculum, row.grade, row.mode].join(' · ');

function yearlyCounts(rows: HistoricRow[], sourceYear: number) {
    const history = new Map<number, Map<string, number>>();
    const cohorts = new Map<string, Cohort>();
    const byYear = new Map<number, HistoricRow[]>();
    for (const row of rows) {
        if (row.year > sourceYear) continue;
        const items = byYear.get(row.year) ?? [];
        items.push(row);
        byYear.set(row.year, items);
    }
    for (const [year, entries] of byYear) {
        const counts = new Map<string, number>();
        for (const row of aggregateTerm3(entries)) {
            const key = cohortKey(row);
            counts.set(key, row.learners);
            cohorts.set(key, row);
        }
        history.set(year, counts);
    }
    return { history, cohorts };
}

function totals(rows: { history: (number | undefined)[]; projection?: Result; revenue?: number }[], years: number[]) {
    const history = years.map((_, index) => rows.reduce<number | undefined>((sum, row) => row.history[index] === undefined
        ? sum : (sum ?? 0) + row.history[index]!, undefined));
    const projection = rows.reduce((sum, row) => ({
        rollover: sum.rollover + (row.projection?.rollover ?? 0), projected: sum.projected + (row.projection?.projected ?? 0),
        groups: sum.groups + (row.projection?.groups ?? 0), capacity: sum.capacity + (row.projection?.capacity ?? 0),
        unplaced: sum.unplaced + (row.projection?.unplaced ?? 0),
    }), { rollover: 0, projected: 0, groups: 0, capacity: 0, unplaced: 0 });
    const revenue = rows.reduce<number | undefined>((sum, row) => row.revenue === undefined ? sum : (sum ?? 0) + row.revenue, undefined);
    return { history, projection, revenue };
}

export default function LearnerGrowthTable({ rawRows, results, plan, search, editable, onChange }: {
    rawRows: HistoricRow[];
    results: Result[];
    plan: LearnerProjection;
    search: string;
    editable: boolean;
    onChange: (row: Cohort, input: Partial<Assumption>) => void;
}) {
    const viewport = useRef<HTMLDivElement>(null);
    const manualHeading = useRef<HTMLTableCellElement>(null);
    function showManualColumns() {
        const container = viewport.current;
        const heading = manualHeading.current;
        if (!container || !heading) return;
        const pinnedWidth = container.querySelector('thead th')?.getBoundingClientRect().width ?? 0;
        container.scrollTo({ left: container.scrollLeft + heading.getBoundingClientRect().left -
            container.getBoundingClientRect().left - pinnedWidth, behavior: 'smooth' });
    }

    const { history, cohorts } = useMemo(() => yearlyCounts(rawRows, plan.sourceYear), [rawRows, plan.sourceYear]);
    const years = [...new Set([...history.keys(), plan.sourceYear])].sort((a, b) => a - b);
    const changeYears = years.slice(1);
    const assumptions = new Map<string, Assumption>(plan.assumptions.map(row => [cohortKey(row), row]));
    const matched = new Map<string, Result>(results.map(row => [cohortKey(row), row]));
    const all = new Map<string, Cohort>(cohorts);
    for (const row of results) all.set(cohortKey(row), row);
    const rows = [...all].filter(([, row]) => label(row).toLowerCase().includes(search.trim().toLowerCase())).map(([key, row]) => {
        const actual = years.map(year => history.get(year)?.get(key));
        const changes = changeYears.map((year, index) => change(actual[index + 1], history.get(year - 1)?.get(key)));
        const rates = changeYears.map((year, index) => changePercent(actual[index + 1], history.get(year - 1)?.get(key)));
        const usable = rates.filter(n => n !== undefined && Number.isFinite(n));
        const average = usable.length ? usable.reduce((sum, entry) => sum + entry!, 0) / usable.length : undefined;
        const projection = matched.get(key);
        const input = assumptions.get(key);
        return { key, row, history: actual, changes, rates, average, projection, input,
            revenue: input?.fee !== undefined && projection ? projection.projected * input.fee : undefined };
    }).sort((a, b) => order.compare(a.row.curriculum, b.row.curriculum) || order.compare(a.row.grade, b.row.grade) || order.compare(a.row.mode, b.row.mode));
    const sections = new Map<string, Map<string, typeof rows>>();
    for (const row of rows) {
        const grades = sections.get(row.row.curriculum) ?? new Map<string, typeof rows>();
        const grade = grades.get(row.row.grade) ?? [];
        grade.push(row);
        grades.set(row.row.grade, grade);
        sections.set(row.row.curriculum, grades);
    }

    const targetYear = plan.sourceYear + 1;
    const sectionsByColumn = [
        { title: 'Year', columns: years.map(String), colour: 'bg-blue-50 dark:bg-blue-950' },
        { title: 'Growth in numbers', columns: changeYears.map(String), colour: 'bg-slate-100 dark:bg-slate-800' },
        { title: 'Growth in %', columns: changeYears.map(String), colour: 'bg-slate-100 dark:bg-slate-800' },
        { title: 'Rollover', columns: [String(targetYear)], colour: 'bg-teal-50 dark:bg-teal-950' },
        { title: 'Average growth', columns: ['Average growth %', 'Average growth × rollover'], colour: 'bg-teal-50 dark:bg-teal-950' },
        { title: 'Manual projection', columns: ['Growth %', 'New learners', 'Calculated', 'Manual total', String(targetYear)], colour: 'bg-rose-50 dark:bg-rose-950' },
        { title: 'Allocation capacity', columns: ['Units', 'Seats', 'Without seats'], colour: 'bg-amber-50 dark:bg-amber-950' },
        { title: 'Fees and revenue', columns: ['Fee per learner', 'Estimated revenue'], colour: 'bg-slate-100 dark:bg-slate-800' },
    ].filter(group => group.columns.length > 0);
    const columnCount = 4 + sectionsByColumn.reduce((sum, group) => sum + group.columns.length, 0);
    function subtotal(title: string, entries: typeof rows, strong = false) {
        const result = totals(entries, years);
        const h = new Map(years.map((year, index) => [year, result.history[index]]));
        const numbers = [
            ...result.history.map(value),
            ...changeYears.map(year => value(change(h.get(year), h.get(year - 1)))),
            ...changeYears.map(year => rate(changePercent(h.get(year), h.get(year - 1)))),
            value(result.projection.rollover), '—', '—', '—', '—', '—', '—',
            value(result.projection.projected), value(result.projection.groups), value(result.projection.capacity),
            value(result.projection.unplaced), '—', money(result.revenue),
        ];
        return <tr className={strong ? 'bg-slate-100 font-semibold dark:bg-slate-800' : 'bg-slate-50 font-medium dark:bg-slate-800/60'}>
            <th colSpan={4} scope="row" className="sticky left-0 bg-inherit px-3 py-1.5 text-left">{title}</th>
            {numbers.map((entry, index) => <td key={index} className={cell}>{entry}</td>)}
        </tr>;
    }

    return <>
      {rows.length > 0 && <div className="mb-2 flex flex-wrap gap-3 text-sm">
        <button type="button" className="text-brand-primary hover:underline dark:text-rose-300"
            onClick={() => viewport.current?.scrollTo({ left: 0, behavior: 'smooth' })}>Show historical columns</button>
        <button type="button" className="text-brand-primary hover:underline dark:text-rose-300" onClick={showManualColumns}>Jump to manual growth</button>
      </div>}
      <div ref={viewport} className="max-h-[34rem] overflow-auto rounded-lg border border-slate-200 dark:border-slate-700" tabIndex={0} role="region" aria-label="Learner growth worksheet">
        <table aria-label="Learner growth worksheet" className="w-max min-w-full border-separate border-spacing-0 text-xs tabular-nums">
            <thead className="sticky top-0 z-10 bg-white dark:bg-slate-900">
                <tr className="text-sm">
                    {['Curriculum', 'Grade', 'Mode', 'Class'].map((heading, index) => <th key={heading} rowSpan={2} scope="col"
                        className={headings + (index === 0 ? ' sticky left-0 z-[1] max-w-48 bg-brand-navy text-white' : ' bg-brand-navy text-white')}>{heading}</th>)}
                    {sectionsByColumn.map(group => <th key={group.title} ref={group.title === 'Manual projection' ? manualHeading : undefined} colSpan={group.columns.length} scope="colgroup"
                        className={`${headings} ${group.colour} border-l`}>{group.title}</th>)}
                </tr>
                <tr>{sectionsByColumn.flatMap(group => group.columns.map((heading, index) => <th key={`${group.title}-${index}`} scope="col"
                    className={`${headings} ${group.colour} ${index === 0 ? 'border-l' : ''}`}>{heading}</th>))}</tr>
            </thead>
            <tbody>
                {[...sections].map(([curriculum, grades]) => <Fragment key={curriculum}>
                    {[...grades].map(([grade, entries]) => <Fragment key={grade}>
                        {entries.map(({ key, row, history: counts, changes, rates, average, projection, input: assumptions, revenue }) => {
                            const manualInput = (field: 'growth' | 'entrants' | 'manual' | 'fee', description: string, fallback?: number) => projection ?
                                <input type="number" min={field === 'growth' ? -100 : 0} max={field === 'growth' ? 10000 : field === 'fee' ? 99999999 : 999999}
                                    step={field === 'growth' || field === 'fee' ? 'any' : 1} className={input} disabled={!editable}
                                    aria-label={`${description} for ${label(row)}`} value={assumptions?.[field] ?? fallback ?? ''}
                                    onChange={event => onChange(row, { [field]: event.target.value === '' ? fallback : Number(event.target.value) })} /> : '—';
                            return <tr key={key} className="odd:bg-white even:bg-slate-50 hover:bg-blue-50 dark:odd:bg-slate-900 dark:even:bg-slate-900/60 dark:hover:bg-slate-800">
                                <th scope="row" className="sticky left-0 z-[1] max-w-48 border-b border-slate-100 bg-inherit px-3 py-1.5 text-left font-medium dark:border-slate-800">
                                    <AcademicColourLabel kind="curriculum" value={row.curriculum}>{row.curriculum}</AcademicColourLabel>
                                </th>
                                <td className={cell}>{row.grade}</td><td className={cell + ' text-left'}><AcademicColourLabel kind="mode" value={row.mode}>{row.mode}</AcademicColourLabel></td>
                                <td className={cell}>—</td>
                                {[...counts.map(value), ...changes.map(value), ...rates.map(n => Number.isFinite(n) ? rate(n) : '—')].map((n, i) => <td key={i} className={cell}>{n}</td>)}
                                <td className={cell + ' bg-teal-50 font-semibold dark:bg-teal-950/60'}>{value(projection?.rollover)}</td>
                                <td className={cell}>{rate(average)}</td>
                                <td className={cell}>{value(projection && average !== undefined ? Math.round(projection.rollover * (1 + average / 100)) : undefined)}</td>
                                <td className={cell + ' bg-rose-50 dark:bg-rose-950/50'}>{manualInput('growth', 'Growth percent', 0)}</td>
                                <td className={cell}>{manualInput('entrants', 'New learners', 0)}</td>
                                <td className={cell}>{value(projection?.calculated)}</td>
                                <td className={cell}>{manualInput('manual', 'Manual total')}</td>
                                <td className={cell + ' bg-rose-50 font-semibold dark:bg-rose-950/50'}>{value(projection?.projected)}</td>
                                <td className={cell}>{value(projection?.groups)}</td><td className={cell}>{value(projection?.capacity)}</td>
                                <td className={cell + (projection?.unplaced ? ' font-semibold text-amber-800 dark:text-amber-300' : '')}>{value(projection?.unplaced)}</td>
                                <td className={cell}>{manualInput('fee', 'Fee per learner')}</td><td className={cell}>{money(revenue)}</td>
                            </tr>;
                        })}
                        {subtotal(`Grade ${grade} total`, entries)}
                    </Fragment>)}
                    {subtotal(`${curriculum} total`, [...grades.values()].flat(), true)}
                </Fragment>)}
                {rows.length ? subtotal('Grand total', rows, true) : <tr><td colSpan={columnCount} className="p-5 text-center">No cohorts to display.</td></tr>}
            </tbody>
        </table>
      </div>
    </>;
}
