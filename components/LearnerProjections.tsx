import { useMemo, useState } from 'react';
import { cohortKey, withHistoricRows, generateLearnerProjection, importMasterRpRows, importPivotProjection, rolloverDestination, targetCohorts } from '../utils/learnerProjections';
import { projectionSchema, type Assumption, type Cohort, type LearnerProjection, type Snapshot, type Term3Row } from '../utils/learnerProjectionSchema';
import type { ActiveSetup } from '../utils/setupCatalogue';
import TabButton from './TabButton';
import HistoricLearnerNumbers, { historicCsvRows, type HistoricRow } from './HistoricLearnerNumbers';
import CsvPreviewTable from './CsvPreviewTable';
import SettingsDialog from './SettingsDialog';
import SettingsDeleteDialog from './SettingsDeleteDialog';
import { useSaveFeedback } from './SaveFeedback';

const card = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 sm:p-5';
const field = 'min-w-0 rounded-md border border-slate-300 bg-transparent px-2.5 py-2 text-sm dark:border-slate-600 dark:bg-slate-900';
const action = 'rounded-md border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800';
const primary = 'rounded-md bg-brand-primary px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';
const header = 'whitespace-nowrap px-3 py-2 text-left font-semibold';
const cell = 'border-t border-slate-200 px-3 py-2 dark:border-slate-700';
const describe = (row: Cohort) => [row.curriculum, row.grade, row.mode].join(' · ');
const format = new Intl.NumberFormat();

export default function LearnerProjections({ setup, onSave }: {
    setup: ActiveSetup;
    onSave: (id: string, version: number, plan: LearnerProjection) => Promise<void>;
}) {
    const notify = useSaveFeedback();
    const [draft, setDraft] = useState<{ version: number; plan: LearnerProjection }>();
    const [busy, setBusy] = useState(false);
    const [deletion, setDeletion] = useState<{ version: number; year?: number; rowId?: string }>();
    const [csvImport, setCsvImport] = useState<{ version: number; filename: string; imported: HistoricRow[]; year?: number }>();
    const [message, setMessage] = useState('');
    const [search, setSearch] = useState('');
    const [tab, setTab] = useState<'raw' | 'pivot'>('raw');
    const stored = setup.data?.projection;
    const targetYear = Number(setup.metadata.startDate.slice(0, 4));
    const plan: LearnerProjection = draft?.plan ?? stored ?? { sourceYear: targetYear - 1, baseline: [], assumptions: [], useManual: false, stage: 'draft' };
    const data = setup.data;
    const targets = useMemo(() => data ? targetCohorts(data) : new Map<string, Cohort>(), [data]);
    const preview = useMemo(() => data ? generateLearnerProjection(data, plan) : undefined, [data, plan]);
    if (!data || !preview || setup.version === undefined) return <p>Save the active academic setup before capturing learner projections.</p>;

    function edit(changes: Partial<LearnerProjection>) {
        setMessage('');
        setDraft({ version: draft?.version ?? setup.version!, plan: { ...plan, ...changes, stage: 'draft' } });
    }

    async function importFile(file: File, which: 'baseline' | 'assumptions') {
        setBusy(true);
        setMessage('');
        try {
            if (file.size > 2 * 1024 * 1024) throw new Error('Upload a CSV under 2 MB.');
            const csv = await file.text();
            if (which === 'baseline') {
                const imported = importMasterRpRows(csv).map(row => ({ ...row, year: row.year! }));
                setCsvImport({ filename: file.name, version: setup.version!, imported });
            } else {
                edit({ assumptions: importPivotProjection(csv, targetYear) });
                setMessage('CSV loaded for review. Save inputs or apply the projection to keep these changes.');
            }
        } catch (error) {
            const detail = error instanceof Error ? error.message : 'The CSV could not be opened.';
            setMessage(detail);
            notify('Learner Projections', 'error', detail);
        } finally { setBusy(false); }
    }

    async function persist(next: LearnerProjection, version: number, successMessage: string) {
        const parsed = projectionSchema.safeParse(next);
        if (!parsed.success) {
            setMessage('Check the source year, learner counts and growth percentages before saving.');
            return false;
        }
        setBusy(true);
        setMessage('');
        try {
            await onSave(setup.metadata.id, version, parsed.data);
            notify('Learner Projections', 'saved', successMessage);
            return true;
        } catch (error) {
            const detail = error instanceof Error ? error.message : 'Could not save the projection.';
            setMessage(detail);
            notify('Learner Projections', 'error', detail);
            return false;
        } finally { setBusy(false); }
    }

    async function save(stage: LearnerProjection['stage']) {
        if (await persist({ ...plan, stage }, draft?.version ?? setup.version!,
            stage === 'tentative' ? 'Projections applied to Tentative Allocations.' : 'Projection inputs saved.')) setDraft(undefined);
    }

    async function saveHistory(rows: HistoricRow[], successMessage: string) {
        const savedPlan = stored ?? plan;
        const next = withHistoricRows(savedPlan, rows);
        if (next.stage === 'tentative' && !next.baseline.length) next.stage = 'draft';
        const version = setup.version!;
        if (!await persist(next, version, successMessage)) return false;
        if (draft && draft.version === version) {
            setDraft({ version: version + 1, plan: withHistoricRows(draft.plan, rows) });
        }
        return true;
    }

    const matches = (row: Cohort) => describe(row).toLowerCase().includes(search.trim().toLowerCase());
    const assumptions = new Map<string, Assumption>(plan.assumptions.map(row => [cohortKey(row), row]));
    const editable = !busy && stored?.stage !== 'confirmed';
    const rawRows = (plan.term3 ?? plan.baseline.map(({ curriculum, grade, mode, learners }, index) => ({
        id: `legacy-${index}`, curriculum, grade, mode, learners, group: '',
    }))).map(row => ({ ...row, year: 'year' in row ? row.year ?? plan.sourceYear : plan.sourceYear }));
    const historicYears = [...new Set(rawRows.map(row => row.year))].sort((a, b) => b - a);
    const years = [...new Set([plan.sourceYear, ...historicYears])].sort((a, b) => b - a);

    const staleDelete = deletion && deletion.version !== setup.version;
    const toRemove = deletion ? rawRows.filter(row => deletion.rowId ? row.id === deletion.rowId :
        deletion.year === undefined || row.year === deletion.year) : [];
    const removedIds = new Set(toRemove.map(row => row.id));
    const remaining = rawRows.filter(row => !removedIds.has(row.id));
    const removesSource = toRemove.some(row => row.year === (stored ?? plan).sourceYear);
    const pausesTentative = stored?.stage === 'tentative' && removesSource &&
        !withHistoricRows(stored, remaining).baseline.length;
    const deleteTitle = deletion?.rowId ? 'Remove learner count?' :
        deletion?.year ? `Delete historic learner numbers for ${deletion.year}?` : 'Delete all historic learner numbers?';
    const deleteLabel = deletion?.rowId ? 'Remove count' : deletion?.year ? 'Delete selected year' : 'Delete all';

    async function deleteHistory() {
        if (busy || !deletion || staleDelete || !toRemove.length) return;
        const message = deletion.rowId ? 'Learner count removed.' :
            deletion.year ? `Historic learner numbers for ${deletion.year} deleted.` : 'All historic learner numbers deleted.';
        if (await saveHistory(remaining, message)) setDeletion(undefined);
    }

    const fileYears = [...new Set<number>(csvImport?.imported.map((row: HistoricRow) => row.year))].sort((a, b) => b - a);
    const importRows = csvImport?.imported.filter(row => csvImport.year === undefined || row.year === csvImport.year) ?? [];
    const uploadYears = new Set(importRows.map(row => row.year));
    const replacingYears = historicYears.filter(year => uploadYears.has(year));
    const staleImport = csvImport && csvImport.version !== setup.version;

    async function confirmHistoryImport() {
        if (!csvImport || staleImport || busy) return;
        const rows = [...rawRows.filter(row => !uploadYears.has(row.year)), ...importRows];
        if (await saveHistory(rows, `Imported ${format.format(importRows.length)} historic learner records.`)) setCsvImport(undefined);
    }
    const cohortOptions = [...targets].sort(([, a], [, b]) => describe(a).localeCompare(describe(b), undefined, { numeric: true }));
    function changeBaseline(index: number, changes: Partial<Snapshot>) {
        edit({ baseline: plan.baseline.map((row, i) => i === index ? { ...row, ...changes } : row) });
    }
    function changeAssumption(row: Cohort, changes: Partial<Assumption>) {
        const key = cohortKey(row);
        const { curriculum, grade, mode } = row;
        edit({ assumptions: [...plan.assumptions.filter(item => cohortKey(item) !== key), {
            curriculum, grade, mode, growth: 0, entrants: 0, ...assumptions.get(key), ...changes,
        }] });
    }
    const total = preview.rows.reduce((sum, row) => sum + row.projected, 0);
    const unplaced = preview.rows.reduce((sum, row) => sum + row.unplaced, 0);

    return <div className="space-y-4">
        <section className={card}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="text-xl font-semibold">Learner Projections</h2>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{setup.metadata.name} · {stored?.stage === 'confirmed' ? 'Allocations confirmed' : stored?.stage === 'tentative' ? 'Projections applied' : 'Draft'}</p>
                </div>
                {tab === 'pivot' && <input className={field} type="search" aria-label="Filter projection rows" placeholder="Search cohorts" value={search} onChange={event => setSearch(event.target.value)} />}
            </div>
            <nav aria-label="Learner projection tabs" className="mt-4 flex flex-wrap gap-x-3 border-b border-slate-200 dark:border-slate-700">
                <TabButton underline tabId="raw" label="Historic Learner Numbers" activeTab={tab} setActiveTab={id => setTab(id === 'raw' ? 'raw' : 'pivot')} />
                <TabButton underline tabId="pivot" label="Pivot Projection" activeTab={tab} setActiveTab={id => setTab(id === 'raw' ? 'raw' : 'pivot')} />
            </nav>
            {tab === 'pivot' && <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className={action + ' cursor-pointer'}>Import Pivot Projection
                    <input className="sr-only" type="file" accept=".csv,text/csv" aria-label="Import Pivot Projection" disabled={!editable}
                        onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void importFile(file, 'assumptions'); }} />
                </label>
                {stored?.stage !== 'tentative' && <button className={action} disabled={!editable || !draft} onClick={() => void save('draft')}>Save inputs</button>}
                {draft && <button className={action} disabled={busy} onClick={() => { setDraft(undefined); setMessage(''); }}>Discard unsaved edits</button>}
            </div>}
            {tab === 'pivot' && draft && stored?.stage === 'tentative' && <p className="mt-3 text-sm">Apply the revised projection to update Tentative Allocations.</p>}
            {message && !deletion && !csvImport && <p role="status" className="mt-3 text-sm">{message}</p>}
            {tab === 'pivot' && stored?.stage === 'confirmed' && <p className="mt-3 text-sm">Live counts will appear in Allocations once the portal source is connected.</p>}
        </section>

        {tab === 'raw' && <section className={card}>
            <HistoricLearnerNumbers rows={rawRows} sourceYear={plan.sourceYear} cohorts={[...targets.values()]}
                busy={busy} onChange={saveHistory} onImport={file => void importFile(file, 'baseline')}
                onDelete={(year, rowId) => { setMessage(''); setDeletion({ year, rowId, version: setup.version! }); }} />
        </section>}
        {tab === 'pivot' && <>
        <section className={card}>
            <label className="flex flex-wrap items-center gap-3 text-sm font-medium">Projection source year
                <select className={field} value={plan.sourceYear} disabled={!editable}
                    onChange={event => edit(withHistoricRows(plan, rawRows, Number(event.target.value)))}>
                    {years.map(year => <option key={year} value={year}>{year}</option>)}
                </select>
            </label>
        </section>
        <details className={card}>
            <summary className="cursor-pointer text-lg font-semibold">Rollover destinations</summary>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Review the destination grade and mode for each captured cohort. Mark learners leaving at the end of the year.</p>
            {plan.baseline.length === 0 ? <p className="mt-3 text-sm">Capture historic learner numbers to calculate rollover.</p> :
                <div className="mt-3 max-h-96 overflow-auto">
                    <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800"><tr>{['Source cohort', 'Learners', 'Rollover destination'].map((label, index) => <th className={header} key={index}>{label}</th>)}</tr></thead>
                        <tbody>{plan.baseline.map((row, index) => {
                            if (!matches(row)) return null;
                            const destination = rolloverDestination(row, targets);
                            return <tr key={cohortKey(row)}>
                                <td className={cell}>{describe(row)}</td>
                                <td className={cell}>{row.learners}</td>
                                <td className={cell}><select className={field + ' w-full min-w-52'} aria-label={`Rollover destination for ${describe(row)}`} disabled={!editable}
                                    value={row.destination === undefined ? 'auto' : row.destination === null ? 'graduate' : cohortKey(row.destination)}
                                    onChange={event => changeBaseline(index, { destination: event.target.value === 'graduate' ? null : targets.get(event.target.value) })}>
                                    <option value="auto">{destination === undefined ? 'Automatic · needs review' :
                                        row.destination === undefined ? `Automatic · ${destination === null ? 'Graduates' : describe(destination)}` : 'Use automatic rollover'}</option>
                                    <option value="graduate">Graduates or leaves</option>
                                    {row.destination && !targets.has(cohortKey(row.destination)) && <option value={cohortKey(row.destination)}>{describe(row.destination)} · no longer available</option>}
                                    {cohortOptions.map(([key, target]) => <option key={key} value={key}>{describe(target)}</option>)}
                                </select></td>

                            </tr>;
                        })}</tbody>
                    </table>
                </div>}
        </details>

        <section className={card}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h3 className="text-lg font-semibold">{targetYear} projection</h3>
                    <p className="mt-1 text-sm tabular-nums">{format.format(total)} projected · {format.format(preview.graduates)} leaving · {format.format(unplaced)} without seats</p>
                </div>
                <button className={primary} disabled={!editable || !plan.baseline.length || !targets.size || (!draft && stored?.stage === 'tentative')}
                    onClick={() => void save('tentative')}>Apply to Tentative Allocations</button>
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={plan.useManual} disabled={!editable}
                onChange={event => edit({ useManual: event.target.checked })} /> Use Pivot manual totals where provided</label>
            {preview.unresolved.length > 0 && <details className="mt-3 text-sm text-amber-800 dark:text-amber-300">
                <summary className="cursor-pointer">{preview.unresolved.length} cohorts need a rollover destination</summary>
                <ul className="list-disc pl-5">{preview.unresolved.map(row => <li key={cohortKey(row)}>{describe(row)} · {row.learners} learners awaiting review</li>)}</ul>
            </details>}
            {preview.unmatchedAssumptions.length > 0 && <details className="mt-3 text-sm text-amber-800 dark:text-amber-300">
                <summary className="cursor-pointer">{preview.unmatchedAssumptions.length} Pivot rows have no matching programme and mode</summary>
                <ul className="list-disc pl-5">{preview.unmatchedAssumptions.map(row => <li key={cohortKey(row)}>{describe(row)}</li>)}</ul>
            </details>}
            {!preview.rows.length && <p className="mt-3 text-sm">Generate programmes and configure delivery modes in Academic Setup to calculate projections.</p>}
            {!!preview.rows.length && <div className="mt-3 max-h-[30rem] overflow-auto">
                <table className="w-full text-sm tabular-nums">
                    <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800"><tr>{['Target cohort', 'Rollover', 'Growth %', 'New learners', 'Calculated', 'Manual total', 'Projected', 'Seats', 'Without seats'].map(label => <th className={header} key={label}>{label}</th>)}</tr></thead>
                    <tbody>{preview.rows.filter(matches).map(row => {
                        const key = cohortKey(row);
                        const input = assumptions.get(key);
                        return <tr key={key}>
                            <td className={cell}>{describe(row)}</td><td className={cell}>{row.rollover}</td>
                            <td className={cell}><input className={field + ' w-24'} aria-label={`Growth percent for ${describe(row)}`} type="number" min={-100} max={10000} step="any" disabled={!editable}
                                value={input?.growth ?? 0} onChange={event => changeAssumption(row, { growth: Number(event.target.value) })} /></td>
                            <td className={cell}><input className={field + ' w-24'} aria-label={`New learners for ${describe(row)}`} type="number" min={0} max={999999} disabled={!editable}
                                value={input?.entrants ?? 0} onChange={event => changeAssumption(row, { entrants: Number(event.target.value) })} /></td>
                            <td className={cell}>{row.calculated}</td>
                            <td className={cell}><input className={field + ' w-24'} aria-label={`Manual total for ${describe(row)}`} type="number" min={0} max={999999} disabled={!editable}
                                value={input?.manual ?? ''} onChange={event => changeAssumption(row, { manual: event.target.value === '' ? undefined : Number(event.target.value) })} /></td>
                            <td className={cell + ' font-semibold'}>{row.projected}</td><td className={cell}>{row.capacity}</td>
                            <td className={cell + (row.unplaced ? ' font-semibold text-amber-800 dark:text-amber-300' : '')}>{row.unplaced}</td>
                        </tr>;
                    })}</tbody>
                </table>
            </div>}
        </section>
        </>}
        {csvImport && <SettingsDialog title="Review CSV import" busy={busy} onClose={() => { setCsvImport(undefined); setMessage(''); }}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <p className="break-all text-sm">{csvImport.filename} · {format.format(importRows.length)} records across {uploadYears.size} {uploadYears.size === 1 ? 'year' : 'years'}</p>
                {fileYears.length > 1 && <label className="flex items-center gap-2 text-sm font-medium">Import year
                    <select className={field} value={csvImport.year ?? ''} disabled={busy}
                        onChange={event => setCsvImport({ ...csvImport, year: event.target.value ? Number(event.target.value) : undefined })}>
                        <option value="">All years in file</option>
                        {fileYears.map(year => <option key={year} value={year}>{year}</option>)}
                    </select>
                </label>}
            </div>
            <div key={csvImport.year ?? 'all'}>
                <CsvPreviewTable header={historicCsvRows([])[0]} rows={historicCsvRows(importRows).slice(1)} />
            </div>
            {replacingYears.length > 0 && <p className="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                This import replaces existing records for {replacingYears.join(', ')}.
            </p>}
            {(staleImport || message) && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
                {staleImport ? 'This setup changed. Open the CSV again to review the latest records.' : message}
            </p>}
            <div className="mt-4 flex justify-end gap-2">
                <button type="button" className={action} disabled={busy} onClick={() => { setCsvImport(undefined); setMessage(''); }}>Cancel</button>
                <button type="button" className={primary} disabled={busy || staleImport} onClick={() => void confirmHistoryImport()}>{busy ? 'Saving…' : 'Confirm import'}</button>
            </div>
        </SettingsDialog>}
        {deletion && <SettingsDeleteDialog title={deleteTitle} confirmLabel={deleteLabel}
            busy={busy} onClose={() => { setDeletion(undefined); setMessage(''); }} onConfirm={() => void deleteHistory()}
            blocked={staleDelete || !toRemove.length ? 'This setup changed. Close this dialog and review the latest records before deleting.' : undefined}
            removed={[deletion.rowId
                ? `One historic learner record for ${toRemove[0]?.year ?? 'the selected year'}.`
                : deletion.year
                    ? `${format.format(toRemove.length)} historic learner records for ${deletion.year}, covering all grades, curricula and modes in that year.`
                    : `${format.format(toRemove.length)} historic learner records across ${historicYears.length} ${historicYears.length === 1 ? 'year' : 'years'} (${historicYears.join(', ')}). This includes every year, regardless of your filters.`]}
            linked={[
                ...(removesSource ? ['The deleted counts will be removed from the current Pivot Projection source year.'] : []),
                ...(pausesTentative ? ['Tentative Allocations will pause projected learner counts until a new projection is applied.'] : []),
            ]} error={message} />}
    </div>;
}
