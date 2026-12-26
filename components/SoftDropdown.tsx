import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDownIcon } from './Icons';

export type DropdownOption = { value: string; label: string };

export default function SoftDropdown({ label, options, value, onChange, disabled, editable = false, wrap = false, name, className = '' }: {
    label: string;
    options: DropdownOption[];
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
    editable?: boolean;
    wrap?: boolean;
    name?: string;
    className?: string;
}) {
    const id = useId();
    const trigger = useRef<HTMLInputElement | HTMLButtonElement>(null);
    const popup = useRef<HTMLDivElement>(null);
    const typeahead = useRef({ last: 0, text: '' });
    const [active, setActive] = useState(-1);
    const [open, setOpen] = useState(false);
    const expanded = open && !disabled;
    const shown = editable ? options.filter(option => option.label.toLowerCase().includes(value.trim().toLowerCase())) : options;
    const owner = trigger.current?.closest('dialog') ?? document.body;
    const display = options.find(option => option.value === value)?.label ?? value;

    useLayoutEffect(() => {
        if (!expanded || !trigger.current || !popup.current) return;
        const anchor = trigger.current;
        const list = popup.current;
        const rect = anchor.getBoundingClientRect();
        const width = Math.min(Math.max(rect.width, 170), window.innerWidth - 24);
        const spaceBelow = window.innerHeight - rect.bottom;
        const above = spaceBelow < 225 && rect.top > spaceBelow;
        list.style.width = `${width}px`;
        list.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`;
        list.style.maxHeight = `${Math.min(260, (above ? rect.top : spaceBelow) - 8)}px`;
        if (above) list.style.bottom = `${window.innerHeight - rect.top + 4}px`;
        else list.style.top = `${rect.bottom + 4}px`;
        function dismiss() { setOpen(false); }
        function dismissIfMoved() {
            const current = anchor.getBoundingClientRect();
            if (Math.abs(current.left - rect.left) > 1 || Math.abs(current.top - rect.top) > 1) dismiss();
        }
        window.addEventListener('scroll', dismissIfMoved, true);
        window.addEventListener('resize', dismiss);
        return () => {
            window.removeEventListener('scroll', dismissIfMoved, true);
            window.removeEventListener('resize', dismiss);
        };
    }, [expanded, shown.length > 0]);

    useLayoutEffect(() => {
        const list = popup.current;
        const item = list?.children[active];
        if (!list || !item) return;
        const view = list.getBoundingClientRect();
        const option = item.getBoundingClientRect();
        if (option.bottom > view.bottom) list.scrollTop += option.bottom - view.bottom;
        else if (option.top < view.top) list.scrollTop -= view.top - option.top;
    }, [active]);

    function activate() {
        setActive(shown.findIndex(option => option.value === value));
        setOpen(true);
    }
    function pick(option: DropdownOption) {
        onChange(option.value);
        setOpen(false);
    }

    const shared = {
        role: 'combobox',
        'aria-label': label,
        'aria-expanded': expanded && shown.length > 0,
        'aria-controls': expanded && shown.length > 0 ? id : undefined,
        'aria-activedescendant': expanded && shown[active] ? `${id}-${active}` : undefined,
        onBlur: () => setOpen(false),
        disabled,
        className: `min-h-9 min-w-0 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-left text-sm text-slate-900 outline-none hover:border-slate-400 focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:focus-visible:ring-slate-500 ${className}`,
        onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLButtonElement>) => {
            if (event.key === 'Escape' && expanded && shown.length > 0) {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
                return;
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                if (!expanded) activate();
                const end = shown.length - 1;
                setActive(previous => event.key === 'ArrowDown' ? Math.min(previous + 1, end) : previous <= 0 ? end : previous - 1);
                return;
            }
            if (!expanded) return;
            if ((event.key === 'Enter' || (!editable && event.key === ' ')) && shown[active]) {
                event.preventDefault();
                pick(shown[active]);
            } else if (!editable && (event.key === 'Home' || event.key === 'End')) {
                event.preventDefault();
                setActive(event.key === 'Home' ? 0 : shown.length - 1);
            } else if (!editable && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
                event.preventDefault();
                const text = (event.timeStamp - typeahead.current.last < 700 ? typeahead.current.text : '') + event.key.toLowerCase();
                typeahead.current = { last: event.timeStamp, text };
                const match = shown.findIndex(option => option.label.toLowerCase().startsWith(text));
                if (match >= 0) setActive(match);
            }
        },
    };

    return <>
        {editable ? <input {...shared} ref={node => { trigger.current = node; }} autoComplete="off" name={name} required
            aria-autocomplete="list" value={value} onFocus={activate} onChange={event => { onChange(event.target.value); setActive(-1); setOpen(true); }} /> :
            <button {...shared} ref={node => { trigger.current = node; }} type="button"
                className={shared.className + ' flex items-center gap-2'} onClick={() => expanded ? setOpen(false) : activate()}>
                <span className={`min-w-0 flex-1 ${wrap ? 'break-words whitespace-normal' : 'truncate'}`}>{display}</span>
                <ChevronDownIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-300" />
            </button>}
        {expanded && shown.length > 0 && createPortal(<div id={id} ref={popup} role="listbox" aria-label={label}
            className="fixed z-[100] overflow-auto overscroll-contain rounded-lg border border-slate-300 bg-white p-1 shadow-lg dark:border-slate-600 dark:bg-slate-900"
            onMouseDown={event => event.preventDefault()}>
            {shown.map((option, index) => <div id={`${id}-${index}`} key={option.value} role="option" aria-selected={option.value === value}
                className={`flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-slate-900 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800 ${index === active ? 'bg-slate-100 dark:bg-slate-800' : ''}`}
                onClick={() => pick(option)}>
                <span className="grow break-words">{option.label}</span>
                {option.value === value && <span aria-hidden="true" className="text-teal-700 dark:text-teal-300">✓</span>}
            </div>)}
        </div>, owner)}
    </>;
}
