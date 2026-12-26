import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react';

export const WorkspaceFocus = createContext(false);
export const useWorkspaceFocus = () => useContext(WorkspaceFocus);

export function useWorkspaceFocusPreference() {
    const [focused, setFocused] = useState(() => {
        try { return sessionStorage.getItem('smt.workspace-focus') === 'on'; } catch { return false; }
    });
    useEffect(() => {
        try { sessionStorage.setItem('smt.workspace-focus', focused ? 'on' : 'off'); } catch { /* Browser storage may be unavailable. */ }
    }, [focused]);
    return [focused, setFocused] as const;
}

export function WorkspaceFocusButton({ focused, onToggle }: { focused: boolean; onToggle: () => void }) {
    return <button type="button" aria-label={focused ? 'Restore workspace' : 'Maximise workspace'} aria-pressed={focused}
        onClick={onToggle} className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100 focus-visible:outline-brand-primary dark:border-slate-600 dark:hover:bg-slate-800">
        <span aria-hidden="true">{focused ? 'Restore' : 'Maximise'}</span>
    </button>;
}


export function WorkspaceFilters({ label = 'Filters', children, count }: {
    label?: string;
    children: ReactNode;
    count?: number;
}) {
    const focused = useWorkspaceFocus();
    const [expanded, setExpanded] = useState(false);
    const sectionId = useId();
    if (!focused) return <>{children}</>;
    return <div className="min-w-0">
        <button type="button" className="inline-flex items-center gap-2 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
            aria-expanded={expanded} aria-controls={sectionId} onClick={() => setExpanded(value => !value)}>
            {label}{count ? ` (${count})` : ''}<span aria-hidden="true">{expanded ? '−' : '+'}</span>
        </button>
        <div id={sectionId} hidden={!expanded}>{children}</div>
    </div>;
}
