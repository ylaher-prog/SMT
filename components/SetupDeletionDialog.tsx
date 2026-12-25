import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SetupDeletionImpact } from '../utils/setupCatalogue';

export default function SetupDeletionDialog({ impact, busy, error, onClose, onConfirm }: {
    impact: SetupDeletionImpact;
    busy: boolean;
    error: string;
    onClose: () => void;
    onConfirm: (confirmation: string) => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const [confirmation, setConfirmation] = useState('');
    useEffect(() => {
        dialog.current?.showModal();
        heading.current?.focus();
    }, []);

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!busy && !impact.active && confirmation.trim() === impact.setup.name) onConfirm(confirmation.trim());
    }

    return <dialog ref={dialog} aria-labelledby="delete-setup-title" onCancel={event => {
        event.preventDefault();
        if (!busy) onClose();
    }} className="m-auto max-h-[88vh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-lg backdrop:bg-slate-950/60 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
        <form onSubmit={submit} className="space-y-4">
            <header>
                <h2 ref={heading} tabIndex={-1} id="delete-setup-title" className="text-lg font-semibold">Delete {impact.setup.name}?</h2>
                <p className="mt-1 text-sm">This permanently removes this setup and its records. The school portal will no longer be able to use it.</p>
            </header>
            {impact.active && <p role="alert" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                This is the active setup. Make another academic setup active before deleting it.
            </p>}
            <section aria-label="Data that will be deleted" className="space-y-2">
                <h3 className="text-sm font-semibold">Data that will be deleted</h3>
                <p className="text-sm">Setup name and calendar from {impact.setup.startDate} to {impact.setup.endDate}{impact.completed ? ', including completion status' : ''}.</p>
                <ul className="grid gap-2 text-sm sm:grid-cols-2">
                    {impact.counts.map(({ label, count, links }) => <li key={label} className="rounded-md border border-slate-200 px-3 py-2 dark:border-slate-700">
                        <p><strong>{label}</strong>{` (${count})`}</p>
                        {links && <p className="text-xs text-slate-600 dark:text-slate-400">{links}</p>}
                    </li>)}
                </ul>
            </section>
            <section aria-label="Linked portal data" className="space-y-1 text-sm">
                <h3 className="font-semibold">Linked portal data</h3>
                <p>Dashboard, Academic Team, Allocations, Timetable and academic filters will no longer use these records. Saved timetable history, time constraints, group grid preferences and other workspace records tied to this setup stay in workspace storage and lose their setup link.</p>
                <p>Other setups, including copies, keep their own records.</p>
            </section>
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
            {!impact.active && <label className="block text-sm font-medium">Type the setup name to confirm
                <input value={confirmation} disabled={busy} onChange={event => setConfirmation(event.target.value)}
                    className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-800" />
            </label>}
            <div className="flex justify-end gap-2">
                <button type="button" disabled={busy} className="rounded-md border px-3 py-2 text-sm" onClick={onClose}>Cancel</button>
                <button type="submit" disabled={busy || impact.active || confirmation.trim() !== impact.setup.name}
                    className="rounded-md bg-red-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Delete permanently</button>
            </div>
        </form>
    </dialog>;
}
