import { Fragment, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { aggregateTerm3, cohortKey, curriculumKey, rolloverDestination, type generateLearnerProjection } from '../utils/learnerProjections';
import type { AnnualInput, Assumption, Cohort, LearnerProjection, Snapshot } from '../utils/learnerProjectionSchema';
import type { HistoricRow } from './HistoricLearnerNumbers';
import SoftDropdown from './SoftDropdown';
import { AcademicColourLabel, useAcademicPalette } from './AcademicColours';
import { displayColour } from '../utils/academicColours';
import { curriculumColourKey } from '../utils/curriculumCodes';
import type { SetupRow } from '../utils/academicSetup2027';

type ColumnGroup = 'rollover' | 'year' | 'number' | 'percent' | 'projection' | 'units' | 'fees';
const compactColumns: ColumnGroup[] = ['number', 'percent', 'units', 'fees'];
const groupToggle = 'inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600';
const rolloverCell = 'border-b border-teal-200/50 px-2.5 py-1.5 dark:border-teal-800/50';
const required = 'bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100';
const fallbackColours = ['#2563eb', '#0d9488', '#9333ea', '#b45309', '#be185d'];
type Result = ReturnType<typeof generateLearnerProjection>['rows'][number];
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const integer = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
const rand = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 2 });
const cell = 'whitespace-nowrap border-b border-slate-100 px-2.5 py-1.5 text-right dark:border-slate-800';
const identityColumns = ['sticky left-0 z-[1] w-36 max-w-36 break-words', 'lg:sticky lg:left-36 lg:z-[1] lg:w-24 lg:max-w-24', 'lg:sticky lg:left-60 lg:z-[1]'];
const headings = 'border-b border-slate-200 px-2.5 py-2 text-center whitespace-nowrap dark:border-slate-700';
const input = 'w-[5.5rem] rounded border border-slate-300/80 bg-white/80 px-1.5 py-1 text-right focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600 disabled:opacity-70 dark:border-slate-600 dark:bg-slate-900/70';
const value = (n?: number) => n === undefined ? '—' : integer.format(n);
const rate = (n?: number) => n === undefined || !Number.isFinite(n) ? '—' : percent.format(n / 100);
const money = (n?: number) => n === undefined ? '—' : rand.format(n);
const change = (current?: number, previous?: number) => current === undefined || previous === undefined ? undefined : current - previous;
const changePercent = (current?: number, previous?: number) => previous ? ((change(current, previous) ?? NaN) / previous) * 100 : undefined;
const label = (row: Cohort) => [row.curriculum, row.grade, row.mode].join(' · ');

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

function sumKnown(values: (number | undefined)[]) {
    return values.reduce<number | undefined>((sum, current) =>
        current === undefined ? sum : (sum ?? 0) + current, undefined);
}

export default function LearnerGrowthTable({ curricula, missingRollovers, clearSearch, rawRows, results, plan, search, editable, targets, onRollover, onChange }: {
    curricula: SetupRow[];
    missingRollovers: number;
    clearSearch: () => void;
    rawRows: HistoricRow[];
    results: Result[];
    plan: LearnerProjection;
    search: string;
    editable: boolean;
    targets: Map<string, Cohort>;
    onRollover: (source: Snapshot, destination: Snapshot['destination']) => void;
    onChange: (row: Cohort, input: Partial<Assumption>) => void;
}) {
    const { palette } = useAcademicPalette();
    const colourKeys = new Map(curricula.map(row => [curriculumKey(row.CurriculumName), curriculumColourKey(row)]));
    const worksheetId = useId();
    const viewport = useRef<HTMLDivElement>(null);
    const projectionHeading = useRef<HTMLTableCellElement>(null);
    const [collapsed, setCollapsed] = useState<ColumnGroup[]>([]);
    function toggle(group: ColumnGroup) {
        setCollapsed(previous => previous.includes(group) ? previous.filter(id => id !== group) : [...previous, group]);
    }
    function showProjection() {
        setCollapsed(previous => previous.filter(group => group !== 'projection'));
        requestAnimationFrame(() => {
            const container = viewport.current as HTMLDivElement | null;
            const heading = projectionHeading.current;
            if (!container || !heading) return;
            const pinnedWidth = Array.from(container.querySelectorAll('thead th[rowspan]')).reduce((width, column) =>
                getComputedStyle(column).position === 'sticky' ? width + column.getBoundingClientRect().width : width, 0);
            container.scrollTo({ left: container.scrollLeft + heading.getBoundingClientRect().left -
                container.getBoundingClientRect().left - pinnedWidth, behavior: 'smooth' });
        });
    }

    function showRequired() {
        clearSearch();
        setCollapsed(previous => previous.filter(group => group !== 'rollover'));
        requestAnimationFrame(() => {
            const control = viewport.current?.querySelector<HTMLElement>('[data-needs-rollover] :is(button, input)');
            control?.scrollIntoView({ block: 'center', inline: 'center' });
            control?.focus({ preventScroll: true });
        });
    }

    const { history, cohorts, units } = useMemo(() => yearlyCounts(rawRows, plan.sourceYear), [rawRows, plan.sourceYear]);
    const years = [...new Set([...history.keys(), plan.sourceYear])].sort((a, b) => a - b);
    const changeYears = years.filter(year => history.has(year - 1));
    const targetYear = plan.sourceYear + 1;
    const annualYears = [...new Set([...years, targetYear, ...plan.assumptions.flatMap(row =>
        Object.keys(row.annual ?? {}).map(Number).filter(year => year <= targetYear))])].sort((a, b) => a - b);
    const assumptions = new Map<string, Assumption>(plan.assumptions.map(row => [cohortKey(row), row]));
    const matched = new Map<string, Result>(results.map(row => [cohortKey(row), row]));
    const all = new Map<string, Cohort>(cohorts);
    const sources = new Map<string, Snapshot>(plan.baseline.map(row => [cohortKey(row), row]));
    for (const [key, source] of sources) all.set(key, source);
    const destinationOptions = [...targets.entries()].sort(([, a], [, b]) => order.compare(label(a), label(b)))
        .map(([value, row]) => ({ value, label: label(row) }));
    for (const row of results) all.set(cohortKey(row), row);
    const curriculumOrder = [...new Set([...all.values()].map(row => curriculumKey(row.curriculum)))].sort();
    const rows = [...all].filter(([, row]) => label(row).toLowerCase().includes(search.trim().toLowerCase())).map(([key, row]) => {
        const actual = years.map(year => history.get(year)?.get(key));
        const changes = changeYears.map(year => change(history.get(year)?.get(key), history.get(year - 1)?.get(key)));
        const rates = changeYears.map(year => changePercent(history.get(year)?.get(key), history.get(year - 1)?.get(key)));
        const projection = matched.get(key);
        const input = assumptions.get(key);
        const annual = annualYears.map(year => {
            const saved = input?.annual?.[year];
            const isProjection = year === targetYear;
            const unitCount = saved?.units ?? (isProjection ? projection?.groups : units.get(year)?.get(key));
            const fee = saved?.fee ?? (isProjection ? input?.fee : undefined);
            const learners = isProjection ? projection?.projected : history.get(year)?.get(key);
            const revenue = fee !== undefined && learners !== undefined ? fee * learners : undefined;
            return { year, unitCount, fee, revenue };
        });
        return { key, row, history: actual, changes, rates, projection, input, annual };
    }).sort((a, b) => order.compare(a.row.curriculum, b.row.curriculum) || order.compare(a.row.grade, b.row.grade) || order.compare(a.row.mode, b.row.mode));
    const sections = new Map<string, Map<string, typeof rows>>();
    for (const row of rows) {
        const grades = sections.get(row.row.curriculum) ?? new Map<string, typeof rows>();
        const grade = grades.get(row.row.grade) ?? [];
        grade.push(row);
        grades.set(row.row.grade, grade);
        sections.set(row.row.curriculum, grades);
    }

    const groups: { id: ColumnGroup; title: string; columns: string[]; colour: string }[] = [
        { id: 'year', title: 'Current learners', columns: years.map(String), colour: 'bg-blue-50 dark:bg-blue-950' },
        { id: 'rollover', title: 'Rollover', columns: [`Next grade · ${targetYear}`, 'Incoming learners'], colour: 'bg-teal-100 dark:bg-teal-900' },
        { id: 'number', title: 'Growth in numbers', columns: changeYears.map(String), colour: 'bg-slate-100 dark:bg-slate-800' },
        { id: 'percent', title: 'Growth in %', columns: changeYears.map(String), colour: 'bg-slate-100 dark:bg-slate-800' },
        { id: 'projection', title: `Projection · ${targetYear}`, columns: ['Growth %', 'Total learners'], colour: 'bg-rose-50 dark:bg-rose-950' },
        { id: 'units', title: 'Number of units', columns: annualYears.map(String), colour: 'bg-amber-50 dark:bg-amber-950' },
        { id: 'fees', title: 'Fees per learner (R)', columns: annualYears.map(String), colour: 'bg-indigo-50 dark:bg-indigo-950' },
    ];
    const availableGroups = groups.filter(group => group.columns.length > 0);
    const visibleGroups = availableGroups.filter(group => !collapsed.includes(group.id));
    const columnCount = 3 + visibleGroups.reduce((sum, group) => sum + group.columns.length, 0);
    function subtotal(title: string, entries: typeof rows, strong = false, grand = false) {
        const h = new Map(years.map((year, index) => [year, sumKnown(entries.map(row => row.history[index]))]));
        const numbers: Record<ColumnGroup, string[]> = {
            year: years.map(year => value(h.get(year))),
            rollover: ['—', value(sumKnown(entries.map(row => row.projection?.rollover)))],
            number: changeYears.map(year => value(change(h.get(year), h.get(year - 1)))),
            percent: changeYears.map(year => rate(changePercent(h.get(year), h.get(year - 1)))),
            projection: ['—', value(sumKnown(entries.map(row => row.projection?.projected)))],
            units: annualYears.map((_, index) => value(sumKnown(entries.map(row => row.annual[index].unitCount)))),
            fees: annualYears.map((_, index) => money(sumKnown(entries.map(row => row.annual[index].revenue)))),
        };
        return <tr className={strong ? 'bg-slate-100 font-semibold dark:bg-slate-800' : 'bg-slate-50 font-medium dark:bg-slate-800/60'}>
            <th colSpan={3} scope="row" className="lg:sticky lg:left-0 bg-inherit px-3 py-1.5 text-left">{title}</th>
            {visibleGroups.flatMap(group => numbers[group.id].map((entry, index) =>
                <td key={`${group.id}-${index}`} title={group.id === 'fees' ? `Estimated revenue for ${annualYears[index]} using recorded fees` : undefined}
                    aria-label={grand && group.id === 'projection' && index === 1 ? `${entry} projected learners` : undefined} className={group.id === 'rollover' ? rolloverCell + ' text-right' : cell}>{entry}</td>))}
        </tr>;
    }

    return <>
      <div className="mb-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2 dark:border-slate-700 dark:bg-slate-800/30">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            {missingRollovers > 0 ? <button type="button" onClick={showRequired}
                className={`${required} rounded-md px-2 py-1 text-xs font-semibold`}>
                Review {missingRollovers} missing rollover {missingRollovers === 1 ? 'entry' : 'entries'} →
            </button> : <h4 className="text-sm font-semibold">Column groups</h4>}
            <div className="flex flex-wrap items-center gap-3 text-xs">
                <button type="button" className="text-brand-primary hover:underline dark:text-rose-300" onClick={() => setCollapsed([])}>Expand all</button>
                <button type="button" className="text-brand-primary hover:underline dark:text-rose-300" onClick={() => setCollapsed([...compactColumns])}>Compact view</button>
                <button type="button" className="text-brand-primary hover:underline dark:text-rose-300" onClick={showProjection}>Jump to projection</button>
            </div>
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1">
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
      {visibleGroups.some(group => group.id === 'fees') && <p className="mb-1 text-xs text-slate-600 dark:text-slate-300">
          Fee totals show revenue for recorded fees.
      </p>}
      <div id={worksheetId} ref={viewport} className="max-h-[var(--workspace-table-height,calc(100dvh-16rem))] overflow-auto rounded-lg border border-slate-200 dark:border-slate-700" tabIndex={0} role="region" aria-label="Learner growth worksheet">
        <table aria-label="Learner growth worksheet" className="w-max min-w-full border-separate border-spacing-0 text-xs tabular-nums">
            <thead className="sticky top-0 z-10 bg-white dark:bg-slate-900">
                <tr className="text-sm">
                    {['Curriculum', 'Grade', 'Mode'].map((heading, index) => <th key={heading} rowSpan={2} scope="col"
                        className={headings + ' bg-brand-navy text-white ' + identityColumns[index]}>{heading}</th>)}
                    {visibleGroups.map(group => <th key={group.title} ref={group.id === 'projection' ? projectionHeading : undefined} colSpan={group.columns.length} scope="colgroup"
                        className={`${headings} ${group.colour} border-l`}>{group.title}</th>)}
                </tr>
                <tr>{visibleGroups.flatMap(group => group.columns.map((heading, index) => <th key={`${group.title}-${index}`} scope="col"
                    className={`${headings} ${group.colour} ${index === 0 ? 'border-l' : ''}`}>{heading}</th>))}</tr>
            </thead>
            <tbody>
                {[...sections].map(([curriculum, grades]) => {
                    const colourKey = colourKeys.get(curriculumKey(curriculum)) ?? curriculum;
                    const colour = displayColour(palette, 'curriculum', colourKey) ?? displayColour(palette, 'curriculum', curriculum)
                        ?? fallbackColours[curriculumOrder.indexOf(curriculumKey(curriculum)) % fallbackColours.length];
                    return <Fragment key={curriculum}>
                    {[...grades].map(([grade, entries]) => <Fragment key={grade}>
                        {entries.map(({ key, row, history: counts, changes, rates, projection, input: settings, annual }) => {
                            function editAnnual(year: number, changes: Partial<AnnualInput>) {
                                const annual = { ...settings?.annual, [year]: { ...settings?.annual?.[year], ...changes } };
                                onChange(row, { annual, ...(year === targetYear && 'fee' in changes ? { fee: undefined } : {}) });
                            }
                            function annualInput(year: number, field: 'units' | 'fee' | 'rollover', current?: number) {
                                const missing = field === 'rollover' && projection?.needsRollover;
                                const name = { units: 'Units', fee: 'Fee per learner', rollover: 'Incoming rollover' }[field];
                                return <input type="number" min={0} max={field === 'fee' ? 99999999 : 999999}
                                    step={field === 'fee' ? '0.01' : 1} className={input + (missing ? ' !border-amber-600' : '')} disabled={!editable}
                                    title={missing ? 'Enter the incoming count, including 0 if there are no learners.' : undefined}
                                    required={field === 'rollover'} aria-invalid={missing || undefined} placeholder={missing ? 'Required' : '—'}
                                    aria-label={`${name} for ${label(row)} in ${year}`} value={current ?? ''}
                                    onChange={event => {
                                        const fieldValue = event.target.value === '' ? undefined : Number(event.target.value);
                                        if (fieldValue === undefined || event.target.validity.valid) editAnnual(year, { [field]: fieldValue });
                                    }} />;
                            }
                            const source = sources.get(key);
                            const destination = source && rolloverDestination(source, targets);
                            const rolloverChoices = [
                                { value: 'auto', label: source?.destination !== undefined ? 'Use automatic rollover' :
                                    destination ? `Auto → ${destination.grade}` : destination === null ? 'Auto · graduates' : 'Needs destination' },
                                { value: 'graduate', label: 'Graduates or leaves' },
                                ...(source?.destination && !targets.has(cohortKey(source.destination)) ?
                                    [{ value: cohortKey(source.destination), label: `${label(source.destination)} · unavailable` }] : []),
                                ...destinationOptions,
                            ];
                            const needsDestination = !!source?.learners && (destination === undefined ||
                                (destination !== null && !targets.has(cohortKey(destination))));
                            const incoming = projection && (projection.automatic !== undefined
                                ? value(projection.automatic)
                                : annualInput(targetYear, 'rollover', projection.needsRollover ? undefined : projection.rollover));
                            const cells: Record<ColumnGroup, ReactNode[]> = {
                                year: counts.map(value),
                                rollover: [source ? <div className="w-44 text-left font-normal" title={destination ? label(destination) : undefined}>
                                    <SoftDropdown wrap={!!source.destination} label={`Rollover destination for ${label(source)}`} disabled={!editable}
                                        value={source.destination === undefined ? 'auto' : source.destination === null ? 'graduate' : cohortKey(source.destination)}
                                        options={rolloverChoices}
                                        onChange={value => onRollover(source, value === 'graduate' ? null : targets.get(value))}
                                        className={needsDestination ? 'border-amber-500 dark:border-amber-500' : 'border-teal-300 dark:border-teal-700'} />
                                </div> : '—', incoming ?? '—'],
                                number: changes.map(value),
                                percent: rates.map(rate),
                                projection: [projection ? <input type="number" min={-100} max={10000} step="any"
                                    className={input} disabled={!editable} aria-label={`Growth percent for ${label(row)}`}
                                    placeholder="0" value={settings?.growth || ''}
                                    onChange={event => {
                                        if (event.target.validity.valid) onChange(row, { growth: Number(event.target.value) });
                                    }} /> : '—', projection?.needsRollover ? '—' : value(projection?.projected)],
                                units: annual.map(({year, unitCount}) => annualInput(year, 'units', unitCount)),
                                fees: annual.map(({year, fee}) => annualInput(year, 'fee', fee)),
                            };
                            return <tr key={key} style={{ '--row-colour': colour } as CSSProperties}
                                className="bg-[color-mix(in_srgb,var(--row-colour)_11%,white)] dark:bg-[color-mix(in_srgb,var(--row-colour)_22%,#0f172a)]">
                                <th scope="row" style={{ borderLeftColor: colour }} className={identityColumns[0] + ' border-b border-l-4 border-slate-100 bg-inherit px-3 py-1.5 text-left font-medium dark:border-slate-800'}>
                                    {row.curriculum}
                                </th>
                                <td className={identityColumns[1] + ' border-b border-slate-100 bg-inherit px-2 py-1 text-center dark:border-slate-800'}>{row.grade}</td>
                                <td className={identityColumns[2] + ' max-w-36 border-b border-slate-100 bg-inherit px-2 py-1 text-left dark:border-slate-800'}><AcademicColourLabel kind="mode" value={row.mode}>{row.mode}</AcademicColourLabel></td>
                                {visibleGroups.flatMap(group => cells[group.id].map((content, index) => {
                                    const missing = group.id === 'rollover' && (index === 0 ? needsDestination : projection?.needsRollover);
                                    const emphasis = group.id === 'projection' && index === 1 ? ' font-bold text-sm' : '';
                                    return <td key={`${group.id}-${index}`} data-needs-rollover={missing || undefined}
                                        className={group.id === 'rollover' ? rolloverCell + ' text-right font-semibold ' + (missing ? required : '') : cell + emphasis}>
                                        {content}
                                    </td>;
                                }))}
                            </tr>;
                        })}
                        {subtotal(`Grade ${grade} total`, entries)}
                    </Fragment>)}
                    {subtotal(`${curriculum} total`, [...grades.values()].flat(), true)}
                </Fragment>;
                })}
                {rows.length ? subtotal('Grand total', rows, true, true) : <tr><td colSpan={columnCount} className="p-5 text-center">No cohorts to display.</td></tr>}
            </tbody>
        </table>
      </div>
    </>;
}
