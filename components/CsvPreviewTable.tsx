import { useRef, useState } from 'react';
import type { CsvIssue } from '../utils/csvIssues';

const pageSize = 25;
const highlight = 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-100';

export default function CsvPreviewTable({ header, rows, issues = [], lineNumbers = [] }: {
    header: string[];
    rows: string[][];
    issues?: CsvIssue[];
    lineNumbers?: number[];
}) {
    const table = useRef<HTMLTableElement>(null);
    const [page, setPage] = useState(() => Math.floor(Math.max(0, (issues[0]?.row ?? 0) - 1) / pageSize));
    const [selectedIssue, setSelectedIssue] = useState(0);
    const issue = issues[Math.min(selectedIssue, issues.length - 1)];
    const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
    const currentPage = Math.min(page, pageCount - 1);
    const start = currentPage * pageSize;
    const issueWidth = issues.reduce((width, item) => (item.columns ?? [])
        .reduce((count, column) => Math.max(count, column + 1), width), 0);
    const width = rows.reduce((count, row) => Math.max(count, row.length), Math.max(header.length, issueWidth));
    const columns = Array.from({ length: width }, (_, index) => header[index] || `Column ${index + 1}`);
    const getLine = (row: number) => lineNumbers[row] ?? row + 1;
    const issuesByRow = new Map<number, CsvIssue[]>();
    for (const item of issues) {
        if (item.row === undefined) continue;
        const list = issuesByRow.get(item.row) ?? [];
        list.push(item);
        issuesByRow.set(item.row, list);
    }
    function showIssue(index: number) {
        const target = issues[index];
        setSelectedIssue(index);
        if (target.row === undefined) return;
        setPage(Math.floor(Math.max(0, target.row - 1) / pageSize));
        requestAnimationFrame(() => {
            const row = table.current?.rows[target.row === 0 ? 0 : ((target.row ?? 1) - 1) % pageSize + 1];
            const cell = row?.cells[target.columns?.length ? target.columns[0] + 1 : 0];
            cell?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        });
    }
    const problemsAt = (row: number, column: number) =>
        issuesByRow.get(row)?.filter(item => item.columns?.includes(column)) ?? [];
    const issueRow = issue?.row === undefined ? undefined : issue.row === 0 ? header : rows[issue.row - 1];

    return <section aria-label="CSV file preview" className="space-y-2">
        {issue && <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100">
            <p role="alert">
                {issue.row !== undefined && <strong>
                    {issue.row === 0 ? `Header row ${getLine(0)}` : `Row ${getLine(issue.row)}`}
                    {issue.columns?.length ? ` · ${issue.columns.map(column => columns[column]).join(', ')}` : ''}.{' '}
                </strong>}
                {issue.message}
                {issue.columns?.map(column => <span key={column} className="mt-1 block break-words">
                    <span className="font-medium">{columns[column]} · </span>
                    {(issue.values?.[column] ?? [issueRow?.[column] ?? '']).map((value, index) => <span key={index}>
                        {index > 0 && ', '}<code>{value ? `“${value}”` : '(blank)'}</code>
                    </span>)}
                </span>)}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
                {issues.length > 1 && <>
                    <span>Issue {selectedIssue + 1} of {issues.length}</span>
                    <button type="button" disabled={!selectedIssue} className="rounded border px-2 py-1 disabled:opacity-40"
                        onClick={() => showIssue(selectedIssue - 1)}>Previous issue</button>
                    <button type="button" disabled={selectedIssue + 1 >= issues.length} className="rounded border px-2 py-1 disabled:opacity-40"
                        onClick={() => showIssue(selectedIssue + 1)}>Next issue</button>
                </>}
                {issue.row !== undefined && issue.row > 0 && <button type="button" className="rounded border px-2 py-1"
                    onClick={() => showIssue(selectedIssue)}>Show row</button>}
            </div>
        </div>}
        {rows.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p aria-live="polite">Rows {start + 1}–{Math.min(start + pageSize, rows.length)} of {rows.length}</p>
            {pageCount > 1 && <div className="flex gap-2">
                <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={currentPage === 0}
                    onClick={() => setPage(currentPage - 1)}>Previous rows</button>
                <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={currentPage + 1 === pageCount}
                    onClick={() => setPage(currentPage + 1)}>Next rows</button>
            </div>}
        </div>}
        {columns.length > 0 && <div tabIndex={0} aria-label="CSV rows" className="max-h-80 overflow-auto rounded-md border border-slate-200 dark:border-slate-700">
            <table ref={table} aria-label="CSV data" className="min-w-full divide-y divide-slate-200 text-left text-sm dark:divide-slate-700">
                <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800">
                    <tr>
                        <th scope="col" className={`px-3 py-2 ${issuesByRow.has(0) ? highlight : ''}`}>CSV row</th>
                        {columns.map((column, index) => {
                            const [problem] = problemsAt(0, index);
                            return <th key={index} scope="col" data-csv-issue={problem ? 'true' : undefined}
                                className={`min-w-28 px-3 py-2 ${problem ? highlight : ''}`} title={problem?.message}>{column}</th>;
                        })}
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                    {rows.slice(start, start + pageSize).map((row, index) => {
                        const rowIndex = start + index + 1;
                        const rowIssues = issuesByRow.get(rowIndex);
                        return <tr key={rowIndex}>
                            <th scope="row" className={`px-3 py-2 tabular-nums ${rowIssues ? highlight : ''}`}>
                                {getLine(rowIndex)}{rowIssues && <span className="sr-only"> · Has issues</span>}
                            </th>
                            {columns.map((_, cell) => {
                                const problems = problemsAt(rowIndex, cell);
                                const [problem] = problems;
                                const value = row[cell] ?? '';
                                const parts = value.split(';');
                                const invalid = new Set(problems.flatMap(item => item.values?.[cell] ?? []));
                                const markEntries = parts.length > 1 && problems.every(item => item.values?.[cell]?.length) &&
                                    parts.some(part => invalid.has(part.trim()));
                                return <td key={cell} data-csv-issue={problem ? 'true' : undefined}
                                    className={`max-w-xs whitespace-pre-wrap break-words px-3 py-2 ${problem && !markEntries ? highlight : ''}`}
                                    title={problem?.message}>{markEntries ? parts.map((part, index) => <span key={index}>
                                        {index > 0 && ';'}{invalid.has(part.trim()) ? <mark className={`rounded ${highlight}`}>{part}</mark> : part}
                                    </span>) : value}</td>;
                            })}
                        </tr>;
                    })}
                </tbody>
            </table>
        </div>}
        {!rows.length && !issues.length && <p className="text-sm">This file has no data rows.</p>}
    </section>;
}
