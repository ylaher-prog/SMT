import { useRef, useState } from 'react';
import { academicColourPattern, type AcademicColourKind } from '../utils/academicColours';
import { useAcademicColour, useAcademicPalette } from './AcademicColours';

const palette = [
    ['Sky', '#0284C7'], ['Ocean', '#2563EB'], ['Indigo', '#4F46E5'], ['Violet', '#7C3AED'],
    ['Magenta', '#C026D3'], ['Rose', '#BE185D'], ['Red', '#DC2626'], ['Orange', '#EA580C'],
    ['Amber', '#B45309'], ['Olive', '#4D7C0F'], ['Green', '#15803D'], ['Teal', '#0F766E'],
    ['Steel', '#475569'], ['Brown', '#8B5E3C'],
];
const action = 'rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800';

export default function AcademicColourPicker({ kind, value, label }: { kind: AcademicColourKind; value: string; label: string }) {
    const current = useAcademicColour(kind, value);
    const { available, save } = useAcademicPalette();
    const dialog = useRef<HTMLDialogElement>(null);
    const [draft, setDraft] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const valid = academicColourPattern.test(draft);

    async function submit(colour: string | null) {
        setBusy(true);
        setError('');
        try {
            await save(kind, value, colour);
            dialog.current?.close();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'The colour could not be saved.');
        } finally {
            setBusy(false);
        }
    }

    return <>
        <button type="button" aria-label={`Choose colour for ${label}`} aria-haspopup="dialog" className={action}
            onClick={() => { setDraft(current ?? ''); setError(''); dialog.current?.showModal(); }}>
            <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-3 w-3 rounded-full border border-slate-400 dark:border-slate-500" style={{ backgroundColor: current }} />
                Colour
            </span>
        </button>
        <dialog ref={dialog} aria-label={`Colour for ${label}`} className="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-sm rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            <h3 className="text-lg font-semibold">Colour for {label}</h3>
            <fieldset disabled={busy || !available} className="mt-4 min-w-0">
                <legend className="text-sm font-medium">Palette</legend>
                <div className="mt-2 grid grid-cols-7 gap-2">
                    {palette.map(([name, hex]) => <button type="button" key={hex} title={name} aria-label={name} aria-pressed={draft.toLowerCase() === hex.toLowerCase()}
                        className="aspect-square min-w-0 rounded-md border border-black/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:ring-2 aria-pressed:ring-slate-800 aria-pressed:ring-offset-2 dark:aria-pressed:ring-white dark:ring-offset-slate-900"
                        style={{ backgroundColor: hex }} onClick={() => setDraft(hex)} />)}
                </div>
                <div className="mt-4 flex items-end gap-3">
                    <label className="grid gap-1 text-sm font-medium">Custom
                        <input type="color" className="h-9 w-14 rounded border border-slate-300 dark:border-slate-600"
                            value={valid ? draft : '#475569'} onChange={event => setDraft(event.currentTarget.value)} />
                    </label>
                    <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium">Hex code
                        <input type="text" placeholder="#2563EB" maxLength={7} spellCheck={false} value={draft}
                            className="h-9 min-w-0 rounded-md border border-slate-300 bg-transparent px-2 dark:border-slate-600"
                            onChange={event => setDraft(event.currentTarget.value.trim())} />
                    </label>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button type="button" className="rounded-md bg-brand-navy px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50" disabled={!valid}
                        onClick={() => void submit(draft)}>Save colour</button>
                    {current && <button type="button" className={action} onClick={() => void submit(null)}>Remove colour</button>}
                </div>
            </fieldset>
            {!available && <p role="status" className="mt-3 text-sm">The saved palette is unavailable. Reopen SMT to try again.</p>}
            {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
            <button type="button" className={`mt-3 ${action}`} disabled={busy} onClick={() => dialog.current?.close()}>Close</button>
        </dialog>
    </>;
}
