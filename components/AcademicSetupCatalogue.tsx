import { useEffect, useState, type FormEvent } from 'react';
import { setup2027Path } from '../utils/academicSetup2027';
import {
    academicSetupChanged, catalogueChangeSchema, changeCatalogue, copySectionKeys, copySectionLabels, createSetupRecord, initialCatalogue,
    localCatalogueKey, localSetupKey, readLocalCatalogue, readLocalSetup, setupDeletionImpact, toggleCopySection, type CatalogueChange,
    type CopySection, type SetupDeletionImpact,
    type SetupCalendar, type SetupCatalogue, type SetupMetadata,
} from '../utils/setupCatalogue';
import AcademicSetup2027 from './AcademicSetup2027';
import SetupDeletionDialog from './SetupDeletionDialog';
import SettingsActions from './SettingsActions';
import SettingsDialog from './SettingsDialog';
import { useSaveFeedback } from './SaveFeedback';

const field = 'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800';
const button = 'rounded-md border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-50 dark:border-slate-600';
const primary = 'rounded-md bg-brand-navy px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-brand-primary';
const menuButton = 'rounded-md px-3 py-2 text-left text-sm hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800';
const url = `${setup2027Path}?view=catalogue`;
const blankCalendar: SetupCalendar = { startDate: '', endDate: '', terms: [] };

export default function AcademicSetupCatalogue({teacherRequest}: {teacherRequest?: {code?:string; setupId:string; consumed:()=>void}}) {
    const announceSave = useSaveFeedback();
    const hosted = import.meta.env.PROD;
    const [catalogue, setCatalogue] = useState<SetupCatalogue>(initialCatalogue);
    const [selected, setSelected] = useState('');
    useEffect(() => { if (teacherRequest) setSelected(''); }, [teacherRequest]);
    const [form, setForm] = useState<'create' | 'calendar' | 'rename'>();
    const [calendar, setCalendar] = useState<SetupCalendar>(blankCalendar);
    const [name, setName] = useState('');
    const [copyFrom, setCopyFrom] = useState('');
    const [copySections, setCopySections] = useState<CopySection[]>([]);
    const [review, setReview] = useState<SetupDeletionImpact>();
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [editorPending, setEditorPending] = useState(false);
    const [busy, setBusy] = useState(false);
    const [ready, setReady] = useState(!hosted);
    const setup = catalogue.setups.find(entry => entry.id === (selected || catalogue.activeId)) ?? catalogue.setups[0];
    const formTitle = form === 'create' ? 'Create academic setup' : form === 'rename' ? 'Rename academic setup' : 'Edit setup calendar';

    function closeForm() {
        setForm(undefined);
        setError('');
    }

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

    function open(next: 'create' | 'calendar' | 'rename') {
        setName(next === 'create' ? '' : setup.name);
        setCalendar(next === 'calendar' ? setup : blankCalendar);
        setCopyFrom('');
        setCopySections([]);
        setForm(next);
        setError('');
        setNotice('');
    }

    async function openDeletion() {
        setBusy(true);
        setError('');
        setNotice('');
        try {
            const impact = hosted
                ? await readResponse<SetupDeletionImpact>(await fetch(`${setup2027Path}?view=delete-impact&id=${encodeURIComponent(setup.id)}`, { cache: 'no-store' }))
                : setupDeletionImpact(setup, readLocalSetup(setup), readLocalCatalogue().activeId);
            setReview(impact);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Could not review this setup for deletion.');
        } finally {
            setBusy(false);
        }
    }

    async function apply(change: CatalogueChange) {
        const input = catalogueChangeSchema.safeParse(change);
        if (!input.success) {
            setError(input.error.issues[0].message);
            announceSave('Setup catalogue', 'error', input.error.issues[0].message);
            return;
        }
        setBusy(true);
        setError('');
        setNotice('');
        announceSave('Setup catalogue', 'saving', 'Saving academic setup details.');
        try {
            let result: { catalogue: SetupCatalogue; created?: SetupMetadata };
            if (hosted) {
                result = await readResponse(await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data) }));
            } else {
                const current = readLocalCatalogue();
                result = changeCatalogue(current, input.data);
                if (change.action === 'create' && result.created) {
                    const source = current.setups.find(entry => entry.id === change.copyFrom);
                    localStorage.setItem(localSetupKey(result.created.id), JSON.stringify(createSetupRecord(result.created.name, source && readLocalSetup(source), change.copySections)));
                }
                if (change.action === 'delete') {
                    const target = current.setups.find(entry => entry.id === change.id)!;
                    if (setupDeletionImpact(target, readLocalSetup(target), current.activeId).reviewed !== change.reviewed) {
                        throw new Error('The setup changed. Review the current deletion details.');
                    }
                    localStorage.setItem(localCatalogueKey, JSON.stringify(result.catalogue));
                    localStorage.removeItem(localSetupKey(change.id));
                } else {
                    localStorage.setItem(localCatalogueKey, JSON.stringify(result.catalogue));
                }
            }
            setCatalogue(result.catalogue);
            if (result.created) setSelected(result.created.id);
            if (change.action === 'activate') setSelected(change.id);
            if (change.action === 'delete') {
                setSelected(result.catalogue.activeId);
                setReview(undefined);
            }
            setForm(undefined);
            const message = change.action === 'activate' ? 'The active academic setup was updated.' :
                change.action === 'create' ? 'Academic setup created.' : change.action === 'delete' ? 'Academic setup deleted.' : change.action === 'rename' ? 'Academic setup renamed.' : 'Calendar saved.';
            setNotice(message);
            announceSave('Setup catalogue', 'saved', message);
            window.dispatchEvent(new Event(academicSetupChanged));
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Academic setups could not be saved.';
            setError(message);
            announceSave('Setup catalogue', 'error', message);
        } finally {
            setBusy(false);
        }
    }

    function submit(event: FormEvent) {
        event.preventDefault();
        void apply(form === 'create' ? { action: 'create', name, calendar, copyFrom: copyFrom || undefined, copySections: copyFrom ? copySections : undefined } :
            form === 'rename' ? { action: 'rename', id: setup.id, name } : { action: 'calendar', id: setup.id, calendar });
    }

    return <div className="space-y-4">
        <section aria-label="Academic setups" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
            {ready && <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
                <label className="w-full max-w-xs text-sm font-medium">Saved academic setups
                    <select className={field} value={setup.id} disabled={busy || editorPending} onChange={event => {
                        setSelected(event.target.value);
                        setForm(undefined);
                        setError('');
                        setNotice('');
                    }}>
                        {catalogue.setups.map(entry => <option key={entry.id} value={entry.id}>
                            {entry.name}{entry.id === catalogue.activeId ? ' · 🟢 Active' : ''}
                        </option>)}
                    </select>
                </label>
                <div className="flex min-h-10 flex-1 flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                    {setup.id === catalogue.activeId && <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-600 dark:bg-emerald-400" />Active setup
                    </span>}
                    <span>{setup.startDate} to {setup.endDate}{setup.terms.length ? ` · ${setup.terms.length} ${setup.terms.length === 1 ? 'term' : 'terms'}` : ''}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className={`${primary} min-h-10`} disabled={busy || editorPending} onClick={() => open('create')}>Create academic setup</button>
                    {setup.id !== catalogue.activeId && <button type="button" className={`${button} min-h-10`} disabled={busy || editorPending}
                        onClick={() => void apply({ action: 'activate', id: setup.id })}>Make active</button>}
                    <SettingsActions label="Setup actions">
                        <button type="button" className={menuButton} disabled={busy || editorPending} onClick={() => open('calendar')}>Edit calendar</button>
                        <button type="button" className={menuButton} disabled={busy || editorPending} onClick={() => open('rename')}>Rename setup</button>
                        <button type="button" className={`${menuButton} text-red-700 dark:text-red-300`} disabled={busy || editorPending}
                            onClick={() => void openDeletion()}>Delete setup</button>
                    </SettingsActions>
                </div>
            </div>}
            {review && <SetupDeletionDialog impact={review} busy={busy} error={error}
                onClose={() => { setReview(undefined); setError(''); }}
                onConfirm={confirmation => void apply({ action: 'delete', id: review.setup.id, confirmation, reviewed: review.reviewed })} />}
            {!ready && !error && <p role="status">Opening academic setups…</p>}
            {error && !review && !form && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
            {!ready && error && <button type="button" className={button} onClick={() => void load()}>Try again</button>}
            {notice && <p role="status" className="text-sm">{notice}</p>}
            {form && <SettingsDialog title={formTitle} onClose={closeForm} compact={form === 'rename'} busy={busy}>
                <form aria-label={formTitle} onSubmit={submit} className="space-y-4">
                    {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
                    <fieldset disabled={busy || editorPending} className="space-y-4">
                        {form !== 'calendar' && <label className="block text-sm font-medium">Setup name
                            <input required maxLength={120} className={field} value={name} onChange={event => setName(event.target.value)} />
                        </label>}
                        {form !== 'rename' && <>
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
                                <select className={field} value={copyFrom} onChange={event => { setCopyFrom(event.target.value); setCopySections([]); }}>
                                    <option value="">Start with an empty setup</option>
                                    {catalogue.setups.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                                </select>
                            </label>}
                        </>}
                        {form === 'create' && copyFrom && <fieldset className="space-y-2">
                            <legend className="text-sm font-semibold">Parts to copy</legend>
                            <p className="text-sm text-slate-600 dark:text-slate-300">
                                SMT selects required parts automatically. Links to records you leave out are cleared in the copy. Allocations require groups, subjects and teachers.
                            </p>
                            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                {copySectionKeys.map(section => <label key={section} className="flex items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm dark:border-slate-700">
                                    <input type="checkbox" checked={copySections.includes(section)}
                                        onChange={event => setCopySections(current => toggleCopySection(current, section, event.target.checked))} />
                                    {copySectionLabels[section]}
                                </label>)}
                            </div>
                            <button type="button" className={button} onClick={() => setCopySections([...copySectionKeys])}>Select all parts</button>
                        </fieldset>}
                        <div className="flex gap-2">
                            <button type="submit" className={primary}>{form === 'create' ? 'Create setup' : form === 'rename' ? 'Save name' : 'Save calendar'}</button>
                            <button type="button" className={button} onClick={closeForm}>Cancel</button>
                        </div>
                    </fieldset>
                    </form>
            </SettingsDialog>}
        </section>
        {ready && <div key={setup.id}><AcademicSetup2027 teacherRequest={setup.id === catalogue.activeId && teacherRequest?.setupId===setup.id ? teacherRequest : undefined} metadata={setup} onPendingChange={setEditorPending} /></div>}
    </div>;
}

async function readResponse<T>(response: Response): Promise<T> {
    const body = await response.json().catch(() => undefined);
    if (!response.ok || !body) throw new Error(body?.error || 'Could not open or save academic setups.');
    return body;
}
