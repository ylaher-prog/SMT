import { useEffect, useId, useRef, useState } from 'react';
import { AcademicColourLabel } from './AcademicColours';
import type { AcademicColourKind } from '../utils/academicColours';

interface MultiSelectFilterProps {
    label: string;
    colourKind?: AcademicColourKind;
    options: { id: string; name: string; colourValue?: string }[];
    selected: string[];
    onChange: (selected: string[]) => void;
    field?: boolean;
    floating?: boolean;
    disabled?: boolean;
    emptyLabel?: string;
}

export default function MultiSelectFilter({ label, colourKind, options, selected, onChange, field = false, floating = false, disabled = false, emptyLabel }: MultiSelectFilterProps) {
    const id = useId();
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const container = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const searchInput = useRef<HTMLInputElement>(null);
    const expanded = open && !disabled;
    const chosen = new Set(selected);
    const byId = new Map(options.map(option => [option.id, option]));
    const visible = options.filter(option => `${option.name} ${option.id}`.toLowerCase().includes(search.trim().toLowerCase()));
    const visibleIds = new Set(visible.map(option => option.id));
    const allVisible = visible.length > 0 && visible.every(option => chosen.has(option.id));

    useEffect(() => {
        if (!expanded) return;
        searchInput.current?.focus();
        function dismiss(event: MouseEvent) {
            if (!container.current?.contains(event.target as Node)) {
                setOpen(false);
                setSearch('');
            }
        }
        document.addEventListener('click', dismiss);
        return () => document.removeEventListener('click', dismiss);
    }, [expanded]);

    const optionLabel = (optionId: string) => {
        const option = byId.get(optionId);
        const name = option?.name ?? optionId;
        return colourKind ? <AcademicColourLabel kind={colourKind} value={option?.colourValue ?? optionId}>{name}</AcademicColourLabel> : name;
    };
    const remove = (optionId: string) => onChange(selected.filter(value => value !== optionId));
    const summary = selected.length ? (selected.length === 1 ? optionLabel(selected[0]) : `${selected.length}${field ? '' : ` ${label.toLowerCase()}`} selected`) :
        emptyLabel ?? (field ? `Select ${label.toLowerCase()}` : `All ${label}`);

    return (
        <div ref={container} className="relative min-w-0" onKeyDown={event => {
            if (event.key !== 'Escape' || !expanded) return;
            event.stopPropagation();
            setOpen(false);
            setSearch('');
            trigger.current?.focus();
        }}>
            {field && <span id={`${id}-label`} className="mb-1 block text-sm font-medium">{label}</span>}
            <button ref={trigger} type="button" disabled={disabled}
                aria-labelledby={field ? `${id}-label` : undefined} aria-expanded={expanded} aria-controls={expanded ? id : undefined}
                onClick={() => { setOpen(!expanded); setSearch(''); }}
                className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-800 shadow-sm hover:border-brand-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-primary disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
                <span className="min-w-0 truncate">{summary}</span>
                <svg aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="m6 9 6 6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
            </button>
            {field && !floating && selected.length > 0 && <ul aria-label={`Selected ${label.toLowerCase()}`} className="mt-2 flex flex-wrap gap-1.5">
                {selected.slice(0, 3).map(optionId => <li key={optionId} className="inline-flex max-w-full items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800">
                    <span className="truncate">{optionLabel(optionId)}</span>
                    <button type="button" disabled={disabled} onClick={() => remove(optionId)} aria-label={`Remove ${byId.get(optionId)?.name ?? optionId}`}
                        className="rounded px-1 text-sm leading-none hover:bg-slate-200 focus-visible:outline dark:hover:bg-slate-700">×</button>
                </li>)}
                {selected.length > 3 && <li className="px-2 py-1 text-xs text-slate-600 dark:text-slate-300">+{selected.length - 3} more</li>}
            </ul>}
            {expanded && <div id={id} role="group" aria-label={`${label} options`}
                className={`${field && !floating ? 'relative' : 'absolute z-30 min-w-[min(13rem,100%)]'} mt-1 w-full rounded-lg border border-slate-200 bg-white text-slate-800 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100`}>
                <div className="border-b border-slate-200 p-2 dark:border-slate-700">
                    <input ref={searchInput} type="search" aria-label={`Search ${label.toLowerCase()}`} placeholder="Search options"
                        value={search} onChange={event => setSearch(event.target.value)}
                        className="w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
                    <div className="mt-2 flex flex-wrap justify-between gap-2 px-1 text-xs font-medium">
                        <button type="button" disabled={!visible.length} className="rounded text-brand-primary hover:underline disabled:opacity-40 dark:text-rose-300"
                            onClick={() => onChange(allVisible ? selected.filter(value => !visibleIds.has(value)) : [...new Set([...selected, ...visibleIds])])}>
                            {allVisible ? 'Deselect visible' : 'Select visible'}
                        </button>
                        <button type="button" disabled={!selected.length} className="rounded text-slate-600 hover:underline disabled:opacity-40 dark:text-slate-300"
                            onClick={() => onChange([])}>Clear selection</button>
                    </div>
                </div>
                <div className="max-h-56 overflow-y-auto p-1.5">
                    {visible.length ? visible.map(option => <label key={option.id}
                        className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 text-sm hover:bg-slate-100 has-[:checked]:bg-rose-50 dark:hover:bg-slate-800 dark:has-[:checked]:bg-rose-950/40">
                        <input type="checkbox" className="h-4 w-4 shrink-0 accent-brand-primary" checked={chosen.has(option.id)}
                            onChange={() => chosen.has(option.id) ? remove(option.id) : onChange([...selected, option.id])} />
                        <span className="min-w-0 break-words">{optionLabel(option.id)}</span>
                    </label>) : <p className="p-3 text-sm text-slate-600 dark:text-slate-300">{options.length ? 'No matching options.' : 'No options available.'}</p>}
                </div>
            </div>}
        </div>
    );
}
