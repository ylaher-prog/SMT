import { useEffect, useState, type FormEvent } from 'react';
import { setup2027Path } from '../utils/academicSetup2027';
import {
    academicSetupChanged, catalogueChangeSchema, changeCatalogue, createSetupRecord, initialCatalogue,
    localCatalogueKey, localSetupKey, readLocalCatalogue, readLocalSetup, type CatalogueChange,
    type SetupCalendar, type SetupCatalogue, type SetupMetadata,
} from '../utils/setupCatalogue';
import AcademicSetup2027 from './AcademicSetup2027';

const field = 'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800';
const button = 'rounded-md border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-50 dark:border-slate-600';
const primary = 'rounded-md bg-brand-navy px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-brand-primary';
const url = `${setup2027Path}?view=catalogue`;
const blankCalendar: SetupCalendar = { startDate: '', endDate: '', terms: [] };

export default function AcademicSetupCatalogue() {
    const hosted = import.meta.env.PROD;
    const [catalogue, setCatalogue] = useState<SetupCatalogue>(initialCatalogue);
    const [selected, setSelected] = useState('');
    const [form, setForm] = useState<'create' | 'calendar'>();
    const [calendar, setCalendar] = useState<SetupCalendar>(blankCalendar);
    const [name, setName] = useState('');
    const [copyFrom, setCopyFrom] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [editorPending, setEditorPending] = useState(false);
    const [busy, setBusy] = useState(false);
    const [ready, setReady] = useState(!hosted);
    const setup = catalogue.setups.find(entry => entry.id === (selected || catalogue.activeId)) ?? catalogue.setups[0];

    async function load(signal?: AbortSignal) {
        try {
            const result = hosted ? await readResponse<SetupCatalogue>(await fetch(url, { signal, cache: 'no-store' })) : readLocalCatalogue();
            if (!signal?.aborted) {
                setCatalogue(result);
                setReady(true);
                setError('');
            }
        } catch (cause) {
            if (!signal?.aborted) setError(cause instanceof Error ? cause.message : 'Academic setups could not be opened.');
        }
    }

    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, []);

    function open(next: 'create' | 'calendar') {
        setName(next === 'calendar' ? setup.name : '');
        setCalendar(next === 'calendar' ? setup : blankCalendar);
        setCopyFrom('');
        setForm(next);
        setError('');
        setNotice('');
    }

    async function apply(change: CatalogueChange) {
        const input = catalogueChangeSchema.safeParse(change);
        if (!input.success) { setError(input.error.issues[0].message); return; }
        setBusy(true);
        setError('');
        setNotice('');
        try {
            let result: { catalogue: SetupCatalogue; created?: SetupMetadata };
            if (hosted) {
                result = await readResponse(await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data) }));
            } else {
                const current = readLocalCatalogue();
                result = changeCatalogue(current, input.data);
                if (change.action === 'create' && result.created) {
                    const source = current.setups.find(entry => entry.id === change.copyFrom);
                    localStorage.setItem(localSetupKey(result.created.id), JSON.stringify(createSetupRecord(result.created.name, source && readLocalSetup(source))));
                }
                localStorage.setItem(localCatalogueKey, JSON.stringify(result.catalogue));
            }
            setCatalogue(result.catalogue);
            if (result.created) setSelected(result.created.id);
            if (change.action === 'activate') setSelected(change.id);
            setForm(undefined);
            setNotice(change.action === 'activate' ? 'The active academic setup was updated.' :
                change.action === 'create' ? 'Academic setup created.' : 'Calendar saved.');
            window.dispatchEvent(new Event(academicSetupChanged));
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Academic setups could not be saved.');
        } finally {
            setBusy(false);
        }
    }

    function submit(event: FormEvent) {
        event.preventDefault();
        void apply(form === 'create' ? { action: 'create', name, calendar, copyFrom: copyFrom || undefined } :
            { action: 'calendar', id: setup.id, calendar });
    }

    return <div className="space-y-4">
        <section aria-label="Academic setups" className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-700">
            {ready && <div className="flex flex-wrap items-end gap-2">
                <label className="w-full max-w-sm text-sm font-medium">Saved academic setups
                    <select className={field} value={setup.id} disabled={busy || editorPending} onChange={event => {
                        setSelected(event.target.value);
                        setForm(undefined);
                        setError('');
                        setNotice('');
                    }}>
                        {catalogue.setups.map(entry => <option key={entry.id} value={entry.id}>
                            {entry.name}{entry.id === catalogue.activeId ? ' (active)' : ''}
                        </option>)}
                    </select>
                </label>
                <button type="button" className={primary} disabled={busy || editorPending} onClick={() => open('create')}>Create academic setup</button>
                <button type="button" className={button} disabled={busy || editorPending} onClick={() => open('calendar')}>Edit calendar</button>
                {setup.id !== catalogue.activeId && <button type="button" className={button} disabled={busy || editorPending}
                    onClick={() => void apply({ action: 'activate', id: setup.id })}>Make active</button>}
            </div>}
            {ready && <p className="text-sm text-slate-600 dark:text-slate-300">{setup.startDate} to {setup.endDate}{setup.terms.length ? ` · ${setup.terms.length} ${setup.terms.length === 1 ? 'term' : 'terms'}` : ''}</p>}
            {!ready && !error && <p role="status">Opening academic setups…</p>}
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
            {!ready && error && <button type="button" className={button} onClick={() => void load()}>Try again</button>}
            {notice && <p role="status" className="text-sm">{notice}</p>}
            {form && <form aria-label={form === 'create' ? 'Create academic setup' : 'Edit setup calendar'} onSubmit={submit}
                className="space-y-4 rounded-lg bg-slate-50 p-4 dark:bg-slate-800">
                <fieldset disabled={busy || editorPending} className="space-y-4">
                    {form === 'create' && <label className="block text-sm font-medium">Setup name
                        <input required maxLength={120} className={field} value={name} onChange={event => setName(event.target.value)} />
                    </label>}
                    <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-sm font-medium">Start date
                            <input required type="date" className={field} value={calendar.startDate}
                                onChange={event => setCalendar({ ...calendar, startDate: event.target.value })} />
                        </label>
                        <label className="text-sm font-medium">End date
                            <input required type="date" className={field} value={calendar.endDate}
                                onChange={event => setCalendar({ ...calendar, endDate: event.target.value })} />
                        </label>
                    </div>
                    <fieldset className="space-y-3">
                        <legend className="text-sm font-semibold">Terms</legend>
                        {calendar.terms.map((term, index) => <div key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                            {(['name', 'startDate', 'endDate'] as const).map((key, fieldIndex) =>
                                <label key={key} className="text-sm font-medium">Term {index + 1} {['name', 'start', 'end'][fieldIndex]}
                                    <input required type={key === 'name' ? 'text' : 'date'} maxLength={key === 'name' ? 80 : undefined}
                                        className={field} value={term[key]} onChange={event => setCalendar({
                                            ...calendar, terms: calendar.terms.map((item, i) => i === index ? { ...item, [key]: event.target.value } : item),
                                        })} />
                                </label>)}
                            <button type="button" className={button} aria-label={`Remove term ${index + 1}`}
                                onClick={() => setCalendar({ ...calendar, terms: calendar.terms.filter((_, i) => i !== index) })}>Remove</button>
                        </div>)}
                        <button type="button" className={button} disabled={calendar.terms.length >= 24}
                            onClick={() => setCalendar({ ...calendar, terms: [...calendar.terms, {
                                name: `Term ${calendar.terms.length + 1}`, startDate: '', endDate: '',
                            }] })}>Add term</button>
                    </fieldset>
                    {form === 'create' && <label className="block text-sm font-medium">Copy from a saved setup
                        <select className={field} value={copyFrom} onChange={event => setCopyFrom(event.target.value)}>
                            <option value="">Start with an empty setup</option>
                            {catalogue.setups.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                        </select>
                    </label>}
                    <div className="flex gap-2">
                        <button type="submit" className={primary}>{form === 'create' ? 'Create setup' : 'Save calendar'}</button>
                        <button type="button" className={button} onClick={() => { setForm(undefined); setError(''); }}>Cancel</button>
                    </div>
                </fieldset>
            </form>}
        </section>
        {ready && <div key={setup.id}><AcademicSetup2027 metadata={setup} onPendingChange={setEditorPending} /></div>}
    </div>;
}

async function readResponse<T>(response: Response): Promise<T> {
    const body = await response.json().catch(() => undefined);
    if (!response.ok || !body) throw new Error(body?.error || 'Could not open or save academic setups.');
    return body;
}
