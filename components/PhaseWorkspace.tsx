import PhaseChanges, { type ChangesView } from './PhaseChanges';
import type { Change } from '../worker/phaseChanges';
import PhaseRulesEditor from './PhaseRulesEditor';
import type {PhaseRules} from '../utils/phaseRules';
import PhaseTimetable from './PhaseTimetable';
import type {PhaseSchedule} from '../utils/phaseTimetable';
import { useCallback, useEffect, useRef, useState } from 'react';
import { setup2027Path, splitValues, type SetupData } from '../utils/academicSetup2027';
import { academicSetupChanged, type ActiveSetup } from '../utils/setupCatalogue';
import { academicAllocationModel, type AcademicAllocationChange } from '../utils/allocation2027';
import AcademicAllocationMatrix from './AcademicAllocationMatrix';

type Workspace = ChangesView & {
    setup: ActiveSetup & {data: SetupData};
    phases: {code:string; name:string; pending:boolean}[];
    counts: [string,number][]; schedule: PhaseSchedule; ready:boolean;
    admin:boolean; editable:boolean; changed:boolean; mailReady:boolean;
    issues:string[]; stage:'tentative'|'final'|'change';
    review: {revision:number;status:'draft'|'pending'|'approved'|'returned'|'sending'|'sent';
        note?:string; requestedAt?:string; reviewedAt?:string; sentAt?:string};
};
const labels = {draft:'Draft',pending:'Awaiting SMT review',returned:'Changes requested',approved:'SMT approved',sending:'Delivery unconfirmed',sent:'Accepted for delivery'};
const button = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600';
const primary = button + ' bg-teal-800 text-white hover:bg-teal-900';
const endpoint = (id:string,phase:string) => setup2027Path + '?' + new URLSearchParams({id,phase,view:'phase-workflow'});
const message = (cause:unknown) => cause instanceof Error ? cause.message : 'Could not load the allocation workflow.';

function Workloads({view}:{view:Workspace}) {
    const model = academicAllocationModel(view.setup.data,new Map(view.counts));
    return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[...model.teachers.values()].map(t => <section key={t.row.Code} className="rounded-lg border p-4">
            <strong>{t.row.Name}</strong>
            {t.row.HeadDepartments && <p>SH · {splitValues(t.row.HeadDepartments).join(', ')}</p>}
            <p>{t.groupCodes.size} groups · {t.unknownLearners ? 'Counts pending' : t.learners + ' / ' + t.maxLearners + ' learners'}</p>
            {[...t.byMode].map(([mode,n]) => <p key={mode}>{mode} · {n} / {t.limits.get(mode) ?? 0} periods</p>)}
        </section>)}
    </div>;
}

export default function PhaseWorkspace({id}:{id:string}) {
    const [view,setView] = useState<Workspace>();
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState('');
    const [outcome,setOutcome]=useState('');
    const [editing,setEditing]=useState(false);
    const [showWeek,setShowWeek]=useState(false);
    const [note,setNote] = useState('');
    const request = useRef(0);
    const saving = useRef(false);
    const [asOf,setAsOf]=useState('');
    const phase = view?.setup.data.phases[0]?.Code ?? '';
    const refresh = useCallback(async (code:string) => {
        const token = ++request.current;
        try {
            const res = await fetch(endpoint(id,code)+'&asOf='+encodeURIComponent(asOf),{cache:'no-store'});
            const data = await res.json();
            if (token !== request.current) return;
            if (!res.ok) throw Error(data.error || 'Cannot open this phase.');
            setView(data);
        } catch (cause) {
            if (token === request.current) { setView(undefined); setError(message(cause)); }
        }
    },[id,asOf]);
    useEffect(() => {
        const update = () => { if (!saving.current) void refresh(phase); };
        update();
        window.addEventListener('focus',update);
        const timer = window.setInterval(update,30000);
        return () => { request.current++; window.removeEventListener('focus',update); window.clearInterval(timer); };
    },[refresh,phase]);
    useEffect(() => { setNote(''); },[phase,view?.review.revision]);
    async function act(action:string,changes?:AcademicAllocationChange[],lesson?:number,slot?:number,rules?:PhaseRules,change?:Change) {
        if (!view || saving.current) throw Error('Wait for the current save.');
        saving.current=true;
        setOutcome('');
        request.current++;
        setBusy(true);
        setError('');
        try {
            const res = await fetch(endpoint(id,phase),{method:'PUT',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({action,change,changes,lesson,slot,rules,stage:view.stage,revision:view.review.revision,version:view.setup.version,
                    note:view.admin ? note : undefined})});
            const result = await res.json();
            if (!res.ok) throw Error(result.error || 'Unable to complete this action.');
            if(action==='startChange' || action==='cancelChange' || action==='send') setShowWeek(false);
            if(action==='configure') {
                setEditing(false);
                setOutcome('Timetable settings saved.');
            }
            if(result.optimisation) {
                const {before,after,moved,released}=result.optimisation;
                setOutcome('Unscheduled periods: '+before+' → '+after+' · '+moved+' lessons moved'+
                    (released?' · '+released+' fixed placements released':'')+
                    (after?' · Review the remaining gaps below.':' · No clashes.'));
            }
            setNote('');
            window.dispatchEvent(new Event(academicSetupChanged));
        } catch (cause) {
            setError(message(cause));
            if (changes) throw cause;
        } finally {
            await refresh(phase);
            setBusy(false);
            saving.current=false;
        }
    }
    if (!view) return error ? <section><p role="alert">{error}</p><button className={button} onClick={() => {setError(''); void refresh('');}}>Reload phases</button></section> :
        <p role="status">Opening your allocation matrix…</p>;
    const {admin,stage,review,setup,issues} = view;
    const status = review.status;
    const isFinal = stage === 'final';
    const changing=stage==='change';
    const description=changing?'changes':stage+' allocations and timetable';
    const recipients = changing?view.recipients.length:new Set(setup.data.allocations.map(a => a.Teacher)).size;
    const step = status === 'sent' ? 4 : ['approved','sending'].includes(status) ? 3 : status === 'pending' || !issues.length ? 2 : view.ready ? 1 : 0;
    const stamp = (isFinal && status==='sent' && [...view.history].reverse().find(h=>h.start<=view.asOf&&h.end>=view.asOf)?.sentAt) || review.sentAt || review.reviewedAt || review.requestedAt;
    return <div className="space-y-4">
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <p className="text-xs font-bold uppercase tracking-widest text-teal-700 dark:text-teal-300">{admin ? 'SMT review' : 'Phase head'} · {changing?'Change review':isFinal ? 'Final' : 'Tentative'}</p>
                    <h1 className="text-xl font-bold">{setup.data.phases[0].Name}</h1>
                </div>
                <div className="flex flex-wrap gap-2">
                    {view.phases.length > 1 && <select aria-label="Allocation phase" className={button + ' dark:bg-slate-900'} value={phase} disabled={busy||editing}
                        onChange={e => {setAsOf('');setOutcome('');setShowWeek(false);setNote('');setError('');void refresh(e.target.value);}}>
                        {view.phases.map(p => <option key={p.code} value={p.code}>{p.name}{p.pending ? ' · Awaiting SMT' : ''}</option>)}
                    </select>}
                    <button className={button} disabled={busy} onClick={() => {setError('');void refresh(phase);}}>Refresh</button>
                </div>
            </div>
            <ol aria-label="Allocation progress" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800 sm:grid-cols-4">
                {['Matrix','Timetable','SMT review','Send'].map((title,i) =>
                    <li key={title} aria-current={i===step ? 'step' : undefined}
                        className={'flex items-center gap-2 rounded-lg p-2 ' + (i === step ? 'bg-teal-700 text-white shadow-sm' :
                            i < step ? 'text-teal-800 dark:text-teal-200' : 'text-slate-500 dark:text-slate-400')}>
                        <span className="grid h-5 w-5 place-items-center rounded-full border border-current">{i < step ? '✓' : i+1}</span>
                        {title}
                    </li>)}
            </ol>
            <p className="text-sm"><strong>{labels[status]}</strong> · {recipients} {changing?'affected recipients':'assigned teachers'}{stamp && ' · ' + new Date(stamp).toLocaleString()}</p>
            {review.note && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">SMT feedback · {review.note}</p>}
            {issues.map(issue => <p key={issue} className="text-sm font-medium text-amber-800 dark:text-amber-300">{issue}</p>)}
            {view.changed && <p role="alert">The current matrix differs from the recorded release. Contact SMT before proceeding.</p>}
            <fieldset disabled={busy||editing} className="flex flex-wrap items-center gap-2">
                {admin && status === 'pending' && <>
                    <textarea className="w-full rounded-lg border bg-transparent p-2" maxLength={500} aria-label="SMT feedback" placeholder="Feedback for the phase head" value={note} onChange={e => setNote(e.target.value)} />
                    <button className={primary} disabled={!!issues.length} onClick={() => {
                        if (window.confirm('Approve ' + setup.data.phases[0].Name + ' · ' + stage + ' · review ' + review.revision + ' for distribution by the phase head?')) void act('approve');
                    }}>Approve {description}</button>
                    <button className={button} disabled={!note.trim()} onClick={() => void act('return')}>Return for changes</button>
                </>}
                {!admin && <>
                    {['draft','returned'].includes(status) && <button className={primary} disabled={!!issues.length} onClick={() => void act('request')}>Request SMT approval<span className="sr-only"> for {description}</span></button>}
                    {['approved','pending'].includes(status) && <button className={button} onClick={() => {
                        if (window.confirm('Reopen this matrix? SMT will need to review it again.')) void act('withdraw');
                    }}>Reopen for changes</button>}
                    {status !== 'sent' && <button className={primary} disabled={!['approved','sending'].includes(status) || !view.mailReady || view.changed}
                        onClick={() => { if (window.confirm('Email ' + (changing?'updated':stage) + ' allocations and timetables to ' + recipients + ' teachers and copy their subject and phase heads?')) void act('send'); }}>
                        {status === 'sending' ? 'Retry' : 'Send'} {changing?'changes to affected teachers':stage+' allocations'}
                    </button>}
                    {status === 'sent' && stage==='tentative' && <button className={primary} onClick={() => {
                        if (window.confirm('Start final allocations from the current matrix? A separate SMT approval is required.')) void act('startFinal');
                    }}>Prepare final allocations</button>}
                </>}
            </fieldset>
            {!view.mailReady && <p className="text-xs">Email sender pending setup.</p>}
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        </section>
        {(changing || (isFinal && status==='sent')) && <div key={'changes-'+phase+stage}>
            <PhaseChanges view={view} data={setup.data} metadata={setup.metadata} admin={admin} busy={busy||editing}
                preview={day=>{setAsOf(day);setShowWeek(false);}}
                begin={c=>void act('startChange',undefined,undefined,undefined,undefined,c)}
                cancel={changing && view.editable ? ()=>void act('cancelChange'):undefined}/>
        </div>}
        <nav aria-label="Phase planning" className="flex flex-wrap gap-2">
            <button disabled={editing||busy} className={button+(!showWeek?' bg-slate-800 text-white':'')} aria-pressed={!showWeek} onClick={()=>setShowWeek(false)}>Allocation matrix</button>
            <button className={button+(showWeek?' bg-slate-800 text-white':'')} aria-pressed={showWeek} onClick={()=>setShowWeek(true)}>Timetable</button>
            {showWeek && !editing && <button className={button+' ml-auto'} disabled={busy} onClick={()=>setEditing(true)}>Timetable settings</button>}
        </nav>
        {outcome && showWeek && !editing && <p role="status" className="rounded-lg bg-teal-50 p-3 text-sm font-medium text-teal-950 dark:bg-teal-950 dark:text-teal-100">{outcome}</p>}
        {editing ? <div key={phase+stage+review.revision}><PhaseRulesEditor data={setup.data} rules={view.schedule.rules}
            editable={view.editable} generated={view.schedule.generated} busy={busy} cancel={()=>setEditing(false)}
            save={rules=>void act('configure',undefined,undefined,undefined,rules)}/></div> : showWeek ? <div key={phase+stage}><PhaseTimetable data={setup.data} schedule={view.schedule} editable={view.editable} busy={busy}
            ready={view.ready} change={(action,lesson,slot)=>void act(action,undefined,lesson,slot)} /></div> :
        <div key={phase + stage}><AcademicAllocationMatrix setup={setup} phaseView={view} canEdit={view.editable && !busy} canAutoAllocate={view.editable}
            workloadReport={<Workloads view={view}/>} onSave={(_,__,changes) => act('save',changes)}
            onSaveProjection={async () => { throw Error('Use the phase approval workflow.'); }} /></div>}
    </div>;
}
