import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type Outcome = 'saving' | 'saved' | 'error' | 'offline';
type Feedback = (area: string, outcome: Outcome, message: string) => void;
type Notice = { outcome: Outcome; message: string };

const SaveFeedbackContext = createContext<Feedback>(() => {});
const SaveNoticesContext = createContext({ notices: {} as Record<string, Notice>, dismiss: (_area: string) => {} });
const headings: Record<Outcome, string> = { saving: 'Saving…', saved: 'Changes saved', error: 'Changes weren’t saved', offline: 'Cloud sync paused' };
const colours: Record<Outcome, string> = {
    saving: 'border-l-sky-600', saved: 'border-l-emerald-600', error: 'border-l-red-600', offline: 'border-l-amber-600',
};

export function SaveFeedbackProvider({ children }: { children: ReactNode }) {
    const [notices, setNotices] = useState<Record<string, Notice>>({});
    const timers = useRef(new Map<string, number>());

    const dismiss = useCallback((area: string) => {
        window.clearTimeout(timers.current.get(area));
        timers.current.delete(area);
        setNotices(previous => {
            if (!previous[area]) return previous;
            const next = { ...previous };
            delete next[area];
            return next;
        });
    }, []);

    const announce = useCallback<Feedback>((area, outcome, message) => {
        window.clearTimeout(timers.current.get(area));
        timers.current.delete(area);
        setNotices(previous => previous[area]?.outcome === outcome && previous[area]?.message === message
            ? previous : { ...previous, [area]: { outcome, message } });
        if (outcome === 'saved') timers.current.set(area, window.setTimeout(() => dismiss(area), 4_500));
    }, [dismiss]);

    useEffect(() => () => {
        for (const timer of timers.current.values()) window.clearTimeout(timer);
        timers.current.clear();
    }, []);

    return (
        <SaveFeedbackContext.Provider value={announce}>
            <SaveNoticesContext.Provider value={{ notices, dismiss }}>{children}</SaveNoticesContext.Provider>
        </SaveFeedbackContext.Provider>
    );
}

export function SaveNotifications() {
    const { notices, dismiss } = useContext(SaveNoticesContext);
    const entries = Object.entries<Notice>(notices);
    return <div aria-label="Save notifications" role="status" aria-live="polite" aria-atomic="false"
        className={`max-h-[24dvh] shrink-0 overflow-y-auto ${entries.length ? 'border-t border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-700 dark:bg-slate-950' : ''}`}>
        <div className="ml-auto grid max-w-lg gap-1.5">
            {entries.map(([area, notice]) => <div key={area}
                className={`flex min-w-0 items-start gap-2 rounded-md border-l-4 bg-white px-3 py-2 text-sm text-slate-900 dark:bg-slate-900 dark:text-slate-100 ${colours[notice.outcome]}`}>
                <p className="min-w-0 flex-1 break-words"><strong className="mr-2">{headings[notice.outcome]}</strong>{notice.message}</p>
                {notice.outcome !== 'saving' && <button type="button" onClick={() => dismiss(area)}
                    aria-label={`Dismiss ${area} save notification`} className="shrink-0 rounded px-2 focus-visible:outline">×</button>}
            </div>)}
        </div>
    </div>;
}

export function useSaveFeedback() {
    return useContext(SaveFeedbackContext);
}
