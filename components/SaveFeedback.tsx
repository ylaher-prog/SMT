import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type Outcome = 'saving' | 'saved' | 'error' | 'offline';
type Feedback = (area: string, outcome: Outcome, message: string) => void;
type Notice = { outcome: Outcome; message: string };

const SaveFeedbackContext = createContext<Feedback>(() => {});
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
            {children}
            <div aria-label="Save notifications" role="status" aria-live="polite" aria-atomic="false"
                className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[min(24rem,calc(100%-2rem))] flex-col gap-2">
                {Object.entries<Notice>(notices).map(([area, notice]) => (
                    <div key={area} className={`rounded-lg border border-l-4 border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-lg dark:border-y-slate-700 dark:border-r-slate-700 dark:bg-slate-900 dark:text-slate-100 ${colours[notice.outcome]}`}>
                        <div className="flex items-start justify-between gap-3">
                            <strong>{headings[notice.outcome]}</strong>
                            {notice.outcome !== 'saving' && <button type="button" onClick={() => dismiss(area)}
                                aria-label={`Dismiss ${area} save notification`} className="pointer-events-auto rounded px-2 focus-visible:outline">×</button>}
                        </div>
                        <p className="break-words">{notice.message}</p>
                    </div>
                ))}
            </div>
        </SaveFeedbackContext.Provider>
    );
}

export function useSaveFeedback() {
    return useContext(SaveFeedbackContext);
}
