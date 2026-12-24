import { useEffect, useRef } from 'react';
import CsvPreviewTable from './CsvPreviewTable';

export default function SetupCsvPreview({ filename, rows, error, summary, onClose, onConfirm }: {
    filename: string;
    rows: string[][];
    error?: string;
    summary?: string;
    onClose: () => void;
    onConfirm: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => { dialog.current?.showModal(); }, []);
    const [header = [], ...dataRows] = rows;

    return <dialog ref={dialog} aria-labelledby="setup-csv-title" onCancel={event => { event.preventDefault(); onClose(); }}
        className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-5xl space-y-4 overflow-auto rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
        <div>
            <h3 id="setup-csv-title" className="text-lg font-semibold">Review CSV import</h3>
            <p className="break-all text-sm text-slate-600 dark:text-slate-300">{filename}</p>
        </div>
        {rows.length > 0 && <CsvPreviewTable header={header} rows={dataRows} />}
        {error ? <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>
            : <p role="status" className="text-sm">{summary}</p>}
        <div className="flex flex-wrap justify-end gap-2">
            <button type="button" autoFocus className="rounded-md border px-3 py-2 text-sm" onClick={onClose}>Cancel</button>
            <button type="button" disabled={Boolean(error)} className="rounded-md bg-brand-navy px-3 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-brand-primary"
                onClick={onConfirm}>Confirm import</button>
        </div>
    </dialog>;
}
