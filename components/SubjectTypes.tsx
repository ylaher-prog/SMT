import { useState } from 'react';
import { subjectTypeOptions, type SetupData } from '../utils/academicSetup2027';
import SettingsDialog from './SettingsDialog';

type Props = {
    data: SetupData;
    busy: boolean;
    save: (next: SetupData) => Promise<{ ok: boolean; message?: string }>;
};
const button = 'rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-50';
const primary = button + ' bg-indigo-600';
const field = 'mt-2 w-full rounded-lg border p-2 dark:border-slate-600 dark:bg-slate-800';

export default function SubjectTypes({ data, busy, save }: Props) {
    const types = subjectTypeOptions(data);
    const [draft, setDraft] = useState<{ original: string; removing: boolean }>();
    const [value, setValue] = useState('');
    const [error, setError] = useState('');
    const counts = new Map<string, number>();
    for (const row of data.subjects) {
        const type = row.Type?.trim();
        if (type) counts.set(type, (counts.get(type) ?? 0) + 1);
    }
    const original = draft?.original ?? '';
    const removing = draft?.removing;
    const count = counts.get(original) ?? 0;
    const others = types.filter(t => t !== original);
    const action = removing ? 'Remove' : original ? 'Edit' : 'Add';

    function open(type = '', remove = false) {
        setDraft({ original: type, removing: remove });
        setValue(remove ? '' : type);
        setError('');
    }

    async function apply() {
        const name = value.trim();
        if (!removing && others.some(t => t.toLowerCase() === name.toLowerCase())) {
            setError('This subject type already exists.');
            return;
        }
        if (removing && count && !others.includes(name)) return;
        const result = await save({
            ...data,
            subjectTypes: removing ? others : [...others, name],
            subjects: count ? data.subjects.map(row => row.Type?.trim() === original ? { ...row, Type: name } : row) : data.subjects,
        });
        if (result.ok) setDraft(undefined);
        else setError(result.message || 'Could not save subject types.');
    }

    return <section aria-label="Subject Types" className="rounded-xl border text-sm dark:border-slate-700">
        <div className="flex items-center justify-between p-4">
            <strong>Subject Types ({types.length})</strong>
            <button type="button" disabled={busy} className={primary} onClick={() => open()}>Add subject type</button>
        </div>
        {types.map(type => <div key={type} className="flex flex-wrap items-center gap-4 border-t p-4 dark:border-slate-700">
            <strong className="mr-auto break-all">{type}</strong>
            <span className="opacity-75">{counts.get(type) ?? 0} {counts.get(type) === 1 ? 'subject' : 'subjects'}</span>
            <button type="button" disabled={busy} aria-label={'Edit ' + type} className="font-semibold text-indigo-700 dark:text-indigo-300" onClick={() => open(type)}>Edit</button>
            <button type="button" disabled={busy} aria-label={'Remove ' + type} className="text-red-700 dark:text-red-300" onClick={() => open(type, true)}>Remove</button>
        </div>)}
        {draft && <SettingsDialog compact title={action + ' subject type'} busy={busy} onClose={() => setDraft(undefined)}>
            <form className="space-y-4" onSubmit={event => { event.preventDefault(); void apply(); }}>
                {removing ? <>
                    <p>Remove <strong>{original}</strong> from this setup?</p>
                    {count > 0 && (others.length ? <label className="block">Move {count} linked {count === 1 ? 'subject' : 'subjects'} to
                        <select required className={field} value={value} onChange={event => setValue(event.target.value)}>
                            <option value="">Choose replacement</option>
                            {others.map(type => <option key={type}>{type}</option>)}
                        </select>
                    </label> : <p>Add another type first to move the linked subjects.</p>)}
                </> : <>
                    <label className="block">Type name
                        <input required className={field} maxLength={2400} value={value}
                            onChange={event => { setValue(event.target.value); setError(''); }} />
                    </label>
                    {count > 0 && <p>This updates {count} linked {count === 1 ? 'subject' : 'subjects'}.</p>}
                </>}
                {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
                <div className="flex justify-end gap-4">
                    <button type="button" disabled={busy} onClick={() => setDraft(undefined)}>Cancel</button>
                    <button type="submit" className={removing ? button + ' bg-red-700' : primary}
                        disabled={busy || ((!removing || count > 0) && !value.trim())}>{removing ? 'Remove type' : 'Save type'}</button>
                </div>
            </form>
        </SettingsDialog>}
    </section>;
}
