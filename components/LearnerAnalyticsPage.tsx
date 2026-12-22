import { AcademicColourLabel, useAcademicPalette } from './AcademicColours';
import { displayColour } from '../utils/academicColours';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    curricula, learnerAnalyticsAccessPath, learnerAnalyticsPath, learnerRefreshMs, modeOf, modes, phaseOf,
    phaseRows, sumLearners, type LearnerGrant, type LearnerGroup, type LearnerSnapshot,
} from '../utils/learnerAnalytics';

const format = new Intl.NumberFormat('en-ZA').format;
const panel = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-white/15 dark:bg-slate-900 sm:p-5';
const button = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-white/25 dark:hover:bg-white/10';
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-white/25 dark:bg-slate-900';
const heading = 'text-xl font-semibold text-brand-navy dark:text-white';
const blank = '—';

class AnalyticsError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(path, { ...init, cache: 'no-store', redirect: 'manual' });
    if (response.type === 'opaqueredirect' || response.redirected) throw new AnalyticsError('Your SMT session has expired. Sign in again.', 401);
    const json = await response.json().catch(() => undefined);
    if (!response.ok || !json) {
        throw new AnalyticsError(json?.error || 'Unable to reach learner analytics. Try again shortly.', response.status);
    }
    return json as T;
}

function useLiveData() {
    const [snapshot, setSnapshot] = useState<LearnerSnapshot>();
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(true);
    const request = useRef<AbortController | null>(null);
    const lastAttempt = useRef(0);

    function refresh(manual = false) {
        if (request.current) return;
        const controller = new AbortController();
        request.current = controller;
        lastAttempt.current = Date.now();
        setBusy(true);
        api<LearnerSnapshot>(learnerAnalyticsPath + (manual ? '?refresh=1' : ''), { signal: controller.signal })
            .then(data => {
                if (controller.signal.aborted) return;
                setSnapshot(data);
                setMessage(data.stale ? 'Google Sheets could not refresh. Showing the last successful read.' : '');
            })
            .catch(error => {
                if (controller.signal.aborted) return;
                if (error instanceof AnalyticsError && [401, 403].includes(error.status)) setSnapshot(undefined);
                setMessage(error.message);
            })
            .finally(() => {
                if (request.current !== controller) return;
                request.current = null;
                setBusy(false);
            });
    }

    useEffect(() => {
        const check = () => {
            if (document.visibilityState === 'visible' && Date.now() - lastAttempt.current >= learnerRefreshMs) refresh();
        };
        refresh();
        const timer = window.setInterval(check, 1_000);
        document.addEventListener('visibilitychange', check);
        window.addEventListener('focus', check);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', check);
            window.removeEventListener('focus', check);
            request.current?.abort();
            request.current = null;
        };
    }, []);

    return { snapshot, message, busy, refresh };
}

function exportRows(rows: LearnerGroup[]) {
    const data = [['Group ID', 'Group', 'Curriculum', 'Grade', 'Learning Mode', 'Learners', 'Male', 'Female'],
        ...rows.map(row => [row.id, row.group, row.curriculum, row.grade, row.mode, row.learners, row.male, row.female])];
    const csv = data.map(row => row.map(value => {
        const safe = typeof value === 'string' && /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : String(value);
        return '"' + safe.replace(/"/g, '""') + '"';
    }).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const download = document.createElement('a');
    download.href = url;
    download.download = 'QOA-learner-enrolments-2027.csv';
    download.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function AccessManager() {
    const [grants, setGrants] = useState<LearnerGrant[]>([]);
    const [email, setEmail] = useState('');
    const [role, setRole] = useState<'smt' | 'phase'>('phase');
    const [phases, setPhases] = useState<string[]>([]);
    const [status, setStatus] = useState('');
    const [pending, setPending] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        api<LearnerGrant[]>(learnerAnalyticsAccessPath, { signal: controller.signal }).then(setGrants).catch(error => {
            if (!controller.signal.aborted) setStatus(error.message);
        });
        return () => controller.abort();
    }, []);

    async function save(address: string, access: 'smt' | 'phase' | 'none') {
        setPending(true);
        setStatus('');
        try {
            setGrants(await api<LearnerGrant[]>(learnerAnalyticsAccessPath, {
                method: 'PUT', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: address, role: access, phases: access === 'phase' ? phases : [] }),
            }));
            setEmail('');
            setPhases([]);
            setStatus(access === 'none' ? 'Access removed.' : 'Access saved.');
        } catch (error) {
            setStatus(error instanceof Error ? error.message : 'Unable to save access.');
        } finally {
            setPending(false);
        }
    }

    return <section className={panel} aria-labelledby="learner-access-title">
        <h2 id="learner-access-title" className={heading}>Manage access</h2>
        <p className="mb-4 mt-1 text-sm">Use the person’s Cloudflare sign-in email. Cloudflare Access still controls entry to SMT.</p>
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); void save(email, role); }}>
            <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm">Staff email<input className={field} type="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} /></label>
                <label className="text-sm">Access level<select className={field} value={role} onChange={event => setRole(event.target.value as typeof role)}>
                    <option value="phase">Selected phases</option><option value="smt">SMT · all phases</option>
                </select></label>
            </div>
            {role === 'phase' && <fieldset className="flex flex-wrap gap-3 text-sm">
                <legend className="mb-1 font-semibold">Allowed phases</legend>
                {phaseRows.map(([phase]) => <label className="flex items-center gap-1.5" key={phase}>
                    <input type="checkbox" checked={phases.includes(phase)} onChange={event => setPhases(event.target.checked ? [...phases, phase] : phases.filter(item => item !== phase))} />{phase}
                </label>)}
            </fieldset>}
            <button className={button} disabled={pending || (role === 'phase' && !phases.length)}>Save access</button>
        </form>
        {!!status && <p className="mt-3 text-sm" role="status">{status}</p>}
        {!!grants.length && <ul className="mt-4 divide-y divide-slate-200 dark:divide-white/15">
            {grants.map(grant => <li key={grant.email} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="break-all"><strong>{grant.email}</strong><br />{grant.role === 'smt' ? 'SMT · all phases' : grant.phases.join(', ')}</span>
                <div className="flex gap-2">
                    <button className={button} disabled={pending} onClick={() => {
                        setEmail(grant.email); setRole(grant.role); setPhases(grant.role === 'phase' ? grant.phases : []);
                    }}>Edit</button>
                    <button className={button} disabled={pending} onClick={() => void save(grant.email, 'none')} aria-label={`Remove access for ${grant.email}`}>Remove</button>
                </div>
            </li>)}
        </ul>}
    </section>;
}

type CurriculumColumn = typeof curricula[number];
type Drill = { grade: string; curriculum: string };

function EnrolmentMatrix({ rows, columns, phases, phase, searching, open }: {
    rows: LearnerGroup[]; columns: CurriculumColumn[]; phases: string[]; phase: string; searching: boolean;
    open: (drill: Drill) => void;
}) {
    const counts = new Map<string, Map<string, LearnerGroup[]>>();
    for (const row of rows) {
        const grades = counts.get(row.grade) ?? new Map<string, LearnerGroup[]>();
        const groups = grades.get(row.curriculum) ?? [];
        groups.push(row);
        grades.set(row.curriculum, groups);
        counts.set(row.grade, grades);
    }
    const groupedRows = phaseRows.filter(([name]) => phases.includes(name) && (phase === 'all' || phase === name));
    const extraGrades = [...counts.keys()].filter(grade => phaseOf(grade) === 'Other' && !phaseRows.at(-1)?.[1].includes(grade));
    const numberCell = 'px-3 py-2 text-right tabular-nums';

    function summary(label: string, subset: LearnerGroup[], grand = false) {
        return <tr className={grand ? 'bg-brand-navy font-semibold text-white' : 'bg-slate-100 font-semibold dark:bg-white/10'}>
            <th scope="row" className="px-3 py-2 text-left">{label}</th>
            {columns.map(column => {
                const selected = subset.filter(row => row.curriculum === column.name);
                return <td key={column.name} className={numberCell}>{selected.length ? format(sumLearners(selected)) : blank}</td>;
            })}
            <td className={numberCell}>{format(sumLearners(subset))}</td>
        </tr>;
    }

    return <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Enrolments by grade and curriculum">
        <table className="w-full min-w-max border-collapse text-sm">
            <thead className="border-b border-slate-200 text-left dark:border-white/20"><tr>
                <th className="px-3 py-2" scope="col">Grade / year</th>
                {columns.map(column => <th className="px-3 py-2 text-right" scope="col" key={column.name}>
                    <span className="mr-1.5 inline-block size-2 rounded-full" style={{ backgroundColor: column.colour }} />{column.short}
                </th>)}
                <th className="px-3 py-2 text-right" scope="col">Total</th>
            </tr></thead>
            <tbody>{groupedRows.map(([name, grades]) => {
                const shownGrades = (name === 'Other' ? [...grades, ...extraGrades] : grades).filter(grade => !searching || counts.has(grade));
                if (!shownGrades.length) return null;
                return <React.Fragment key={name}>{shownGrades.map(grade => {
                    const byCurriculum = counts.get(grade);
                    return <tr className="border-b border-slate-100 dark:border-white/10" key={grade}>
                        <th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-medium">{grade || 'Unspecified'}</th>
                        {columns.map(column => {
                            const groups = byCurriculum?.get(column.name);
                            const count = groups ? sumLearners(groups) : 0;
                            return <td key={column.name} className={numberCell}>{groups ? <button type="button"
                                className="rounded px-2 py-1 font-semibold text-brand-navy underline decoration-transparent hover:decoration-current focus-visible:decoration-current"
                                style={{ backgroundColor: `color-mix(in srgb, ${column.colour} ${count ? Math.min(35, 12 + count / 5) : 6}%, white)` }}
                                onClick={() => open({ grade, curriculum: column.name })}
                                aria-label={`Show ${grade || 'unspecified grade'} ${column.short} groups, ${format(count)} enrolments`}>{format(count)}</button> : blank}</td>;
                        })}
                        <td className={numberCell}>{format(sumLearners(byCurriculum ? [...byCurriculum.values()].flat() : []))}</td>
                    </tr>;
                })}{summary(`${name} total`, rows.filter(row => phaseOf(row.grade) === name))}</React.Fragment>;
            })}</tbody>
            <tfoot>{summary('Total', rows, true)}</tfoot>
        </table>
    </div>;
}

export default function LearnerAnalyticsPage({ canManage }: { canManage: boolean }) {
    const { snapshot, message, busy, refresh } = useLiveData();
    const { palette } = useAcademicPalette();
    const curriculumColours = curricula.map(item => ({
        ...item, colour: displayColour(palette, 'curriculum', item.name) ??
            displayColour(palette, 'curriculum', item.short) ?? item.colour,
    }));
    const modeColours = modes.map(item => ({
        ...item, colour: displayColour(palette, 'mode', item.name) ??
            (item.name === 'Live Classes' ? displayColour(palette, 'mode', 'Live') : undefined) ?? item.colour,
    }));
    const [curriculum, setCurriculum] = useState('all');
    const [phase, setPhase] = useState('all');
    const [mode, setMode] = useState('all');
    const [search, setSearch] = useState('');
    const [groupsOpen, setGroupsOpen] = useState(false);
    const [manageOpen, setManageOpen] = useState(false);
    const [drill, setDrill] = useState<Drill>();
    const groupsPanel = useRef<HTMLElement>(null);
    const query = search.trim().toLowerCase();
    const allowedPhases = snapshot?.scope.role === 'phase' ? snapshot.scope.phases : phaseRows.map(([name]) => name);
    const rows = useMemo<LearnerGroup[]>(() => (snapshot?.rows ?? []).filter(row =>
        (curriculum === 'all' || row.curriculum === curriculum) && (phase === 'all' || phaseOf(row.grade) === phase)
        && (mode === 'all' || modeOf(row.mode) === mode) && (!query || [row.group, row.grade, row.curriculum].some(value => value.toLowerCase().includes(query)))),
    [snapshot, curriculum, phase, mode, query]);
    const columns = curriculumColours.filter(column => curriculum === 'all' || column.name === curriculum);
    for (const name of new Set<string>(rows.map(row => row.curriculum))) {
        if (!columns.some(column => column.name === name)) columns.push({ name, short: name, colour: displayColour(palette, 'curriculum', name) ?? '#64748b', key: name });
    }
    const total = sumLearners(rows);
    const school = sumLearners(rows.filter(row => curricula.slice(0, 3).some(column => column.name === row.curriculum)));
    const values = columns.map(column => ({ ...column, count: sumLearners(rows.filter(row => row.curriculum === column.name)) }));
    const max = Math.max(1, ...values.map(value => value.count));
    const modeValues = modeColours.map(item => ({ ...item, count: sumLearners(rows.filter(row => modeOf(row.mode) === item.name)) }));
    let angle = 0;
    const gradient = total > 0 ? modeValues.filter(item => item.count > 0).map(item => {
        const start = angle;
        angle += item.count / total * 360;
        return `${item.colour} ${start}deg ${angle}deg`;
    }).join(', ') : '';
    const details = (drill ? rows.filter(row => row.grade === drill.grade && row.curriculum === drill.curriculum) : [...rows])
        .sort((a, b) => b.learners - a.learners || a.group.localeCompare(b.group));

    function openGroups(selection: Drill) {
        setDrill(selection);
        setGroupsOpen(true);
        groupsPanel.current?.scrollIntoView({ block: 'start' });
        groupsPanel.current?.focus({ preventScroll: true });
    }

    return <div className="learner-analytics mx-auto max-w-screen-2xl space-y-5">
        <section className="flex flex-wrap items-end justify-between gap-4 rounded-xl bg-brand-navy p-5 text-white sm:p-6">
            <div>
                <p className="mb-1 text-sm text-slate-300">Qurtuba Online Academy · 2027</p>
                <h1 className="text-3xl font-semibold">Learner enrolments</h1>
                <div className="mt-2 text-sm text-slate-200" aria-live="polite">
                    {busy ? 'Checking Google Sheets…' : message ? 'Connection issue' : 'Connected to Google Sheets'}
                    {snapshot && <> · Last synced {new Date(snapshot.lastSync).toLocaleString('en-ZA', {
                        timeZone: 'Africa/Johannesburg', dateStyle: 'medium', timeStyle: 'medium',
                    })} SAST</>}
                </div>
            </div>
            <div className="flex flex-wrap gap-2">
                <button className="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-brand-navy disabled:opacity-60" disabled={busy} onClick={() => refresh(true)}>Refresh data</button>
                {snapshot && <button className="rounded-lg border border-white/40 px-3 py-2 text-sm font-semibold hover:bg-white/10" onClick={() => exportRows(rows)}>Export CSV</button>}
                {canManage && <button className="rounded-lg border border-white/40 px-3 py-2 text-sm font-semibold hover:bg-white/10" aria-expanded={manageOpen} onClick={() => setManageOpen(open => !open)}>Manage access</button>}
            </div>
        </section>
        {manageOpen && <AccessManager />}
        {!!message && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">{message}</p>}
        {snapshot && <>
            <section className={panel} aria-label="Enrolment filters">
                <div className="mb-4 flex flex-wrap gap-2" aria-label="Curriculum">
                    {[{ name: 'all', short: 'All curricula', colour: '' }, ...curriculumColours].map(item => <button key={item.name} type="button"
                        className={curriculum === item.name ? 'rounded-lg bg-brand-magenta px-3 py-2 text-sm font-semibold text-white' : button}
                        aria-pressed={curriculum === item.name} onClick={() => { setCurriculum(item.name); setDrill(undefined); }}>
                        {item.colour && <span className="mr-2 inline-block size-2 rounded-full" style={{ backgroundColor: item.colour }} />}{item.short}
                    </button>)}
                </div>
                <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_2fr_auto]">
                    <label className="text-sm">Phase<select className={field} value={phase} onChange={event => { setPhase(event.target.value); setDrill(undefined); }}>
                        <option value="all">All available phases</option>{allowedPhases.map(name => <option key={name}>{name}</option>)}
                    </select></label>
                    <label className="text-sm">Delivery mode<select className={field} value={mode} onChange={event => { setMode(event.target.value); setDrill(undefined); }}>
                        <option value="all">All modes</option>{modes.map(item => <option key={item.name}>{item.name}</option>)}
                    </select></label>
                    <label className="text-sm">Search<input className={field} type="search" placeholder="Class group, grade or curriculum" value={search} onChange={event => { setSearch(event.target.value); setDrill(undefined); }} /></label>
                    <button className={button} onClick={() => { setCurriculum('all'); setPhase('all'); setMode('all'); setSearch(''); setDrill(undefined); }}>Clear filters</button>
                </div>
            </section>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                    [curriculum === 'all' ? 'School enrolments' : 'Learner enrolments', format(curriculum === 'all' ? school : total), curriculum === 'all' ? 'Integrated, CAPS and British' : 'Selected curriculum'],
                    ['All product enrolments', format(total), 'Across the current selection'],
                    ['Class groups', format(rows.length), `${format(rows.filter(row => row.learners > 0).length)} with enrolled learners`],
                    ['Gender split', `${format(sumLearners(rows, 'male'))} / ${format(sumLearners(rows, 'female'))}`, 'Male / female'],
                ].map(([label, value, detail]) => <article className={panel} key={label}>
                    <h2 className="text-sm font-medium">{label}</h2><p className="my-1 text-3xl font-semibold tabular-nums">{value}</p><p className="text-sm text-slate-600 dark:text-slate-300">{detail}</p>
                </article>)}
            </div>
            <div className="grid gap-4 xl:grid-cols-2">
                <section className={panel}>
                    <h2 className={heading}>By curriculum</h2>
                    <ul className="mt-4 space-y-2">{values.map(item => <li key={item.key} className="grid grid-cols-[minmax(7rem,1fr)_2fr_auto] items-center gap-3 text-sm">
                        <span title={item.name}>{item.short}</span><span aria-hidden="true" className="h-2.5 rounded-full bg-slate-100 dark:bg-white/15">
                            <span className="block h-full rounded-full" style={{ width: `${Math.max(0, item.count) / max * 100}%`, backgroundColor: item.colour }} />
                        </span><strong className="min-w-8 text-right tabular-nums">{format(item.count)}</strong>
                    </li>)}</ul>
                </section>
                <section className={panel}>
                    <h2 className={heading}>By delivery mode</h2>
                    <div className="mt-4 flex flex-wrap items-center gap-5">
                        <div aria-hidden="true" className="grid size-32 shrink-0 place-items-center rounded-full" style={{ background: gradient ? `conic-gradient(${gradient})` : '#e2e8f0' }}>
                            <div className="grid size-24 content-center rounded-full bg-white text-center dark:bg-slate-900"><strong>{format(total)}</strong><span className="text-xs">Enrolments</span></div>
                        </div>
                        <ul className="min-w-40 flex-1 space-y-2">{modeValues.map(item => <li className="flex justify-between gap-3 text-sm" key={item.name}>
                            <span><i className="mr-2 inline-block size-2 rounded-full" style={{ backgroundColor: item.colour }} />{item.name}</span>
                            <strong className="tabular-nums">{format(item.count)} <span className="font-normal">({total ? Math.round(item.count / total * 100) : 0}%)</span></strong>
                        </li>)}</ul>
                    </div>
                </section>
            </div>
            <section className={panel}>
                <h2 className={heading}>Enrolments by grade</h2>
                <p className="mb-3 mt-1 text-sm">Select a count to see its class groups.</p>
                <EnrolmentMatrix rows={rows} columns={columns} phases={allowedPhases} phase={phase} searching={!!query} open={openGroups} />
            </section>
            <section className={panel} ref={groupsPanel} tabIndex={-1} aria-labelledby="learner-groups-title">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div><h2 id="learner-groups-title" className={heading}>Class groups</h2><p className="text-sm">
                        {drill && `${drill.grade || 'Unspecified grade'} · ${drill.curriculum} · `}{format(details.length)} groups
                    </p></div>
                    <div className="flex gap-2">
                        {drill && <button className={button} onClick={() => setDrill(undefined)}>Show all filtered groups</button>}
                        <button className={button} aria-expanded={groupsOpen} onClick={() => { if (groupsOpen) setDrill(undefined); setGroupsOpen(!groupsOpen); }}>
                            {groupsOpen ? 'Hide groups' : 'Show groups'}
                        </button>
                    </div>
                </div>
                {groupsOpen && (details.length ? <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Class group detail">
                    <table className="w-full min-w-max border-collapse text-left text-sm">
                        <thead><tr>{['Class group', 'Curriculum', 'Grade', 'Delivery mode', 'Learners', 'Male', 'Female'].map(column =>
                            <th scope="col" key={column} className="border-b border-slate-200 px-3 py-2 dark:border-white/20">{column}</th>)}</tr></thead>
                        <tbody>{details.map(row => <tr key={row.id} className="border-b border-slate-100 dark:border-white/10">
                            <th scope="row" className="px-3 py-2 font-medium">{row.group}</th>
                            {[<AcademicColourLabel kind="curriculum" value={row.curriculum}>{curricula.find(item => item.name === row.curriculum)?.short ?? row.curriculum}</AcademicColourLabel>,
                                row.grade, <AcademicColourLabel kind="mode" value={row.mode}>{row.mode || blank}</AcademicColourLabel>,
                                format(row.learners), format(row.male), format(row.female)].map((value, index) => <td className="px-3 py-2 tabular-nums" key={index}>{value || blank}</td>)}
                        </tr>)}</tbody>
                    </table>
                </div> : <p className="mt-3 text-sm">No class groups match these filters.</p>)}
            </section>
            <section className={panel}>
                <h2 className={heading}>Data checks</h2>
                <p className="mt-1 text-sm">{format(rows.filter(row => row.male + row.female !== row.learners).length)} groups in this view have a gender breakdown that differs from their enrolment total.</p>
                {snapshot.quality && <p className="mt-1 text-sm">{format(snapshot.quality.duplicateGroups)} duplicate group IDs and {format(snapshot.quality.invalidRows)} incomplete rows were skipped on the last successful read.</p>}
                {snapshot.scope.role === 'smt' && <a className="mt-2 inline-block text-sm underline"
                    href="https://docs.google.com/spreadsheets/d/1ebe0aBGu3GW4YaURPJbPehfoj12AnWcmcoFVy7hrftw/edit#gid=2027122201" target="_blank" rel="noreferrer">Open source workbook</a>}
            </section>
        </>}
    </div>;
}
