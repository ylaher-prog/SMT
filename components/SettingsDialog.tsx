import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { XMarkIcon } from './Icons';

export default function SettingsDialog({ title, onClose, children, compact = false, busy = false }: {
    title: string;
    onClose: () => void;
    children: ReactNode;
    compact?: boolean;
    busy?: boolean;
}) {
    const id = useId();
    const dialog = useRef<HTMLDialogElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);

    useLayoutEffect(() => {
        const element = dialog.current;
        const previousFocus = document.activeElement;
        element?.showModal();
        return () => {
            element?.close();
            if (document.activeElement === document.body && previousFocus instanceof HTMLElement && previousFocus.isConnected) {
                previousFocus.focus({ preventScroll: true });
            }
        };
    }, []);

    useLayoutEffect(() => { heading.current?.focus(); }, [title]);

    return <dialog ref={dialog} aria-labelledby={id} aria-busy={busy}
        className={`m-auto max-h-[88dvh] w-[calc(100%-2rem)] overflow-auto rounded-xl border border-slate-200 bg-white p-0 text-slate-900 backdrop:bg-slate-950/45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 ${compact ? 'max-w-lg' : 'max-w-3xl'}`}
        onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-700 sm:px-6">
            <h2 id={id} tabIndex={-1} ref={heading} className="text-lg font-semibold">{title}</h2>
            <button type="button" disabled={busy} aria-label="Close dialog"
                className="rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800" onClick={onClose}>
                <XMarkIcon className="h-5 w-5" aria-hidden="true" />
            </button>
        </header>
        <div className="p-5 sm:p-6">{children}</div>
    </dialog>;
}
