import { Fragment, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { aggregateTerm3, cohortKey, rolloverDestination, type generateLearnerProjection } from '../utils/learnerProjections';
import type { Assumption, Cohort, LearnerProjection, Snapshot } from '../utils/learnerProjectionSchema';
import type { HistoricRow } from './HistoricLearnerNumbers';
import SoftDropdown from './SoftDropdown';
import { AcademicColourLabel } from './AcademicColours';

type ColumnGroup = 'rollover' | 'year' | 'number' | 'percent' | 'average' | 'manual' | 'capacity' | 'fees';
const defaultCollapsed: ColumnGroup[] = ['number', 'percent', 'average', 'fees'];
const groupToggle = 'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600';
const rolloverCell = 'border-b border-teal-100 bg-teal-50/80 px-2.5 py-1.5 dark:border-teal-900 dark:bg-teal-950/60';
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

export default function LearnerGrowthTable({ rawRows, results, plan, search, editable, targets, onRollover, onChange }: {
    rawRows: HistoricRow[];
    results: Result[];
    plan: LearnerProjection;
    search: string;
    editable: boolean;
    targets: Map<string, Cohort>;
    onRollover: (source: Snapshot, destination: Snapshot['destination']) => void;
    onChange: (row: Cohort, input: Partial<Assumption>) => void;
}) {
    const worksheetId = useId();
    const viewport = useRef<HTMLDivElement>(null);
    const manualHeading = useRef<HTMLTableCellElement>(null);
    const [collapsed, setCollapsed] = useState<ColumnGroup[]>(defaultCollapsed);
    function toggle(group: ColumnGroup) {
        setCollapsed(previous => previous.includes(group) ? previous.filter(id => id !== group) : [...previous, group]);
    }
    function showManualColumns() {
        setCollapsed(previous => previous.filter(group => group !== 'manual'));
        requestAnimationFrame(() => {
            const container = viewport.current;
            const heading = manualHeading.current;
            if (!container || !heading) return;
            const pinnedWidth = container.querySelector('thead th')?.getBoundingClientRect().width ?? 0;
            container.scrollTo({ left: container.scrollLeft + heading.getBoundingClientRect().left -
                container.getBoundingClientRect().left - pinnedWidth, behavior: 'smooth' });
        });
    }

    const { history, cohorts } = useMemo(() => yearlyCounts(rawRows, plan.sourceYear), [rawRows, plan.sourceYear]);
    const years = [...new Set([...history.keys(), plan.sourceYear])].sort((a, b) => a - b);
    const changeYears = years.slice(1);
    const assumptions = new Map<string, Assumption>(plan.assumptions.map(row => [cohortKey(row), row]));
    const matched = new Map<string, Result>(results.map(row => [cohortKey(row), row]));
    const all = new Map<string, Cohort>(cohorts);
    const sources = new Map<string, Snapshot>(plan.baseline.map(row => [cohortKey(row), row]));
    for (const [key, source] of sources) all.set(key, source);
    const destinationOptions = [...targets.entries()].sort(([, a], [, b]) => order.compare(label(a), label(b)))
        .map(([value, row]) => ({ value, label: label(row) }));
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
    const groups: { id: ColumnGroup; title: string; columns: string[]; colour: string }[] = [
        { id: 'rollover', title: 'Rollover', columns: ['Destination from this grade', 'Incoming learners'], colour: 'bg-teal-100 dark:bg-teal-900' },
        { id: 'year', title: 'Historical counts', columns: years.map(String), colour: 'bg-blue-50 dark:bg-blue-950' },
        { id: 'number', title: 'Growth in numbers', columns: changeYears.map(String), colour: 'bg-slate-100 dark:bg-slate-800' },
        { id: 'percent', title: 'Growth in %', columns: changeYears.map(String), colour: 'bg-slate-100 dark:bg-slate-800' },
        { id: 'average', title: 'Average growth', columns: ['Average growth %', 'Average growth × rollover'], colour: 'bg-teal-50 dark:bg-teal-950' },
        { id: 'manual', title: `Manual projection · ${targetYear}`, columns: ['Growth %', 'New learners', 'Calculated', 'Manual total', String(targetYear)], colour: 'bg-rose-50 dark:bg-rose-950' },
        { id: 'capacity', title: 'Allocation capacity', columns: ['Units', 'Seats', 'Without seats'], colour: 'bg-amber-50 dark:bg-amber-950' },
        { id: 'fees', title: 'Fees and revenue', columns: ['Fee per learner', 'Estimated revenue'], colour: 'bg-slate-100 dark:bg-slate-800' },
    ];
    const availableGroups = groups.filter(group => group.columns.length > 0);
    const visibleGroups = availableGroups.filter(group => !collapsed.includes(group.id));
    const columnCount = 4 + visibleGroups.reduce((sum, group) => sum + group.columns.length, 0);
    function subtotal(title: string, entries: typeof rows, strong = false, grand = false) {
        const result = totals(entries, years);
        const h = new Map(years.map((year, index) => [year, result.history[index]]));
        const numbers: Record<ColumnGroup, string[]> = {
            rollover: ['—', value(result.projection.rollover)],
            year: result.history.map(value),
            number: changeYears.map(year => value(change(h.get(year), h.get(year - 1)))),
            percent: changeYears.map(year => rate(changePercent(h.get(year), h.get(year - 1)))),
            average: ['—', '—'],
            manual: ['—', '—', '—', '—', value(result.projection.projected)],
            capacity: [value(result.projection.groups), value(result.projection.capacity), value(result.projection.unplaced)],
            fees: ['—', money(result.revenue)],
        };
        return <tr className={strong ? 'bg-slate-100 font-semibold dark:bg-slate-800' : 'bg-slate-50 font-medium dark:bg-slate-800/60'}>
            <th colSpan={4} scope="row" className="sticky left-0 bg-inherit px-3 py-1.5 text-left">{title}</th>
            {visibleGroups.flatMap(group => numbers[group.id].map((entry, index) =>
                <td key={`${group.id}-${index}`} aria-label={grand && group.id === 'manual' && index === 4 ? `${entry} projected learners` : undefined} className={group.id === 'rollover' ? rolloverCell + ' text-right' : cell}>{entry}</td>))}
        </tr>;
    }

    return <>
      <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-800/30">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">Column groups</h4>
            <div className="flex flex-wrap items-center gap-3 text-xs">
                <button type="button" className="text-brand-primary hover:underline dark:text-rose-300" onClick={() => setCollapsed([])}>Expand all</button>
                <button type="button" className="text-brand-primary hover:underline dark:text-rose-300" onClick={() => setCollapsed([...defaultCollapsed])}>Reset view</button>
                <button type="button" className="text-brand-primary hover:underline dark:text-rose-300" onClick={showManualColumns}>Jump to manual growth</button>
            </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
            {availableGroups.map(group => {
                const expanded = !collapsed.includes(group.id);
                return <button key={group.id} type="button" className={`${groupToggle} ${expanded ?
                    `${group.colour} border-slate-300 text-slate-900 dark:border-slate-600 dark:text-slate-100` :
                    'border-dashed border-slate-300 bg-white text-slate-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-400'}`}
                    aria-expanded={expanded} aria-controls={worksheetId} onClick={() => toggle(group.id)}>
                    <span aria-hidden="true">{expanded ? '−' : '+'}</span>{group.title}
                </button>;
            })}
        </div>
      </div>
      <div id={worksheetId} ref={viewport} className="max-h-[var(--workspace-table-height,calc(100dvh-16rem))] overflow-auto rounded-lg border border-slate-200 dark:border-slate-700" tabIndex={0} role="region" aria-label="Learner growth worksheet">
        <table aria-label="Learner growth worksheet" className="w-max min-w-full border-separate border-spacing-0 text-xs tabular-nums">
            <thead className="sticky top-0 z-10 bg-white dark:bg-slate-900">
                <tr className="text-sm">
                    {['Curriculum', 'Grade', 'Mode', 'Class'].map((heading, index) => <th key={heading} rowSpan={2} scope="col"
                        className={headings + (index === 0 ? ' sticky left-0 z-[1] max-w-48 bg-brand-navy text-white' : ' bg-brand-navy text-white')}>{heading}</th>)}
                    {visibleGroups.map(group => <th key={group.title} ref={group.id === 'manual' ? manualHeading : undefined} colSpan={group.columns.length} scope="colgroup"
                        className={`${headings} ${group.colour} border-l`}>{group.title}</th>)}
                </tr>
                <tr>{visibleGroups.flatMap(group => group.columns.map((heading, index) => <th key={`${group.title}-${index}`} scope="col"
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
                            const source = sources.get(key);
                            const destination = source && rolloverDestination(source, targets);
                            const rolloverChoices = [
                                { value: 'auto', label: source?.destination !== undefined ? 'Use automatic rollover' :
                                    destination ? `Auto · ${label(destination)}` : destination === null ? 'Auto · graduates' : 'Needs destination' },
                                { value: 'graduate', label: 'Graduates or leaves' },
                                ...(source?.destination && !targets.has(cohortKey(source.destination)) ?
                                    [{ value: cohortKey(source.destination), label: `${label(source.destination)} · unavailable` }] : []),
                                ...destinationOptions,
                            ];
                            const cells: Record<ColumnGroup, ReactNode[]> = {
                                rollover: [source ? <div className="w-52 text-left">
                                    <SoftDropdown wrap label={`Rollover destination for ${label(source)}`} disabled={!editable}
                                        value={source.destination === undefined ? 'auto' : source.destination === null ? 'graduate' : cohortKey(source.destination)}
                                        options={rolloverChoices}
                                        onChange={value => onRollover(source, value === 'graduate' ? null : targets.get(value))}
                                        className={destination === undefined || (destination && !targets.has(cohortKey(destination))) ?
                                            'border-amber-500 dark:border-amber-500' : 'border-teal-300 dark:border-teal-700'} />
                                </div> : '—', value(projection?.rollover)],
                                year: counts.map(value),
                                number: changes.map(value),
                                percent: rates.map(rate),
                                average: [rate(average), value(projection && average !== undefined ? Math.round(projection.rollover * (1 + average / 100)) : undefined)],
                                manual: [manualInput('growth', 'Growth percent', 0), manualInput('entrants', 'New learners', 0),
                                    value(projection?.calculated), manualInput('manual', 'Manual total'), value(projection?.projected)],
                                capacity: [value(projection?.groups), value(projection?.capacity), value(projection?.unplaced)],
                                fees: [manualInput('fee', 'Fee per learner'), money(revenue)],
                            };
                            return <tr key={key} className="odd:bg-white even:bg-slate-50 hover:bg-blue-50 dark:odd:bg-slate-900 dark:even:bg-slate-900/60 dark:hover:bg-slate-800">
                                <th scope="row" className="sticky left-0 z-[1] max-w-48 border-b border-slate-100 bg-inherit px-3 py-1.5 text-left font-medium dark:border-slate-800">
                                    <AcademicColourLabel kind="curriculum" value={row.curriculum}>{row.curriculum}</AcademicColourLabel>
                                </th>
                                <td className={cell}>{row.grade}</td><td className={cell + ' text-left'}><AcademicColourLabel kind="mode" value={row.mode}>{row.mode}</AcademicColourLabel></td>
                                <td className={cell}>—</td>
                                {visibleGroups.flatMap(group => cells[group.id].map((content, index) => <td key={`${group.id}-${index}`}
                                    className={group.id === 'rollover' ? rolloverCell + (index === 1 ? ' text-right font-semibold' : '') :
                                        cell + (group.id === 'manual' && (index === 0 || index === 4) ? ' bg-rose-50 dark:bg-rose-950/50' :
                                            group.id === 'capacity' && index === 2 && projection?.unplaced ? ' font-semibold text-amber-800 dark:text-amber-300' : '')}>
                                    {content}
                                </td>))}

                            </tr>;
                        })}
                        {subtotal(`Grade ${grade} total`, entries)}
                    </Fragment>)}
                    {subtotal(`${curriculum} total`, [...grades.values()].flat(), true)}
                </Fragment>)}
                {rows.length ? subtotal('Grand total', rows, true, true) : <tr><td colSpan={columnCount} className="p-5 text-center">No cohorts to display.</td></tr>}
            </tbody>
        </table>
      </div>
    </>;
}
