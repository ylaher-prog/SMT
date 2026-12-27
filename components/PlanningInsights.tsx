import { useState, type ReactNode } from 'react';
import { formatProjectedMoney as money, revenue, type WorksheetRow, type summarizeRevenue } from '../utils/learnerGrowthModel';

const link = 'text-xs font-semibold text-teal-800 underline underline-offset-4 dark:text-teal-300';
type Facts = Record<string, number>;

function Explanation({ facts }: { facts: Facts }) {
    const [result, setResult] = useState('');
    const [loading, setLoading] = useState(false);
    async function explain() {
        setLoading(true);
        try {
            const response = await fetch('/api/planning-insights', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(facts),
                signal: AbortSignal.timeout(20000),
            });
            if (!response.ok) throw Error();
            const { explanation } = await response.json();
            if (!explanation) throw Error();
            setResult(explanation);
        } catch {
            setResult('AI is unavailable. The calculations and links below still work.');
        } finally { setLoading(false); }
    }
    return <div className="my-2">
        <button type="button" className={link} disabled={loading} onClick={explain}>{loading ? 'Analysing…' : 'Explain with AI'}</button>
        <span className="ml-3 text-xs opacity-75">Uses summary figures only</span>
        <p role="status" className="mt-1">{result}</p>
    </div>;
}

export function Insights({ summary, facts, children }: { summary: string; facts?: Facts; children: ReactNode }) {
    return <details className="my-2 rounded-xl border border-teal-200 bg-teal-50/60 px-4 py-3 text-sm text-slate-800 dark:border-teal-800 dark:bg-teal-950/40 dark:text-slate-100">
        <summary className="cursor-pointer"><strong className="mr-3 text-teal-800 dark:text-teal-200">Planning Insights</strong>{summary}</summary>
        {facts && <div key={JSON.stringify(facts)}><Explanation facts={facts} /></div>}
        <div className="max-h-72 overflow-auto divide-y divide-teal-200 tabular-nums dark:divide-teal-800">{children}</div>
    </details>;
}

type Estimate = ReturnType<typeof summarizeRevenue>;
const signed = (value: number) => (value > 0 ? '+' : '') + money(value);
export function RevenueInsights({ years, totals, records, pending, open }: {
    years: number[]; totals: Estimate[]; records: WorksheetRow[]; pending: boolean;
    open: (year: number, label: string, fees: boolean, key?: string) => void;
}) {
    const [selection, select] = useState<number>();
    const index = years.includes(selection) ? years.indexOf(selection) : years.length - 1;
    const year = years[index], prior = years[index - 1];
    const current = totals[index], previous = totals[index - 1];
    const complete = current.amount !== undefined && previous?.amount !== undefined && !current.incomplete && !previous.incomplete;
    let learners = 0, fees = 0, coverage = 0;
    const entries = records.flatMap(row => {
        const label = [row.cohort.curriculum, row.cohort.grade, row.cohort.mode].join(' · ');
        const a = prior ? row.annual(prior) : undefined, b = row.annual(year);
        const periods = (prior ? [prior, year] : [year]).filter(y => row.annual(y).active);
        if (!periods.length) return [];
        const gaps = periods.filter(y => revenue(row, y) === undefined);
        const delta = (revenue(row, year) ?? 0) - (prior ? revenue(row, prior) ?? 0 : 0);
        const comparable = a?.active && b.active && a.fee !== undefined && b.fee !== undefined;
        const volume = comparable ? (b.projected - a.projected) * a.fee : 0;
        if (complete) {
            if (comparable) { learners += volume; fees += delta - volume; }
            else coverage += delta;
        }
        return [{ label, periods, row, gaps, delta, comparable, volume }];
    }).sort((a,b) => b.gaps.length - a.gaps.length || Math.abs(b.delta) - Math.abs(a.delta));
    const gaps = entries.reduce((sum, entry) => sum + entry.gaps.length, 0);
    const missingCounts = entries.reduce((sum, entry) => sum + entry.gaps.filter(y => entry.row.annual(y).projected === undefined).length, 0);
    const pendingRollover = pending && year === years.at(-1);
    const summary = complete ? prior + ' → ' + year + ' · ' + signed(current.amount - previous.amount)
        : gaps || current.incomplete || previous?.incomplete ? 'Incomplete comparison · review missing inputs' : 'Add a second year with estimates to compare revenue';
    return <Insights summary={summary} facts={complete ? { priorZAR: previous.amount, currentZAR: current.amount,
        learnerEffect: learners, feeEffect: fees, unmatchedEffect: coverage } : gaps || pendingRollover ? {
            missingFees: gaps - missingCounts, missingProjections: missingCounts, pendingRollover: Number(pendingRollover),
        } : undefined}>
        <div className="py-2">
            {years.length > 2 && <select aria-label="Compare revenue years" className="mb-2 bg-transparent" value={year} onChange={e => select(Number(e.target.value))}>
                {years.slice(1).map((y,i) => <option key={y} value={y}>{years[i]} → {y}</option>)}
            </select>}
            {complete ? <>
                <p>{money(previous.amount)} → {money(current.amount)} · Learner change {signed(learners)} · Fee change {signed(fees)} · Unmatched cohorts {signed(coverage)}</p>
                <p className="text-xs">Learner changes use the earlier fee. Fee changes use the latest learner count. Unmatched cohorts lack a comparable count or fee in one year.</p>
            </> : <p>{missingCounts} missing counts · {gaps - missingCounts} missing fees. Changes are withheld until both years have complete estimates.</p>}
            {pendingRollover && <button className={link} onClick={() => open(year,'',false)}>Review destination and rollovers</button>}
        </div>
        {entries.map(({ label, row, periods, gaps, delta, comparable, volume }) => <div key={row.key} className="py-2">
            <strong>{label}{complete && ' · ' + signed(delta)}</strong>
            {complete && comparable && <span> · Learners {signed(volume)} · Fees {signed(delta - volume)}</span>}
            {periods.map(y => {
                const { projected, fee } = row.annual(y);
                return <div key={y} className="flex flex-wrap items-center gap-x-3 py-1">
                    <span>{y} · {projected ?? 'Missing count'} × {fee === undefined ? 'No fee' : money(fee)} = {money(revenue(row,y))}</span>
                    <button className={link} onClick={() => open(y,label,false)}>Review growth</button>
                    <button className={link} onClick={() => open(y,label,true,row.key)}>{gaps.includes(y) && projected !== undefined ? 'Add missing fee' : 'Review fee'}</button>
                </div>;
            })}
        </div>)}
    </Insights>;
}
