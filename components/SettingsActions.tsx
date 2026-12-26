import { useRef, type ReactNode } from 'react';
import { ChevronDownIcon } from './Icons';

export default function SettingsActions({ label, children, align = 'right' }: { label: string; children: ReactNode; align?: 'left' | 'right' }) {
    const details = useRef<HTMLDetailsElement>(null);
    function close() {
        details.current?.querySelector('summary')?.focus();
        if (details.current) details.current.open = false;
    }

    return <details ref={details} className="relative"
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}
        onKeyDown={event => { if (event.key === 'Escape' && details.current?.open) { event.stopPropagation(); close(); } }}>
        <summary role="button" className="flex min-h-10 cursor-pointer list-none items-center justify-center gap-2 rounded-md border border-slate-300 px-3 text-sm font-semibold hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800">
            {label}<ChevronDownIcon className="h-4 w-4" aria-hidden="true" />
        </summary>
        <div className={`absolute ${align === 'left' ? 'left-0' : 'right-0'} z-20 mt-1 grid min-w-44 gap-1 rounded-lg border border-slate-200 bg-white p-1.5 shadow-md dark:border-slate-700 dark:bg-slate-900`}
            onClick={event => { if (event.target instanceof HTMLElement && event.target.closest('button')) close(); }}>
            {children}
        </div>
    </details>;
}
