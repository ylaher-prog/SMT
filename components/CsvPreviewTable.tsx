import { useState } from 'react';

const pageSize = 25;

export default function CsvPreviewTable({ header, rows }: { header: string[]; rows: string[][] }) {
    const [page, setPage] = useState(0);
    const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
    const currentPage = Math.min(page, pageCount - 1);
    const start = currentPage * pageSize;
    const columns = Array.from({ length: rows.reduce((count, row) => Math.max(count, row.length), header.length) },
        (_, index) => header[index] || `Column ${index + 1}`);

    if (!rows.length) return <p className="text-sm">This file has no data rows.</p>;

    return <section aria-label="CSV file preview" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p aria-live="polite">Rows {start + 1}–{Math.min(start + pageSize, rows.length)} of {rows.length}</p>
            {pageCount > 1 && <div className="flex gap-2">
                <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={currentPage === 0}
                    onClick={() => setPage(currentPage - 1)}>Previous rows</button>
                <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={currentPage + 1 === pageCount}
                    onClick={() => setPage(currentPage + 1)}>Next rows</button>
            </div>}
        </div>
        <div tabIndex={0} aria-label="CSV rows" className="max-h-80 overflow-auto rounded-md border border-slate-200 dark:border-slate-700">
            <table aria-label="CSV data" className="min-w-full divide-y divide-slate-200 text-left text-sm dark:divide-slate-700">
                <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800">
                    <tr>
                        <th scope="col" className="px-3 py-2">Row</th>
                        {columns.map((column, index) => <th key={index} scope="col" className="min-w-28 px-3 py-2">{column}</th>)}
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                    {rows.slice(start, start + pageSize).map((row, index) => <tr key={start + index}>
                        <th scope="row" className="px-3 py-2 tabular-nums">{start + index + 1}</th>
                        {columns.map((_, cell) => <td key={cell} className="max-w-xs whitespace-pre-wrap break-words px-3 py-2">{row[cell] ?? ''}</td>)}
                    </tr>)}
                </tbody>
            </table>
        </div>
    </section>;
}
