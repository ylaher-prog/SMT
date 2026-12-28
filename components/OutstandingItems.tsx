import {useRef} from 'react';

export default function OutstandingItems({items, disabled, jump}: {
    items: {key:string; label:string}[];
    disabled:boolean;
    jump:(key:string)=>void;
}) {
    const list = useRef<HTMLDetailsElement>(null);
    if (!items.length) return null;
    const link = ({key,label}:typeof items[number]) =>
        <button key={key} type="button" disabled={disabled}
            className="block rounded px-2 py-1 text-left font-semibold hover:underline focus-visible:outline-2"
            onClick={() => {
                if (list.current) list.current.open = false;
                jump(key);
            }}>{label} <span aria-hidden="true">→</span></button>;
    return <section aria-label="Outstanding items" className="flex flex-wrap items-center gap-1 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
        <span className="text-xs font-bold">{items.length} outstanding</span>
        {link(items[0])}
        {items.length > 1 && <details ref={list} className="ml-auto open:w-full">
            <summary className="cursor-pointer text-xs font-semibold">{items.length-1} more</summary>
            <div className="mt-1 max-h-44 overflow-auto">{items.slice(1).map(link)}</div>
        </details>}
    </section>;
}
