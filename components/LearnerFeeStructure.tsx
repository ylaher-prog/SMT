import { useState } from 'react';
import { cohortKey } from '../utils/learnerProjections';
import { historicYearSchema, learnerFee, type Cohort, type LearnerFee, type LearnerProjection } from '../utils/learnerProjectionSchema';
import { readCsv } from '../utils/readCsv';
import { writeCsvRows } from '../utils/subjectPeriods2027';

const headings = ['Curriculum', 'Grade', 'Mode', 'Fee'];
const field = 'rounded-md border border-slate-300 bg-transparent px-2.5 py-1.5 dark:border-slate-600';
const action = field + ' text-sm font-medium disabled:opacity-50';
type FeeEntry = Cohort & { value: string };

function readFeeCsv(csv: string, year: number): FeeEntry[] {
    const [header, ...rows] = readCsv(csv);
    const names = header?.map(value => value.trim().toLowerCase()) ?? [];
    const positions = headings.map(name => names.indexOf(name.toLowerCase()));
    const yearIndex = names.indexOf('year');
    if (positions.some(index => index < 0)) throw new Error('Use CSV columns Curriculum, Grade, Mode and Fee.');
    const parsed = new Map<string, FeeEntry>();
    for (const [index, cells] of rows.entries()) {
        if (!cells.some(value => value.trim())) continue;
        const [curriculum, grade, mode, fee] = positions.map(column => cells[column]?.trim() ?? '');
        if (!fee) continue;
        const amount = fee.replace(/^R\s*/i, '');
        const validAmount = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amount);
        const result = learnerFee.safeParse({ curriculum, grade, mode, fee: Number(amount.replaceAll(',', '')) });
        if (!validAmount || !result.success) throw new Error('Check the curriculum, grade, mode and fee on CSV row ' + (index + 2) + '.');
        if (yearIndex >= 0 && Number(cells[yearIndex]) !== year) throw new Error('CSV row ' + (index + 2) + ' must be for ' + year + '.');
        const key = cohortKey(result.data);
        if (parsed.has(key)) throw new Error('Duplicate fee on CSV row ' + (index + 2) + '.');
        parsed.set(key, { ...result.data, value: String(result.data.fee) });
    }
    if (!parsed.size || parsed.size > 1000) throw new Error('Import between 1 and 1,000 fees for the selected year.');
    return [...parsed.values()];
}

export default function LearnerFeeStructure({ focusKey, plan, cohorts, initialYear, busy, onSave }: {
    plan: LearnerProjection;
    cohorts: Cohort[];
    focusKey?: string;
    initialYear?: number;
    busy: boolean;
    onSave: (year: number, fees: LearnerFee[]) => Promise<boolean>;
}) {
    const [yearText, setYearText] = useState(String(initialYear ?? plan.sourceYear + 1));
    const [drafts, setDrafts] = useState<Record<string, FeeEntry[]>>({});
    const [notice, setNotice] = useState('');
    const [importing, setImporting] = useState(false);
    const year = Number(yearText);
    const validYear = historicYearSchema.safeParse(year).success;
    const draft = drafts[year];
    const saved = plan.feeSchedules?.[year] ?? plan.assumptions.flatMap(row => {
        const fee = row.annual?.[year]?.fee ?? (year === plan.sourceYear + 1 ? row.fee : undefined);
        return fee === undefined ? [] : [{ curriculum: row.curriculum, grade: row.grade, mode: row.mode, fee }];
    });
    const current = draft ?? saved.map(row => ({ ...row, value: String(row.fee) }));
    const entries = new Map<string, FeeEntry>(cohorts.map(row => [cohortKey(row), { ...row, value: '' }]));
    for (const row of current) entries.set(cohortKey(row), row);
    const rows = [...entries.values()].sort((a, b) => a.curriculum.localeCompare(b.curriculum) ||
        a.grade.localeCompare(b.grade, undefined, { numeric: true }) || a.mode.localeCompare(b.mode));
    const disabled = busy || importing || !validYear;

    async function importFees(file: File) {
        setImporting(true);
        try {
            if (file.size > 2 * 1024 * 1024) throw new Error('Upload a CSV under 2 MB.');
            const incoming = readFeeCsv(await file.text(), year);
            const updated = new Map(current.map(row => [cohortKey(row), row]));
            for (const row of incoming) updated.set(cohortKey(row), row);
            setDrafts(previous => ({ ...previous, [year]: [...updated.values()] }));
            setNotice(incoming.length + ' fees imported for review. Save the fee structure to use them in Learner Growth.');
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Could not read the fee CSV.');
        } finally { setImporting(false); }
    }

    async function saveFees() {
        const values = current.filter(row => row.value.trim());
        const fees: LearnerFee[] = [];
        for (const row of values) {
            const parsed = learnerFee.safeParse({ ...row, fee: Number(row.value) });
            if (!parsed.success) {
                setNotice('Enter a valid non-negative fee for ' + [row.curriculum, row.grade, row.mode].join(' · ') + '.');
                return;
            }
            fees.push(parsed.data);
        }
        if (fees.length > 1000) { setNotice('Save at most 1,000 fees per year.'); return; }
        if (await onSave(year, fees)) {
            setDrafts(previous => { const updated = { ...previous }; delete updated[year]; return updated; });
            setNotice('Fee structure saved for ' + year + '.');
        }
    }

    function downloadTemplate() {
        const csv = writeCsvRows([headings, ...rows.map(row => [row.curriculum, row.grade, row.mode, row.value])]);
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'Learner_Fees_' + year + '.csv';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return <form className="space-y-3" onSubmit={event => { event.preventDefault(); void saveFees(); }}>
        <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-sm font-medium">Fee year
                <input type="number" className={field + ' w-28'} min={2000} max={2199} step={1} required
                    value={yearText} disabled={busy || importing} onChange={event => { setYearText(event.target.value); setNotice(''); }} />
            </label>
            <button type="button" className={action} disabled={disabled} onClick={downloadTemplate}>Download fee CSV template</button>
            <label className={action + ' focus-within:outline focus-within:outline-2 focus-within:outline-brand-primary' + (disabled ? ' opacity-50' : ' cursor-pointer')}>Import fee CSV
                <input type="file" className="sr-only" aria-label="Import fee CSV" accept=".csv,text/csv" disabled={disabled}
                    onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void importFees(file); }} />
            </label>
            <button type="submit" className="rounded-md bg-brand-primary px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                disabled={disabled || !draft}>Save fee structure</button>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">Enter the fee in rand per learner for each curriculum, grade and mode. Save to use the schedule in Learner Growth.</p>
        {notice && <p className="text-sm" role="status">{notice}</p>}
        {validYear && <div className="max-h-[var(--workspace-table-height,60vh)] overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
            <table aria-label="Fee structure" className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-brand-navy text-white"><tr>{['Curriculum', 'Grade', 'Mode', 'Fee per learner (R)'].map(name => <th key={name} className="px-3 py-2">{name}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                    {rows.map(row => <tr key={cohortKey(row)}>
                        <td className="px-3 py-2">{row.curriculum}</td><td className="px-3 py-2">{row.grade}</td><td className="px-3 py-2">{row.mode}</td>
                        <td className="px-3 py-2"><input type="number" min={0} max={99999999} step={0.01} placeholder="—" value={row.value}
                            autoFocus={focusKey === cohortKey(row)}
                            aria-label={'Fee for ' + [row.curriculum, row.grade, row.mode].join(' · ')} className={field + ' w-28'} disabled={disabled}
                            onChange={event => {
                                const next = { ...row, value: event.target.value };
                                setDrafts(previous => ({ ...previous, [year]: [...current.filter(item => cohortKey(item) !== cohortKey(row)), next] }));
                            }} /></td>
                    </tr>)}
                    {!rows.length && <tr><td colSpan={4} className="px-3 py-4">Import a fee CSV to add curriculum, grade and mode rows.</td></tr>}
                </tbody>
            </table>
        </div>}
    </form>;
}
