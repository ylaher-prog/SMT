import { useId, useState } from 'react';
import { cohortKey } from '../utils/learnerProjections';
import { term3RowSchema, type Cohort, type Term3Row } from '../utils/learnerProjectionSchema';

const columns = [
    ['curriculum', 'Curriculum'], ['grade', 'Grade'], ['mode', 'Delivery mode'], ['group', 'Class'], ['learners', 'Learners'],
] as const;
const field = 'w-full rounded-md border border-slate-300 bg-transparent px-2.5 py-2 text-sm dark:border-slate-600';
const button = 'rounded-md border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800';
const blank = { curriculum: '', grade: '', mode: '', group: '', learners: '' };

export default function Term3Capture({ rows, cohorts, search, editable, onChange }: {
    rows: Term3Row[];
    cohorts: Cohort[];
    search: string;
    editable: boolean;
    onChange: (rows: Term3Row[]) => void;
}) {
    const prefix = useId();
    const [values, setValues] = useState(blank);
    const [editId, setEditId] = useState<string>();
    const [error, setError] = useState('');
    const visible = rows.filter(row => [row.curriculum, row.grade, row.mode, row.group].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
    const suggestions = [...cohorts, ...rows];

    function submit() {
        const parsed = term3RowSchema.safeParse({ ...values, id: editId ?? crypto.randomUUID(), learners: Number(values.learners) });
        if (!parsed.success || !values.learners.trim()) { setError('Enter a curriculum, grade, delivery mode and a whole learner count.'); return; }
        const row = parsed.data;
        const duplicate = row.group && rows.some(existing => existing.id !== row.id && cohortKey(existing) === cohortKey(row) &&
            existing.group.toLowerCase() === row.group.toLowerCase());
        if (duplicate) { setError('This class is already captured for the same curriculum, grade and mode. Edit its existing row.'); return; }
        onChange(editId ? rows.map(existing => existing.id === editId ? row : existing) : [...rows, row]);
        setEditId(undefined);
        setValues({ ...values, group: '', learners: '' });
        setError('');
    }

    return <>
        {editable && <form className="mt-4" aria-label="Capture Term 3 counts" onSubmit={event => { event.preventDefault(); submit(); }}>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-[2fr_1fr_1.5fr_1fr_1fr_auto] lg:items-end">
                {columns.map(([key, label]) => {
                    const numeric = key === 'learners';
                    const suggest = key !== 'group' && !numeric;
                    return <label key={key} className="min-w-0 space-y-1 text-sm font-medium">
                        <span>{label}{key === 'group' && ' (optional)'}</span>
                        <input className={field} name={key} type={numeric ? 'number' : 'text'} required={key !== 'group'} min={numeric ? 0 : undefined}
                            max={numeric ? 999999 : undefined} step={numeric ? 1 : undefined} maxLength={numeric ? undefined : 160}
                            list={suggest ? prefix + key : undefined} value={values[key]}
                            onChange={event => setValues({ ...values, [key]: event.target.value })} />
                        {suggest && <datalist id={prefix + key}>{[...new Set(suggestions.map(row => row[key]))].sort().map(value => <option key={value} value={value} />)}</datalist>}
                    </label>;
                })}
                <button className={button} type="submit">{editId ? 'Update count' : 'Add count'}</button>
            </div>
            {editId && <button type="button" className="mt-2 text-sm underline"
                onClick={() => { setEditId(undefined); setValues(blank); setError(''); }}>Cancel edit</button>}
            {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
        </form>}
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
            {rows.length} rows captured. Leave Class blank to enter a cohort total. When class rows exist for the same cohort, the pivot uses those rows to avoid double-counting.
        </p>
        {visible.length > 0 && <div className="mt-2 max-h-96 overflow-auto rounded-md border border-slate-200 dark:border-slate-700">
            <table aria-label="Raw Term 3 counts" className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-100 text-left dark:bg-slate-800"><tr>
                    {columns.map(([key, label]) => <th key={key} scope="col" className="whitespace-nowrap px-3 py-2">{label}</th>)}
                    {editable && <th scope="col" className="px-3 py-2 text-right">Actions</th>}
                </tr></thead>
                <tbody>{visible.map(row => <tr key={row.id} className="border-t border-slate-200 dark:border-slate-700">
                    {columns.map(([key]) => <td key={key} className="px-3 py-2">{key === 'group' ? row.group || 'Cohort total' : row[key]}</td>)}
                    {editable && <td className="whitespace-nowrap px-3 py-2 text-right">
                        <button type="button" className="mr-3 underline" onClick={event => {
                            setEditId(row.id);
                            setValues({ curriculum: row.curriculum, grade: row.grade, mode: row.mode, group: row.group, learners: String(row.learners) });
                            setError('');
                            (event.currentTarget.closest('section')?.querySelector('input[name="curriculum"]') as HTMLInputElement | null)?.focus();
                        }}>Edit</button>
                        <button type="button" className="text-brand-primary underline dark:text-rose-300" onClick={() => {
                            if (editId === row.id) { setEditId(undefined); setValues(blank); }
                            onChange(rows.filter(item => item.id !== row.id));
                        }}>Remove</button>
                    </td>}
                </tr>)}</tbody>
            </table>
        </div>}
    </>;
}
