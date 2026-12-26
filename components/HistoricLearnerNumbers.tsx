import { useId, useRef, useState } from 'react';
import { aggregateTerm3, cohortKey } from '../utils/learnerProjections';
import { AcademicColourLabel } from './AcademicColours';
import { term3RowSchema, type Cohort, type Term3Row } from '../utils/learnerProjectionSchema';

const columns = [
    ['year', 'Year'], ['grade', 'Grade'], ['curriculum', 'Curriculum'], ['mode', 'Mode'], ['group', 'Class'], ['learners', 'Learners'],
] as const;
const field = 'w-full rounded-md border border-slate-300 bg-transparent px-2.5 py-2 text-sm dark:border-slate-600';
const blank = { year: '', curriculum: '', grade: '', mode: '', group: '', learners: '' };

const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const format = new Intl.NumberFormat();
type SortKey = typeof columns[number][0];
type HistoricRow = Term3Row & { year: number };
const accents = ['#2563EB', '#0F766E', '#7C3AED', '#B45309', '#BE185D'];
function accent(value: string) {
    const hash = Array.from(value.toLowerCase()).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0);
    return accents[hash % accents.length];
}

export default function HistoricLearnerNumbers({ rows, sourceYear, cohorts, editable, onChange }: {
    rows: HistoricRow[];
    cohorts: Cohort[];
    sourceYear: number;
    editable: boolean;
    onChange: (rows: HistoricRow[]) => void;
}) {
    const prefix = useId();
    const [values, setValues] = useState({ ...blank, year: String(sourceYear) });
    const [yearFilter, setYearFilter] = useState('');
    const [editId, setEditId] = useState<string>();
    const [error, setError] = useState('');
    const [search, setSearch] = useState('');
    const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({ key: 'year', ascending: false });
    const editor = useRef<HTMLFormElement>(null);
    const query = search.trim().toLowerCase();
    const years = [...new Set(rows.map(row => row.year))].sort((a, b) => b - a);
    const chosenYear = years.includes(Number(yearFilter)) ? yearFilter : '';
    const yearRows = chosenYear ? rows.filter(row => row.year === Number(chosenYear)) : rows;
    const visible = yearRows.filter(row => [row.year, row.grade, row.curriculum, row.mode, row.group || 'Cohort total'].join(' ').toLowerCase().includes(query));
    visible.sort((a, b) => order.compare(String(a[sort.key] ?? ''), String(b[sort.key] ?? '')) * (sort.ascending ? 1 : -1));
    const suggestions = [...cohorts, ...rows];
    const total = chosenYear ? aggregateTerm3(yearRows).reduce((sum, row) => sum + row.learners, 0) : undefined;

    function submit() {
        const year = Number(values.year);
        const parsed = term3RowSchema.safeParse({ ...values, year, id: editId ?? crypto.randomUUID(), learners: Number(values.learners) });
        if (!parsed.success || !values.learners.trim()) { setError('Enter a valid year, curriculum, grade, delivery mode and a whole learner count.'); return; }
        const row: HistoricRow = { ...parsed.data, year };
        const duplicate = row.group && rows.some(existing => existing.id !== row.id && existing.year === row.year && cohortKey(existing) === cohortKey(row) &&
            existing.group.toLowerCase() === row.group.toLowerCase());
        if (duplicate) { setError('This class is already captured for the same year, curriculum, grade and mode. Edit its existing row.'); return; }
        onChange(editId ? rows.map(existing => existing.id === editId ? row : existing) : [...rows, row]);
        if (!editId) {
            setSearch('');
            if (chosenYear) setYearFilter(String(year));
            editor.current?.querySelector<HTMLInputElement>('[name="group"]')?.focus();
        }
        setEditId(undefined);
        setValues({ ...values, group: '', learners: '' });
        setError('');
    }

    return <>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm tabular-nums text-slate-600 dark:text-slate-300">
                {visible.length === rows.length ? format.format(rows.length) : `${format.format(visible.length)} of ${format.format(rows.length)}`} records · {total === undefined ? `${years.length} ${years.length === 1 ? 'year' : 'years'}` : `${format.format(total)} learners for ${chosenYear}`}
            </p>
            <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-sm font-medium">Year
                    <select className={field} aria-label="Filter by year" value={chosenYear} onChange={event => {
                        setYearFilter(event.target.value);
                        if (!editId && event.target.value) setValues({ ...values, year: event.target.value });
                    }}>
                        <option value="">All years</option>
                        {years.map(year => <option key={year} value={year}>{year}</option>)}
                    </select>
                </label>
                <input className={field + ' max-w-64'} aria-label="Search historic learner numbers" type="search" placeholder="Search year, grade or class"
                    value={search} onChange={event => setSearch(event.target.value)} />
            </div>
        </div>
        {editable && <form ref={editor} className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50" aria-label="Capture historic learner numbers" onSubmit={event => { event.preventDefault(); submit(); }}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-[5rem_minmax(0,1fr)_minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
                {columns.map(([key, label]) => {
                    const numeric = key === 'learners' || key === 'year';
                    const suggest = key !== 'group' && !numeric;
                    return <label key={key} className="min-w-0 space-y-1 text-sm font-medium">
                        <span>{key === 'mode' ? 'Delivery mode' : label}{key === 'group' && ' (optional)'}</span>
                        <input className={field} name={key} type={numeric ? 'number' : 'text'} required={key !== 'group'} min={key === 'year' ? 2000 : numeric ? 0 : undefined}
                            max={key === 'year' ? 2199 : numeric ? 999999 : undefined} step={numeric ? 1 : undefined} maxLength={numeric ? undefined : 160}
                            list={suggest ? prefix + key : undefined} value={values[key]}
                            onChange={event => setValues({ ...values, [key]: event.target.value })} />
                        {suggest && <datalist id={prefix + key}>{[...new Set(suggestions.map(row => row[key]))].sort().map(value => <option key={value} value={value} />)}</datalist>}
                    </label>;
                })}
                <button className="rounded-md bg-brand-primary px-3 py-2 text-sm font-semibold text-white" type="submit">{editId ? 'Update count' : 'Add count'}</button>
            </div>
            {editId && <button type="button" className="mt-2 text-sm underline"
                onClick={() => { setEditId(undefined); setValues({ ...blank, year: chosenYear || String(sourceYear) }); setError(''); }}>Cancel edit</button>}
            {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
        </form>}
        <div className="mt-3 max-h-[30rem] overflow-auto rounded-lg border border-slate-200 dark:border-slate-700" tabIndex={0} role="region" aria-label="Historic learner numbers table">
            <table aria-label="Historic learner numbers" className="w-full min-w-[39rem] border-separate border-spacing-0 text-sm">
                <thead className="sticky top-0 z-[1] bg-brand-navy text-left text-white"><tr>
                    {columns.map(([key, label]) => <th key={key} scope="col" className={key === 'learners' ? 'text-right' : ''}
                        aria-sort={sort.key === key ? (sort.ascending ? 'ascending' : 'descending') : undefined}>
                        <button type="button" className="inline-flex items-center gap-1 px-3 py-2.5 hover:underline"
                            onClick={() => setSort({ key, ascending: sort.key !== key || !sort.ascending })}>
                            {label}<span aria-hidden="true">{sort.key === key ? sort.ascending ? '↑' : '↓' : '↕'}</span>
                        </button>
                    </th>)}
                    {editable && <th scope="col" className="px-3 py-2.5 text-right">Actions</th>}
                </tr></thead>
                <tbody>{visible.map(row => {
                    const label = `${row.year} · ${row.grade} · ${row.curriculum} · ${row.mode} · ${row.group || 'Cohort total'}`;
                    return <tr key={row.id} className="even:bg-slate-50 hover:bg-slate-100 dark:even:bg-slate-800/50 dark:hover:bg-slate-800">
                        {columns.map(([key]) => <td key={key} className={`px-3 py-2 ${key === 'learners' ? 'text-right font-medium tabular-nums' : ''}`}>
                            {key === 'year' ? <span className="inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums"
                                style={{ borderColor: `color-mix(in srgb, ${accent(String(row.year))} 40%, transparent)`,
                                    backgroundColor: `color-mix(in srgb, ${accent(String(row.year))} 14%, transparent)` }}>{row.year}</span> :
                                key === 'curriculum' || key === 'mode' ? <AcademicColourLabel kind={key} value={row[key]} fallback={accent(row[key])}>{row[key]}</AcademicColourLabel> :
                                key === 'group' ? row.group || 'Cohort total' : row[key] ?? 'Not recorded'}
                        </td>)}
                        {editable && <td className="whitespace-nowrap px-3 py-2 text-right">
                            <button type="button" aria-label={`Edit ${label}`} className="mr-3 underline" onClick={() => {
                                setEditId(row.id);
                                setValues({ year: String(row.year), curriculum: row.curriculum, grade: row.grade, mode: row.mode, group: row.group, learners: row.learners === null ? '' : String(row.learners) });
                                setError('');
                                editor.current?.querySelector<HTMLInputElement>('[name="learners"]')?.focus();
                            }}>Edit</button>
                            <button type="button" aria-label={`Remove ${label}`} className="text-brand-primary underline dark:text-rose-300" onClick={() => {
                                if (editId === row.id) { setEditId(undefined); setValues({ ...blank, year: chosenYear || String(sourceYear) }); }
                                onChange(rows.filter(item => item.id !== row.id));
                            }}>Remove</button>
                        </td>}
                    </tr>;
                })}
                {!visible.length && <tr><td colSpan={editable ? 7 : 6} className="p-6 text-center text-slate-600 dark:text-slate-300">
                    {rows.length ? 'No records match your search.' : 'Add a count or import a Master RP CSV to get started.'}
                </td></tr>}</tbody>
            </table>
        </div>
        <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">Leave Class blank for a cohort total. If the same cohort has class rows, the projection uses the class rows to avoid double-counting.</p>
    </>;
}
