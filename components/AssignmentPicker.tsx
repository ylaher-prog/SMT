import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDownIcon } from './Icons';

type Option = { code: string; name: string; detail: string };

export default function AssignmentPicker({ value, title, label, colour, disabled, options, onChange }: {
    value: string;
    title: string;
    label: string;
    colour: string;
    disabled: boolean;
    options: () => Option[];
    onChange: (code: string) => void;
}) {
    const id = useId();
    const trigger = useRef<HTMLButtonElement>(null);
    const menu = useRef<HTMLDivElement>(null);
    const [active, setActive] = useState<number | null>(null);
    const open = active !== null && !disabled;
    const items = open ? options() : [];
    const keyboard = useRef(true);
    const typed = useRef({ text: '', time: 0 });

    function show() {
        keyboard.current = true;
        trigger.current?.focus({ preventScroll: true });
        setActive(Math.max(0, options().findIndex(item => item.code === value)));
    }

    function select(item: Option) {
        setActive(null);
        if (item.code !== value) onChange(item.code);
    }

    // The list lives outside the scrolling grid. Keep DOM focus on the combobox.
    useLayoutEffect(() => {
        const button = trigger.current;
        const list = menu.current;
        if (!button || !list) return;
        const rect = button.getBoundingClientRect();
        const width = Math.min(360, window.innerWidth - 24);
        const below = window.innerHeight - rect.bottom;
        const above = below < 260 && rect.top > below;
        list.style.width = `${width}px`;
        list.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))}px`;
        list.style.maxHeight = `${Math.min(340, (above ? rect.top : below) - 16)}px`;
        if (above) list.style.bottom = `${window.innerHeight - rect.top + 4}px`;
        else list.style.top = `${rect.bottom + 4}px`;
        function dismiss() { setActive(null); }
        function dismissIfMoved() {
            const current = button?.getBoundingClientRect();
            if (current && (Math.abs(current.top - rect.top) > 1 || Math.abs(current.left - rect.left) > 1)) dismiss();
        }
        window.addEventListener('scroll', dismissIfMoved, true);
        window.addEventListener('resize', dismiss);
        return () => {
            window.removeEventListener('scroll', dismissIfMoved, true);
            window.removeEventListener('resize', dismiss);
        };
    }, [open]);

    useLayoutEffect(() => {
        const list = menu.current;
        const option = active === null ? undefined : list?.children[active];
        if (!keyboard.current || !list || !option) return;
        const listRect = list.getBoundingClientRect();
        const optionRect = option.getBoundingClientRect();
        if (optionRect.bottom > listRect.bottom) list.scrollTop += optionRect.bottom - listRect.bottom + 4;
        else if (optionRect.top < listRect.top) list.scrollTop -= listRect.top - optionRect.top + 4;
    }, [active]);

    return <>
        <button ref={trigger} type="button" role="combobox" aria-label={label} aria-expanded={open}
            aria-controls={open ? id : undefined} aria-activedescendant={open ? `${id}-${active}` : undefined}
            disabled={disabled} onClick={() => open ? setActive(null) : show()} onBlur={() => setActive(null)}
            className={`flex min-h-8 w-full items-center gap-1 rounded-md border px-1.5 py-1.5 text-left text-[13px] leading-4 font-medium hover:border-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-wait ${colour}`}
            onKeyDown={event => {
                if (!open || active === null) {
                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                        event.preventDefault();
                        show();
                    }
                    return;
                }
                keyboard.current = true;
                switch (event.key) {
                    case 'Escape': setActive(null); break;
                    case 'Home': setActive(0); break;
                    case 'End': setActive(items.length - 1); break;
                    case 'ArrowDown': setActive(Math.min(active + 1, items.length - 1)); break;
                    case 'ArrowUp': setActive(Math.max(active - 1, 0)); break;
                    case 'Enter': case ' ': if (items[active]) select(items[active]); break;
                    default: {
                        if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
                        const text = (event.timeStamp - typed.current.time < 750 ? typed.current.text : '') + event.key.toLowerCase();
                        typed.current = { text, time: event.timeStamp };
                        const match = items.findIndex(item => item.name.toLowerCase().startsWith(text));
                        if (match >= 0) setActive(match);
                    }
                }
                event.preventDefault();
            }}>
            <span className="min-w-0 grow break-words">{title}</span>
            <ChevronDownIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        </button>
        {open && createPortal(<div role="listbox" id={id} ref={menu} aria-label={label} onMouseDown={event => event.preventDefault()}
            className="fixed z-[100] overflow-y-auto overscroll-contain rounded-lg border border-slate-300 bg-white p-1 text-sm text-slate-900 shadow-md dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
            {items.map((item, index) => <div key={item.code} role="option" id={`${id}-${index}`} aria-selected={value === item.code}
                className={`flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 ${index === active ? 'bg-slate-100 dark:bg-slate-700' : ''}`}
                onMouseMove={() => { keyboard.current = false; setActive(index); }} onClick={() => select(item)}>
                <div className="min-w-0 grow break-words">
                    <span className="font-medium">{item.name}</span>
                    {item.detail && <span className="block text-xs text-slate-600 dark:text-slate-300">{item.detail}</span>}
                </div>
                {value === item.code && <span aria-hidden="true" className="text-teal-700 dark:text-teal-300">✓</span>}
            </div>)}
        </div>, document.body)}
    </>;
}
