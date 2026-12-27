import { Fragment, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { aggregateTerm3, cohortKey, curriculumKey, historicPredecessor, rolloverDestination, type generateLearnerProjection } from '../utils/learnerProjections';
import type { Assumption, Cohort, LearnerProjection, Snapshot } from '../utils/learnerProjectionSchema';
import type { HistoricRow } from './HistoricLearnerNumbers';
import SoftDropdown from './SoftDropdown';
import { useAcademicPalette } from './AcademicColours';
import { displayColour } from '../utils/academicColours';
import { curriculumColourKey } from '../utils/curriculumCodes';
import SettingsDialog from './SettingsDialog';
import { writeCsvRows } from '../utils/subjectPeriods2027';
import type { SetupRow } from '../utils/academicSetup2027';

const fallbackColours = ['#2563eb', '#0d9488', '#9333ea', '#b45309', '#be185d'];
type Result = ReturnType<typeof generateLearnerProjection>['rows'][number];
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const integer = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
const rand = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 2 });
const cell = 'whitespace-nowrap border-b border-slate-100 px-2.5 py-1.5 text-right dark:border-slate-800';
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

type WorksheetRow = {
    key: string;
    cohort: Cohort;
    source?: Snapshot;
    actual: (year: number) => number | undefined;
    annual: (year: number) => { units?: number; fee?: number; rollover?: number; automatic?: number; growth?: number; projected?: number; active: boolean };
    needsDestination: boolean;
    settings?: Assumption;
};

type Column = {
    id: string;
    label: string;
    read: (row: WorksheetRow) => number | undefined;
    kind?: 'rollover' | 'growth' | 'units' | 'fee' | 'total' | 'revenue';
    year: number;
    format?: (number?: number) => string;
    summary?: (rows: WorksheetRow[]) => number | undefined;
};

const sum = (rows: WorksheetRow[], read: Column['read']) =>
    rows.reduce<number | undefined>((total, row) => {
        const count = read(row);
        return count === undefined ? total : (total ?? 0) + count;
    }, undefined);
function revenue(row: WorksheetRow, year: number) {
    const { projected, fee } = row.annual(year);
    if (projected === 0) return 0;
    return projected === undefined || fee === undefined ? undefined : projected * fee;
}

function missingFeeCount(rows: WorksheetRow[], year: number) {
    return rows.filter(row => {
        const { projected, fee } = row.annual(year);
        return (projected ?? 0) > 0 && fee === undefined;
    }).length;
}

const button = 'rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800';
const field = 'min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-900';
const referenceColours: Record<string, string> = {
    bic: '#0B2042', caps: '#8D1D4B', integratedcurriculum: '#846929', islamicstudies: '#647184',
};

export default function LearnerGrowthTable({ curricula, missingRollovers, onSearch, rawRows, results, plan, search, editable, targets, onRollover, onChange, onOpenFees }: {
    curricula: SetupRow[];
    missingRollovers: number;
    onSearch: (search: string) => void;
    rawRows: HistoricRow[];
    results: Result[];
    plan: LearnerProjection;
    search: string;
    editable: boolean;
    targets: Map<string, Cohort>;
    onRollover: (source: Snapshot, destination: Snapshot['destination']) => void;
    onChange: (row: Cohort, input: Partial<Assumption>) => void;
    onOpenFees: (year: number) => void;
}) {
    const { palette } = useAcademicPalette();
    const [curriculumFilter, setCurriculumFilter] = useState('');
    const [yearFilter, setYearFilter] = useState(0);
    const [manualOnly, setManualOnly] = useState(false);
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const [collapsed, setCollapsed] = useState<string[]>([]);
    const [ruleHelp, setRuleHelp] = useState(false);
    const viewport = useRef<HTMLDivElement>(null);
    const revenueHeader = useRef<HTMLButtonElement>(null);
    const targetYear = plan.sourceYear + 1;
    const { history, cohorts, units } = useMemo(() => yearlyCounts(rawRows, plan.sourceYear), [rawRows, plan.sourceYear]);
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
    const selectedYear = planYears.includes(yearFilter) ? yearFilter : 0;
    const visibleYears = selectedYear ? [selectedYear] : planYears;
    const focusYear = visibleYears[visibleYears.length - 1];
    const annualYears = selectedYear ? [selectedYear] : [...new Set([...years, targetYear, ...feesByYear.keys(), ...plan.assumptions.flatMap(row =>
        Object.keys(row.annual ?? {}).map(Number).filter(year => year <= targetYear))])].sort((a, b) => a - b);
    function colourFor(curriculum: string, index: number) {
        const code = curriculumKey(curriculum);
        const configured = curricula.find(row => curriculumKey(row.CurriculumName) === code);
        return displayColour(palette, 'curriculum', configured ? curriculumColourKey(configured) : curriculum)
            ?? referenceColours[code] ?? fallbackColours[index % fallbackColours.length];
    }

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
    const curriculumNames = [...new Set(records.map(row => row.cohort.curriculum))];
    const query = search.trim().toLowerCase();
    const requiresManual = (row: WorksheetRow, year: number) => {
        const annual = row.annual(year);
        return annual.active && annual.automatic === undefined;
    };
    const visible = records.filter(row =>
        (!curriculumFilter || row.cohort.curriculum === curriculumFilter) &&
        (!query || label(row.cohort).toLowerCase().includes(query) || `grade ${row.cohort.grade.toLowerCase()}`.includes(query)) &&
        (!manualOnly || visibleYears.some(year => requiresManual(row, year) || (year === targetYear && row.needsDestination))));
    const groups = new Map<string, Map<string, WorksheetRow[]>>();
    for (const row of visible) {
        const grades = groups.get(row.cohort.curriculum) ?? new Map<string, WorksheetRow[]>();
        const entries = grades.get(row.cohort.grade) ?? [];
        entries.push(row);
        grades.set(row.cohort.grade, entries);
        groups.set(row.cohort.curriculum, grades);
    }

    const section = (title: string, columns: Column[], tone = '') => ({ title, columns, tone });
    const annualColumn = (year: number, kind: 'rollover' | 'growth' | 'units' | 'fee' | 'total', name = String(year)): Column => ({
        id: `${kind}-${year}`, year, kind, label: name,
        read: row => kind === 'total' ? row.annual(year).projected : row.annual(year)[kind],
        format: kind === 'fee' ? money : kind === 'growth' ? rate : value,
    });
    const sections = [
        section('Current learners', years.map(year => ({ id: `actual-${year}`, label: String(year), year, read: row => row.actual(year) }))),
        section('Rollover', visibleYears.map(year => annualColumn(year, 'rollover'))),
        section('Growth', years.filter(year => history.has(year - 1) && (!selectedYear || year === Math.min(selectedYear, plan.sourceYear))).flatMap(year => {
            const growth = (a?: number, b?: number) => changePercent(a, b);
            return [false, true].map(isRate => ({
                id: `${isRate ? 'rate' : 'change'}-${year}`, year, label: `${year} ${isRate ? '%' : 'Number'}`, format: isRate ? rate : value,
                read: row => (isRate ? growth : change)(row.actual(year), row.actual(year - 1)),
                summary: entries => (isRate ? growth : change)(sum(entries, row => row.actual(year)), sum(entries, row => row.actual(year - 1))),
            }));
        })),
        section('Projection', visibleYears.flatMap(year => [annualColumn(year, 'growth', `${year} %`), annualColumn(year, 'total', `${year} total`)]), 'bg-[#8d1d4b]'),
        section('No. of units', annualYears.map(year => annualColumn(year, 'units')), 'bg-[#846929]'),
        section('Fees / learner', annualYears.map(year => annualColumn(year, 'fee'))),
        section('Projected revenue', visibleYears.map(year => ({
            id: `revenue-${year}`, year, kind: 'revenue', label: String(year),
            read: row => revenue(row, year), format: money,
        })), 'bg-teal-800'),
    ];
    const exportColumns = sections.flatMap(group => group.columns);
    const visibleSections = sections.map(group => ({
        ...group,
        columns: collapsed.includes(group.title) || !group.columns.length
            ? [{ id: `placeholder-${group.title}`, label: '—', year: focusYear, read: () => undefined } as Column]
            : group.columns,
    }));
    const columns = visibleSections.flatMap(group => group.columns);
    const open = (key: string) => expanded[key] ?? true;
    const toggle = (key: string) => setExpanded(state => ({ ...state, [key]: !open(key) }));
    const destinations = [...targets].map(([value, cohort]) => ({ value, label: label(cohort) }));
    const dataColumns = columns.length + 1;

    function edit(row: WorksheetRow, column: Column, entered?: number) {
        if (column.kind === 'growth' && column.year === targetYear) {
            onChange(row.cohort, { growth: entered ?? 0 });
            return;
        }
        const annual = { ...row.settings?.annual, [column.year]: {
            ...row.settings?.annual?.[column.year], [column.kind!]: entered,
        } };
        onChange(row.cohort, { annual });
    }

    function displayCell(row: WorksheetRow, column: Column) {
        const current = column.read(row);
        const formatter = column.format ?? value;
        const annual = row.annual(column.year);
        const manual = column.kind === 'rollover' && requiresManual(row, column.year);
        const acceptsInput = manual || (column.kind === 'growth' && annual.active) || column.kind === 'units';
        if (column.kind === 'fee') return <span aria-label={`Fee per learner for ${label(row.cohort)} in ${column.year}`}>{formatter(current)}</span>;
        if (!acceptsInput) return <span className={column.kind === 'total' ? 'font-bold' : ''}>{formatter(current)}</span>;
        const names = { rollover: 'Incoming rollover', growth: 'Growth percent', units: 'Units' };
        const name = names[column.kind as keyof typeof names];
        const yearSuffix = column.kind === 'growth' && column.year === targetYear ? '' : ` in ${column.year}`;
        return <input type="number" aria-label={`${name} for ${label(row.cohort)}${yearSuffix}`} disabled={!editable}
            min={column.kind === 'growth' ? -100 : 0} max={column.kind === 'growth' ? 10000 : 999999}
            step={column.kind === 'growth' ? 'any' : 1} aria-invalid={manual && current === undefined || undefined}
            data-needs-rollover={manual && current === undefined || undefined} value={current ?? ''} placeholder="—"
            className={input + (manual ? ' !border-amber-600 !bg-amber-100 !text-amber-950' : '')}
            onChange={event => {
                const next = event.target.value;
                if (event.target.validity.valid) edit(row, column, next === '' ? undefined : Number(next));
            }} />;
    }

    function details(row: WorksheetRow) {
        const id = `mode:${row.key}`;
        if (!expanded[id]) return null;
        const source = row.source;
        const destination = source && rolloverDestination(source, targets);
        return <tr className="bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-200">
            <th className={sticky + ' px-4 py-2 font-medium'}>Rollover &amp; calculation details</th>
            <td className="px-4 py-2" colSpan={dataColumns - 1}>
                {visibleYears.map(year => {
                    const annual = row.annual(year);
                    return <p key={year}><b>{year}</b> · {!annual.active ? 'Historical only' :
                        annual.rollover === undefined ? 'Manual rollover required' :
                        `${annual.automatic === undefined ? 'Manual' : 'Automatic'} · ${value(annual.rollover)} × (1 + ${rate(annual.growth)}) = ${value(annual.projected)} learners`}</p>;
                })}
                {source && <div className="my-1 max-w-64" data-needs-rollover={row.needsDestination || undefined}>
                    <SoftDropdown label={`Rollover destination for ${label(source)}`} disabled={!editable}
                        value={source.destination === undefined ? 'auto' : source.destination === null ? 'graduate' : cohortKey(source.destination)}
                        options={[
                            { value: 'auto', label: source.destination !== undefined ? 'Use automatic rollover' :
                                destination ? `Auto → ${destination.grade}` : destination === null ? 'Auto · graduates' : 'Needs destination' },
                            { value: 'graduate', label: 'Graduates or leaves' },
                            ...destinations,
                        ]}
                        onChange={next => onRollover(source, next === 'graduate' ? null : targets.get(next))} />
                </div>}
            </td>
        </tr>;
    }

    function summary(title: string, entries: WorksheetRow[], titleCell: ReactNode, className: string, style?: CSSProperties) {
        return <tr className={className} style={style}>
            <th scope="row" className={sticky + ' px-3 py-2.5'}>{titleCell}</th>
            {columns.map(column => {
                const total = column.kind === 'fee' || column.kind === 'growth' ? undefined :
                    column.summary ? column.summary(entries) : sum(entries, column.read);
                const formatted = (column.format ?? value)(total);
                const incompleteRevenue = column.kind === 'revenue' && (missingFeeCount(entries, column.year) > 0 ||
                    entries.some(row => row.annual(column.year).active && row.annual(column.year).projected === undefined) ||
                    (title === 'Grand total' && column.year === targetYear && missingRollovers > 0));
                const totalLabel = title === 'Grand total' && column.kind === 'total' && column.year === focusYear
                    ? `${formatted} projected learners`
                    : column.kind === 'revenue' ? `${title} · ${column.year} projected revenue · ${formatted}${incompleteRevenue ? ' · incomplete' : ''}` : undefined;
                return <td key={column.id} className={cell} aria-label={totalLabel}>
                    {formatted}{incompleteRevenue && <sup className="ml-0.5" aria-hidden="true">*</sup>}
                </td>;
            })}
        </tr>;
    }

    function setGroups(isOpen: boolean) {
        setExpanded(Object.fromEntries([...groups].flatMap(([curriculum, grades]) => [
            [`curriculum:${curriculum}`, isOpen], ...[...grades.keys()].map(grade => [`grade:${curriculum}:${grade}`, isOpen]),
        ])));
    }

    function reviewMissing() {
        setCurriculumFilter('');
        setYearFilter(targetYear);
        setManualOnly(true);
        setCollapsed(groups => groups.filter(title => title !== 'Rollover'));
        onSearch('');
        setExpanded(Object.fromEntries(records.filter(row => row.needsDestination).map(row => [`mode:${row.key}`, true])));
        requestAnimationFrame(() => {
            const control = viewport.current?.querySelector<HTMLElement>('input[data-needs-rollover], [data-needs-rollover] button');
            control?.scrollIntoView({ block: 'center', inline: 'center' });
            control?.focus({ preventScroll: true });
        });
    }

    function showRevenue() {
        setCollapsed(current => current.filter(title => title !== 'Projected revenue'));
        requestAnimationFrame(() => {
            revenueHeader.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
            revenueHeader.current?.focus({ preventScroll: true });
        });
    }

    function exportCsv() {
        const csv = writeCsvRows([
            ['Curriculum', 'Grade', 'Mode', ...sections.flatMap(group => group.columns.map(column => `${group.title} ${column.label}`))],
            ...visible.map(row => [row.cohort.curriculum, row.cohort.grade, row.cohort.mode, ...exportColumns.map(column => String(column.read(row) ?? ''))]),
        ]);
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        link.download = 'Learner_Growth_Projection.csv';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }

    const sticky = 'sticky left-0 z-[1] w-52 min-w-52 max-w-52 bg-inherit text-left whitespace-normal';
    const pending = visible.filter(row => requiresManual(row, focusYear) && row.annual(focusYear).rollover === undefined).length;
    const feeGaps = missingFeeCount(visible, focusYear);
    const revenueYearsWithGaps = visibleYears.filter(year => missingFeeCount(visible, year) ||
        visible.some(row => row.annual(year).active && row.annual(year).projected === undefined) ||
        (year === targetYear && missingRollovers > 0));
    const currentCount = sum(visible, row => row.actual(plan.sourceYear));
    const cards = [
        [`Current learners · ${plan.sourceYear}`, value(currentCount)],
        [`Rollover · ${focusYear}`, value(sum(visible, row => row.annual(focusYear).rollover))],
        [`Projected learners · ${focusYear}`, value(sum(visible, row => row.annual(focusYear).projected))],
        [`Projected revenue · ${focusYear}`, money(sum(visible, row => revenue(row, focusYear)))],
        ['Manual rollover required', value(pending)],
    ];
    return <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-brand-navy dark:text-white">Learner Growth &amp; Projection</h2>
            <div className="flex gap-2">
                <button className={button} onClick={() => setRuleHelp(true)}>Calculation rules</button>
                <button className={button + ' bg-brand-navy text-white hover:!bg-slate-700'} onClick={exportCsv}>↓ Export CSV</button>
            </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
            {cards.map(([name, count], index) => {
                const style = `rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900 ${index === 4 && pending ? 'border-amber-400' : ''}`;
                const content = <><span className="block text-xs text-slate-600 dark:text-slate-300">{name}</span><strong className="text-xl tabular-nums">{count}</strong></>;
                if (index !== 3) return <div key={name} className={style}>{content}</div>;
                return <button key={name} type="button" onClick={showRevenue} className={style + ' border-l-[3px] border-l-teal-600 text-left dark:border-l-teal-400'}>
                    <span className="flex items-center justify-between gap-2"><span>{content}</span><span aria-hidden="true" className="text-teal-700 dark:text-teal-300">→</span></span>
                    {revenueYearsWithGaps.includes(focusYear) && <span className="block text-xs text-amber-800 dark:text-amber-300">Incomplete estimate</span>}
                </button>;
            })}
        </div>
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-2.5 dark:border-slate-700">
                <input className={field} type="search" aria-label="Filter projection rows" placeholder="Search curriculum, grade or mode" value={search} onChange={event => { onSearch(event.target.value); setExpanded({}); }} />
                <select className={field} aria-label="Filter by curriculum" value={curriculumFilter} onChange={event => { setCurriculumFilter(event.target.value); setExpanded({}); }}>
                    <option value="">All curricula</option>{curriculumNames.map(name => <option key={name}>{name}</option>)}
                </select>
                <select className={field} aria-label="Planning year" value={selectedYear} onChange={event => setYearFilter(Number(event.target.value))}>
                    <option value={0}>All years</option>{planYears.map(year => <option key={year} value={year}>{year} plan</option>)}
                </select>
                <button className={button + (manualOnly ? ' bg-amber-100 text-amber-950 dark:bg-amber-200' : '')} aria-pressed={manualOnly} onClick={() => { setManualOnly(value => !value); setExpanded({}); }}>Manual rollover only</button>
                <div className="ml-auto flex gap-2"><button className={button} onClick={() => setGroups(true)}>Expand all</button><button className={button} onClick={() => setGroups(false)}>Collapse all</button></div>
                <div className="flex w-full flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300" aria-label="Worksheet legend">
                    {curriculumNames.map((name, index) => <span key={name} className="inline-flex items-center gap-1.5">
                        <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colourFor(name, index) }} />{name}
                    </span>)}
                    <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-full border border-amber-500 bg-amber-100" />Manual rollover</span>
                </div>
                {revenueYearsWithGaps.length > 0 && <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                    <span>* Revenue for {revenueYearsWithGaps.join(', ')} is incomplete because some projected counts or fees are missing.</span>
                    {feeGaps > 0 && <button type="button" className={button} onClick={() => onOpenFees(focusYear)}>Review {focusYear} fees</button>}
                </div>}
                {missingRollovers > 0 && <button className="w-full rounded-md bg-amber-100 px-2.5 py-1.5 text-left text-xs font-semibold text-amber-950" onClick={reviewMissing}>
                    Review {missingRollovers} missing rollover {missingRollovers === 1 ? 'entry' : 'entries'} → Current projection totals are partial.
                </button>}
            </div>
            <div ref={viewport} className="max-h-[var(--workspace-table-height,calc(100dvh-20rem))] overflow-auto" tabIndex={0} role="region" aria-label="Learner growth worksheet">
                <table aria-label="Learner growth worksheet" className="w-max min-w-full border-separate border-spacing-0 text-xs tabular-nums">
                    <thead className="sticky top-0 z-10 bg-brand-navy text-white">
                        <tr><th rowSpan={2} className={sticky + ' px-3 py-2'} scope="col">Curriculum / Grade / Mode</th>
                            {visibleSections.map(group => <th key={group.title} colSpan={group.columns.length} scope="colgroup" className={`border-l border-white/25 px-2 py-2 ${group.tone}`}>
                                <button type="button" ref={group.title === 'Projected revenue' ? revenueHeader : undefined} className="whitespace-nowrap rounded px-1 focus-visible:outline focus-visible:outline-white"
                                    aria-expanded={!collapsed.includes(group.title)}
                                    onClick={() => setCollapsed(previous => previous.includes(group.title)
                                        ? previous.filter(title => title !== group.title) : [...previous, group.title])}>
                                    <span aria-hidden="true">{collapsed.includes(group.title) ? '▸' : '▾'} </span>{group.title}
                                </button>
                            </th>)}
                        </tr>
                        <tr>{visibleSections.flatMap(group => group.columns.map((column, index) => <th key={column.id} scope="col" className={`whitespace-nowrap border-t border-white/20 px-2 py-1.5 ${group.tone} ${index === 0 ? 'border-l' : ''}`}>{column.label}</th>))}</tr>
                    </thead>
                    <tbody>
                        {[...groups].map(([curriculum, grades]) => {
                            const colourStyle = { '--row-colour': colourFor(curriculum, curriculumNames.indexOf(curriculum)) } as CSSProperties;
                            const curriculumId = `curriculum:${curriculum}`;
                            return <Fragment key={curriculum}>
                                {summary(curriculum, [...grades.values()].flat(), <button aria-expanded={open(curriculumId)} onClick={() => toggle(curriculumId)}>{open(curriculumId) ? '▾' : '▸'} {curriculum}</button>,
                                    'bg-[color-mix(in_srgb,var(--row-colour)_72%,#0b2042)] font-bold text-white', colourStyle)}
                                {open(curriculumId) && [...grades].map(([grade, entries]) => {
                                    const id = `grade:${curriculum}:${grade}`;
                                    return <Fragment key={id}>
                                        {summary(id, entries, <button className="pl-3" aria-expanded={open(id)} onClick={() => toggle(id)}>{open(id) ? '▾' : '▸'} Grade {grade}</button>,
                                            'bg-[color-mix(in_srgb,var(--row-colour)_19%,white)] font-semibold dark:bg-[color-mix(in_srgb,var(--row-colour)_35%,#0f172a)]', colourStyle)}
                                        {open(id) && entries.map(row => <Fragment key={row.key}>
                                            <tr style={colourStyle} className="bg-[color-mix(in_srgb,var(--row-colour)_8%,white)] dark:bg-[color-mix(in_srgb,var(--row-colour)_20%,#0f172a)]">
                                                <th className={sticky + ' px-3 py-2 font-medium'} scope="row">
                                                    <button className="pl-6 text-left" aria-expanded={Boolean(expanded[`mode:${row.key}`])}
                                                        onClick={() => setExpanded(state => ({ ...state, [`mode:${row.key}`]: !state[`mode:${row.key}`] }))}>
                                                        {expanded[`mode:${row.key}`] ? '▾' : '▸'} {row.cohort.mode}{row.needsDestination && <span className="ml-1 text-amber-700 dark:text-amber-400">!</span>}
                                                    </button>
                                                </th>
                                                {columns.map(column => <td key={column.id} className={cell}>{displayCell(row, column)}</td>)}
                                            </tr>
                                            {details(row)}
                                        </Fragment>)}
                                    </Fragment>;
                                })}
                            </Fragment>;
                        })}
                        {!visible.length && <tr><td colSpan={dataColumns} className="p-5">No matching records</td></tr>}
                    </tbody>
                    <tfoot className="sticky bottom-0 z-[2] bg-brand-navy text-white">
                        {summary('Grand total', visible, 'Total · selected records', 'bg-brand-navy font-bold')}
                    </tfoot>
                </table>
            </div>
            <p className="px-3 py-2 text-xs text-slate-600 dark:text-slate-300">{visible.length} of {records.length} curriculum / grade / mode records</p>
        </section>
        {ruleHelp && <SettingsDialog title="Calculation rules" onClose={() => setRuleHelp(false)}>
            <ul className="list-disc space-y-2 pl-5 text-sm">
                <li>Rollover uses the preceding grade’s enrolment in the same curriculum and mode. Amber cells accept manual counts where a match is missing.</li>
                <li>Growth compares each year with the preceding year. Percentage growth requires a nonzero starting count.</li>
                <li>Projection multiplies rollover by one plus the growth rate and rounds to the nearest learner.</li>
                <li>Projected revenue is projected learners multiplied by the fee per learner. Totals sum the amounts for the selected rows. An asterisk marks an incomplete estimate.</li>
            </ul>
        </SettingsDialog>}
    </div>;
}
