import { WorkspaceFilters } from './WorkspaceFocus';
import { useRef, useState } from 'react';
import { aggregateTerm3, cohortKey } from '../utils/learnerProjections';
import SoftDropdown from './SoftDropdown';
import SettingsActions from './SettingsActions';
import SettingsDialog from './SettingsDialog';
import { writeCsvRows } from '../utils/subjectPeriods2027';
import { AcademicColourLabel } from './AcademicColours';
import { term3RowSchema, type Cohort, type Term3Row } from '../utils/learnerProjectionSchema';

const columns = [
    ['year', 'Year'], ['grade', 'Grade'], ['curriculum', 'Curriculum'], ['mode', 'Mode'], ['group', 'Class'], ['learners', 'Learners'],
] as const;
const historyFilters = columns.slice(0, 4) as ReadonlyArray<readonly ['year' | 'grade' | 'curriculum' | 'mode', string]>;
type HistoryFilter = typeof historyFilters[number][0];
const menuItem = 'rounded-md px-3 py-2 text-left text-sm hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800';
const action = 'rounded-md border border-slate-300 px-3 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-slate-600 dark:text-rose-300 dark:hover:bg-red-950';
const primary = 'rounded-md bg-brand-primary px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';
const field = 'w-full rounded-md border border-slate-300 bg-transparent px-2.5 py-2 text-sm dark:border-slate-600';
const blank = { year: '', curriculum: '', grade: '', mode: '', group: '', learners: '' };

const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const format = new Intl.NumberFormat();
type SortKey = typeof columns[number][0];
export type HistoricRow = Term3Row & { year: number };
const accents = ['#2563EB', '#0F766E', '#7C3AED', '#B45309', '#BE185D'];
function accent(value: string) {
    const hash = Array.from(value.toLowerCase()).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0);
    return accents[hash % accents.length];
}

export function historicCsvRows(rows: HistoricRow[]) {
    return [columns.map(([, label]) => label), ...rows.map(row => columns.map(([key]) => String(row[key] ?? '')))];
}

function downloadCsv(filename: string, rows: HistoricRow[]) {
    const url = URL.createObjectURL(new Blob([writeCsvRows(historicCsvRows(rows))], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function HistoricLearnerNumbers({ rows, sourceYear, cohorts, busy, onChange, onImport, onDelete }: {
    rows: HistoricRow[];
    cohorts: Cohort[];
    sourceYear: number;
    busy: boolean;
    onChange: (rows: HistoricRow[], message: string) => Promise<boolean>;
    onImport: (file: File) => void;
    onDelete: (year?: number, rowId?: string) => void;
}) {
    const [values, setValues] = useState({ ...blank, year: String(sourceYear) });
    const [filters, setFilters] = useState<Partial<Record<HistoryFilter, string>>>({});
    const [editorOpen, setEditorOpen] = useState(false);
    const upload = useRef<HTMLInputElement>(null);
    const [editId, setEditId] = useState<string>();
    const [error, setError] = useState('');
    const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({ key: 'year', ascending: false });
    const editor = useRef<HTMLFormElement>(null);
    const options = new Map(historyFilters.map(([key]) => [key,
        [...new Set(rows.map(row => String(row[key])))].sort((a, b) => key === 'year' ? Number(b) - Number(a) : order.compare(a, b)),
    ]));
    const activeFilters = Object.fromEntries(historyFilters.map(([key]) => [
        key, options.get(key)?.includes(filters[key] ?? '') ? filters[key] : '',
    ])) as Record<HistoryFilter, string>;
    const chosenYear = activeFilters.year;
    const visible = rows.filter(row => historyFilters.every(([key]) => !activeFilters[key] || String(row[key]) === activeFilters[key]));
    const filtering = historyFilters.some(([key]) => activeFilters[key]);
    visible.sort((a, b) => order.compare(String(a[sort.key] ?? ''), String(b[sort.key] ?? '')) * (sort.ascending ? 1 : -1));
    const suggestions = [...cohorts, ...rows];
    const total = chosenYear ? aggregateTerm3(visible).reduce((sum, row) => sum + row.learners, 0) : undefined;

    async function submit() {
        if (busy) return;
        const year = Number(values.year);
        const parsed = term3RowSchema.safeParse({ ...values, year, id: editId ?? crypto.randomUUID(), learners: Number(values.learners) });
        if (!parsed.success || !values.learners.trim()) { setError('Enter a valid year, curriculum, grade, delivery mode and a whole learner count.'); return; }
        const row: HistoricRow = { ...parsed.data, year };
        const duplicate = row.group && rows.some(existing => existing.id !== row.id && existing.year === row.year && cohortKey(existing) === cohortKey(row) &&
            existing.group.toLowerCase() === row.group.toLowerCase());
        if (duplicate) { setError('This class is already captured for the same year, curriculum, grade and mode. Edit its existing row.'); return; }
        const next = editId ? rows.map(existing => existing.id === editId ? row : existing) : [...rows, row];
        if (await onChange(next, editId ? 'Learner count updated.' : 'Learner count added.')) {
            setEditorOpen(false);
            setEditId(undefined);
            setValues({ ...values, group: '', learners: '' });
            setError('');
        } else setError('Could not save this count. Check the save notification and try again.');
    }

    function openEditor(row?: HistoricRow) {
        setEditId(row?.id);
        setError('');
        setValues(row ? { year: String(row.year), curriculum: row.curriculum, grade: row.grade, mode: row.mode,
            group: row.group, learners: row.learners === null ? '' : String(row.learners) }
            : { ...values, year: chosenYear || String(sourceYear), grade: activeFilters.grade || values.grade,
                curriculum: activeFilters.curriculum || values.curriculum, mode: activeFilters.mode || values.mode, group: '', learners: '' });
        setEditorOpen(true);
    }

    return <>
        <div className="mb-3 flex flex-wrap items-center gap-2">
            <input ref={upload} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1}
                aria-label="Import Master RP" disabled={busy} onChange={event => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) onImport(file);
                }} />
            <SettingsActions label="CSV" align="left">
                <button type="button" className={menuItem} disabled={busy} onClick={() => upload.current?.click()}>Import CSV</button>
                <button type="button" className={menuItem} disabled={!visible.length}
                    onClick={() => downloadCsv('historic-learner-numbers.csv', visible)}>{filtering ? 'Export filtered CSV' : 'Export CSV'}</button>
                <button type="button" className={menuItem} onClick={() => downloadCsv('master-rp-template.csv', [])}>Template</button>
            </SettingsActions>
            <button type="button" className={primary} disabled={busy} onClick={() => openEditor()} aria-haspopup="dialog">Add count</button>
            <button type="button" className={action} disabled={busy || !chosenYear} onClick={() => onDelete(Number(chosenYear))} aria-haspopup="dialog">Delete selected year</button>
            <button type="button" className={action} disabled={busy || !rows.length} onClick={() => onDelete()} aria-haspopup="dialog">Delete all</button>
        </div>
        <WorkspaceFilters label="Filters" count={Object.values(activeFilters).filter(Boolean).length}>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {historyFilters.map(([key, label]) => <div key={key} className="min-w-0 space-y-1 text-sm font-medium">
                <span>{label}</span>
                <SoftDropdown label={`Filter by ${label.toLowerCase()}`} value={activeFilters[key]}
                    onChange={value => setFilters({ ...filters, [key]: value })}
                    options={[{ value: '', label: `All ${key === 'curriculum' ? 'curricula' : `${key}s`}` },
                        ...(options.get(key) ?? []).map(value => ({ value, label: value }))]} />
            </div>)}
        </div>
        </WorkspaceFilters>
        <p className="mt-3 text-sm tabular-nums text-slate-600 dark:text-slate-300">
            {visible.length === rows.length ? format.format(rows.length) : `${format.format(visible.length)} of ${format.format(rows.length)}`} records
            {total !== undefined && ` · ${format.format(total)} learners for ${chosenYear}`}
        </p>
        {editorOpen && <SettingsDialog title={editId ? 'Edit learner count' : 'Add learner count'} busy={busy} onClose={() => setEditorOpen(false)}>
        <form aria-label="Capture historic learner numbers" onSubmit={event => { event.preventDefault(); void submit(); }}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {columns.map(([key, label]) => {
                    const numeric = key === 'learners' || key === 'year';
                    const suggest = key !== 'group' && !numeric;
                    const name = key === 'mode' ? 'Delivery mode' : key === 'group' ? 'Class (optional)' : label;
                    if (suggest) return <div key={key} className="min-w-0 space-y-1 text-sm font-medium">
                        <span>{name}</span>
                        <SoftDropdown label={name} name={key} editable disabled={busy} value={values[key]}
                            onChange={value => setValues({ ...values, [key]: value })}
                            options={[...new Set(suggestions.map(row => row[key]))].sort().map(value => ({ value, label: value }))} />
                    </div>;
                    return <label key={key} className="min-w-0 space-y-1 text-sm font-medium">
                        <span>{name}</span>
                        <input className={field} disabled={busy} name={key} type={numeric ? 'number' : 'text'} required={key !== 'group'} min={key === 'year' ? 2000 : numeric ? 0 : undefined}
                            max={key === 'year' ? 2199 : numeric ? 999999 : undefined} step={numeric ? 1 : undefined} maxLength={numeric ? undefined : 160}
                            value={values[key]}
                            onChange={event => setValues({ ...values, [key]: event.target.value })} />
                    </label>;
                })}
            </div>
            <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">Leave Class blank to enter a cohort total.</p>
            {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
            <div className="mt-4 flex justify-end gap-2">
                <button type="button" disabled={busy} className="rounded-md border border-slate-300 px-3 py-2 text-sm" onClick={() => setEditorOpen(false)}>Cancel</button>
                <button className={primary} disabled={busy} type="submit">{busy ? 'Saving…' : editId ? 'Update count' : 'Add count'}</button>
            </div>
        </form>
        </SettingsDialog>}
        <div className="mt-3 max-h-[var(--workspace-table-height,30rem)] overflow-auto rounded-lg border border-slate-200 dark:border-slate-700" tabIndex={0} role="region" aria-label="Historic learner numbers table">
            <table aria-label="Historic learner numbers" className="w-full min-w-[39rem] border-separate border-spacing-0 text-sm">
                <thead className="sticky top-0 z-[1] bg-brand-navy text-left text-white"><tr>
                    {columns.map(([key, label]) => <th key={key} scope="col" className={key === 'learners' ? 'text-right' : ''}
                        aria-sort={sort.key === key ? (sort.ascending ? 'ascending' : 'descending') : undefined}>
                        <button type="button" className="inline-flex items-center gap-1 px-3 py-2.5 hover:underline"
                            onClick={() => setSort({ key, ascending: sort.key !== key || !sort.ascending })}>
                            {label}<span aria-hidden="true">{sort.key === key ? sort.ascending ? '↑' : '↓' : '↕'}</span>
                        </button>
                    </th>)}
                    <th scope="col" className="px-3 py-2.5 text-right">Actions</th>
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
                        <td className="whitespace-nowrap px-3 py-2 text-right">
                            <button type="button" disabled={busy} aria-label={`Edit ${label}`} className="mr-3 underline disabled:opacity-50" onClick={() => openEditor(row)}>Edit</button>
                            <button type="button" disabled={busy} aria-label={`Remove ${label}`} className="text-brand-primary underline disabled:opacity-50 dark:text-rose-300"
                                onClick={() => onDelete(undefined, row.id)}>Remove</button>
                        </td>
                    </tr>;
                })}
                {!visible.length && <tr><td colSpan={7} className="p-6 text-center text-slate-600 dark:text-slate-300">
                    {rows.length ? 'No records match your search.' : 'Add a count or import a Master RP CSV to get started.'}
                </td></tr>}</tbody>
            </table>
        </div>
    </>;
}
