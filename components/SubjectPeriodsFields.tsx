export interface SubjectPeriodInput {
    mode: string;
    periods: string;
}

export default function SubjectPeriodsFields({ modes, entries, onChange }: {
    modes: string[];
    entries: SubjectPeriodInput[];
    onChange: (entries: SubjectPeriodInput[]) => void;
}) {
    const input = 'w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-800';
    const button = 'rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800';
    return (
        <fieldset className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-700">
            <legend className="pr-2 text-sm font-semibold">Weekly periods by delivery mode</legend>
            {entries.map((entry, index) => (
                <div key={index} className="flex flex-wrap items-end gap-2">
                    <label className="grid min-w-36 grow gap-1 text-sm">Delivery mode
                        <select className={input} required value={entry.mode} onChange={event =>
                            onChange(entries.map((item, i) => i === index ? { ...item, mode: event.target.value } : item))}>
                            <option value="">Choose a mode</option>
                            {entry.mode && !modes.includes(entry.mode) && <option value={entry.mode}>{entry.mode}</option>}
                            {modes.filter(mode => mode === entry.mode || !entries.some(item => item.mode === mode)).map(mode =>
                                <option key={mode} value={mode}>{mode}</option>)}
                        </select>
                    </label>
                    <label className="grid w-28 gap-1 text-sm">Weekly periods
                        <input className={input} type="number" min="0" step="1" max="10000" required
                            value={entry.periods} onChange={event =>
                                onChange(entries.map((item, i) => i === index ? { ...item, periods: event.target.value } : item))} />
                    </label>
                    <button type="button" className={button} aria-label={`Remove period row ${index + 1}`}
                        onClick={() => onChange(entries.filter((_, i) => i !== index))}>Remove</button>
                </div>
            ))}
            <button type="button" className={button} disabled={entries.length >= modes.length}
                onClick={() => onChange([...entries, { mode: '', periods: '' }])}>Add delivery mode</button>
        </fieldset>
    );
}
