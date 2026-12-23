import { useSaveFeedback } from './SaveFeedback';
import React, { useEffect, useState } from 'react';
import { learnerAnalyticsAccessPath, learnerAnalyticsPage, phaseRows, type LearnerGrant } from '../utils/learnerAnalytics';

const panel = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-white/15 dark:bg-slate-900 sm:p-5';
const button = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-white/25 dark:hover:bg-white/10';
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-white/25 dark:bg-slate-900';
const heading = 'text-xl font-semibold text-brand-navy dark:text-white';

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

function AccessManager() {
    const announceSave = useSaveFeedback();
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
        announceSave('Learner Analytics access', 'saving', 'Saving learner analytics access.');
        setStatus('');
        try {
            setGrants(await api<LearnerGrant[]>(learnerAnalyticsAccessPath, {
                method: 'PUT', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: address, role: access, phases: access === 'phase' ? phases : [] }),
            }));
            setEmail('');
            setPhases([]);
            setStatus(access === 'none' ? 'Access removed.' : 'Access saved.');
            announceSave('Learner Analytics access', 'saved', access === 'none' ? 'Learner Analytics access removed.' : 'Learner Analytics access saved.');
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Unable to save access.';
            setStatus(message);
            announceSave('Learner Analytics access', 'error', message);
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

export default function LearnerAnalyticsPage({ canManage }: { canManage: boolean }) {
    return <>
        <a className="mb-4 inline-block text-sm underline" href={learnerAnalyticsPage}>Back to Learner Analytics</a>
        {canManage ? <AccessManager /> : <p role="status">Only Super Admin can manage learner analytics access.</p>}
    </>;
}
