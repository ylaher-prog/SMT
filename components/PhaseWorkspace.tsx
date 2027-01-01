import PhaseChanges, { type ChangesView } from './PhaseChanges';
import type { Change } from '../worker/phaseChanges';
import PhaseRulesEditor from './PhaseRulesEditor';
import type {PhaseRules} from '../utils/phaseRules';
import PhaseTimetable from './PhaseTimetable';
import type {LessonMove,PhaseSchedule} from '../utils/phaseTimetable';
import { useCallback, useEffect, useRef, useState } from 'react';
import MultiSelectFilter from './MultiSelectFilter';
import { teachingOptions, setup2027Path, splitValues, type SetupData } from '../utils/academicSetup2027';
import { academicSetupChanged, type ActiveSetup } from '../utils/setupCatalogue';
import { academicAllocationModel, type AcademicAllocationChange, type PlanningLoad } from '../utils/allocation2027';
import AcademicAllocationMatrix from './AcademicAllocationMatrix';

type Workspace = ChangesView & {
    setup: ActiveSetup & {data: SetupData};
    phases: {code:string; name:string; pending:boolean}[];
    schoolLoads?:[string,PlanningLoad][]; counts: [string,number][]; schedule: PhaseSchedule; ready:boolean;
    admin:boolean; editable:boolean; changed:boolean; mailReady:boolean;
    editableTeachers:string[]; outstanding:{open:string[]; invalid:string[]}; matrixIssues:string[]; open:number; issues:string[]; stage:'tentative'|'final'|'change';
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

type TeacherEdit = {code:string; subjects:string[]; departments:string[]};
function PhaseSubjects({view,code,busy,error,close,save}:{
    view:Workspace; code:string; busy:boolean; error:string; close:()=>void; save:(edit:TeacherEdit)=>void;
}) {
    const ref=useRef<HTMLDialogElement>(null);
    const data=view.setup.data;
    const teacher=data.teachers.find(t=>t.Code===code);
    const [version]=useState(view.setup.version);
    const [subjects,setSubjects]=useState(()=>splitValues(teacher?.TeachingSubjects));
    const [departments,setDepartments]=useState(()=>splitValues(teacher?.Departments));
    const options=(codes:string[])=>teachingOptions(data,{...teacher,Departments:codes.join(';')});
    const {departments:choices,subjects:allowed}=options(departments);
    const editable=view.editable && view.stage!=='change' && view.editableTeachers.includes(code);
    useEffect(()=>{ref.current?.showModal();},[]);
    if (!teacher) return null;
    return <dialog ref={ref} aria-label="Teacher subjects" onCancel={e=>{e.preventDefault();if(!busy)close();}}
        className="m-auto w-[min(94vw,30rem)] space-y-3 rounded-xl p-5 text-sm shadow-xl backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-white">
        <h2 className="text-lg font-semibold">{teacher.Name} · Teaching subjects</h2>
        <p>{editable?'Leave empty to use department eligibility.':'Subject changes require SMT or an editable phase plan.'}</p>
        <MultiSelectFilter field label="Subject departments" disabled={!editable || busy}
            options={choices.map(d=>({id:d.Code,name:d.Code+' · '+d.Name}))}
            selected={departments} onChange={codes=>{
                const next=options(codes).subjects;
                setSubjects(subjects.filter(c=>next.has(c)));
                setDepartments(codes);
            }}/>
        <fieldset disabled={!editable || busy} className="max-h-[45vh] overflow-auto">
            {data.subjects.filter(s=>allowed.has(s.CourseCode)).map(s=><label key={s.CourseCode} className="flex items-center gap-2 py-2">
                <input type="checkbox" checked={subjects.includes(s.CourseCode)}
                    onChange={e=>setSubjects(e.target.checked?[...subjects,s.CourseCode]:subjects.filter(c=>c!==s.CourseCode))}/>
                {s.CourseSubjectName} · {s.CourseCode}
            </label>)}
        </fieldset>
        {version!==view.setup.version && <p role="alert">Setup changed. Reopen this teacher.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
            <button className={button} disabled={busy} onClick={close}>Close</button>
            {editable && <button className={primary} disabled={busy || version!==view.setup.version} onClick={()=>save({code,subjects,departments})}>Save teacher</button>}
        </div>
    </dialog>;
}

export default function PhaseWorkspace({id,openTeacher}:{id:string; openTeacher?:(code?:string)=>void}) {
    const [teacherCode,setTeacherCode]=useState<string>();
    const [view,setView] = useState<Workspace>();
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState('');
    const [outcome,setOutcome]=useState('');
    const [editing,setEditing]=useState(false);
    const [selected,selectStep] = useState(0);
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
        window.addEventListener(academicSetupChanged,update);
        const timer = window.setInterval(update,30000);
        return () => { request.current++; window.removeEventListener('focus',update); window.removeEventListener(academicSetupChanged,update); window.clearInterval(timer); };
    },[refresh,phase]);
    useEffect(() => { setNote(''); },[phase,view?.review.revision]);
    const status = view?.review.status ?? 'draft';
    const released = status === 'sent';
    const approved = released || status === 'approved' || status === 'sending';
    const unlocked = released ? 3 : !view?.ready ? 0 : view.issues.length ? 1 : approved ? 3 : 2;
    useEffect(() => {
        selectStep(previous => Math.min(previous, unlocked));
        if (!unlocked) setEditing(false);
    }, [unlocked]);
    async function act(action:string,changes?:AcademicAllocationChange[],lesson?:number,slot?:number,rules?:PhaseRules,change?:Change,fix?:LessonMove[],teacherEdit?:TeacherEdit) {
        if (!view || saving.current) throw Error('Wait for the current save.');
        saving.current=true;
        setOutcome('');
        request.current++;
        setBusy(true);
        setError('');
        try {
            const res = await fetch(endpoint(id,phase),{method:'PUT',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({action,teacherEdit,fix,change,changes,lesson,slot,rules,stage:view.stage,revision:view.review.revision,version:view.setup.version,
                    note:view.admin ? note : undefined})});
            const result = await res.json();
            if (!res.ok) throw Error(result.error || 'Unable to complete this action.');
            if(action==='teacherSubjects') setTeacherCode(undefined);
            if(action==='startFinal' || action==='startChange' || action==='cancelChange' || (action==='send' && view.stage!=='tentative')) selectStep(0);
            if(action==='configure') {
                setEditing(false);
                setOutcome('Timetable settings saved.');
            }
            if(result.optimisation) {
                const {before,after,moved,released}=result.optimisation;
                if(action==='fixAll') setOutcome((before-after)+' fixed · '+(after ? after+' for manual review' : 'No clashes'));
                else if(action==='fix') setOutcome(after ? 'Fix saved · '+after+' unscheduled' : 'Fix saved · No clashes');
                else setOutcome('Unscheduled periods: '+before+' → '+after+' · '+moved+' lessons moved'+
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
    const isFinal = stage === 'final';
    const changing=stage==='change';
    const description=changing?'changes':stage+' allocations and timetable';
    const recipients = changing?view.recipients.length:new Set(setup.data.allocations.map(a => a.Teacher)).size;
    const current = Math.min(selected, unlocked);
    const showWeek = current === 1;
    const missing = view.schedule.times.filter(time => time < 0).length;
    const steps = [
        ['Matrix', view.open ? view.open + ' open' : view.ready ? 'Complete' : 'Check assignments'],
        ['Timetable', !view.ready ? 'Finish matrix' : missing ? missing + ' unscheduled' : 'Complete'],
        ['SMT review', unlocked < 2 ? 'Finish timetable' : approved ? 'Approved' : status === 'draft' ? 'Ready to submit' : status === 'pending' ? 'Pending' : 'Revise'],
        ['Send', released ? 'Sent' : !approved ? 'Needs approval' : !view.mailReady ? 'Set up email' : status === 'sending' ? 'Check delivery' : recipients + ' teachers'],
    ];
    const blockers = current === 0 ? view.matrixIssues : showWeek ? issues.slice(view.matrixIssues.length) : [];
    const stamp = (isFinal && status==='sent' && [...view.history].reverse().find(h=>h.start<=view.asOf&&h.end>=view.asOf)?.sentAt) || review.sentAt || review.reviewedAt || review.requestedAt;
    return <div className="space-y-4">
        {teacherCode && <PhaseSubjects view={view} code={teacherCode} busy={busy} error={error}
            close={()=>{setTeacherCode(undefined);setError('');}}
            save={edit=>void act('teacherSubjects',undefined,undefined,undefined,undefined,undefined,undefined,edit)}/>}
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <p className="text-xs font-bold uppercase tracking-widest text-teal-700 dark:text-teal-300">{admin ? 'SMT review' : 'Phase head'} · {changing?'Change review':isFinal ? 'Final' : 'Tentative'}</p>
                    <h1 className="text-xl font-bold">{setup.data.phases[0].Name}</h1>
                </div>
                <div className="flex flex-wrap gap-2">
                    {view.phases.length > 1 && <select aria-label="Allocation phase" className={button + ' dark:bg-slate-900'} value={phase} disabled={busy||editing}
                        onChange={e => {setAsOf('');setOutcome('');selectStep(0);setNote('');setError('');void refresh(e.target.value);}}>
                        {view.phases.map(p => <option key={p.code} value={p.code}>{p.name}{p.pending ? ' · Awaiting SMT' : ''}</option>)}
                    </select>}
                    <button className={button} disabled={busy} onClick={() => {setError('');void refresh(phase);}}>Refresh</button>
                </div>
            </div>
            <ol aria-label="Allocation progress" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800 sm:grid-cols-4">
                {steps.map(([title,detail],i) =>
                    <li key={title}>
                        <button type="button" aria-label={title} aria-describedby={'phase-step-'+i}
                            aria-current={current===i ? 'step' : undefined} disabled={busy || editing || i>unlocked}
                            onClick={()=>selectStep(i)}
                            className={'flex h-full w-full items-center gap-2 rounded-lg p-2 text-left disabled:cursor-not-allowed ' +
                                (current===i ? 'bg-teal-700 text-white shadow-sm' : i>unlocked ? 'text-slate-500 dark:text-slate-400' :
                                    'text-teal-800 hover:bg-white dark:text-teal-200 dark:hover:bg-slate-700')}>
                            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-current">{i<unlocked || released ? '✓' : i+1}</span>
                            <span>{title}<span id={'phase-step-'+i} className="block font-normal">{detail}</span></span>
                        </button>
                    </li>)}
            </ol>
            <p className="text-sm"><strong>{labels[status]}</strong> · {recipients} {changing?'affected recipients':'assigned teachers'}{stamp && ' · ' + new Date(stamp).toLocaleString()}</p>
            {review.note && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">SMT feedback · {review.note}</p>}
            {blockers.map(issue => <p key={issue} className="text-sm font-medium text-amber-800 dark:text-amber-300">{issue}</p>)}
            {view.changed && <p role="alert">The current matrix differs from the recorded release. Contact SMT before proceeding.</p>}
            {current >= 2 && <p className="text-sm">{setup.data.allocations.length} assignments · {view.schedule.times.length} periods · {stage}</p>}
            {current >= 2 && <fieldset disabled={busy||editing} className="flex flex-wrap items-center gap-2">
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
                    {current===3 && status !== 'sent' && <button className={primary} disabled={!['approved','sending'].includes(status) || !view.mailReady || view.changed}
                        onClick={() => { if (window.confirm('Email ' + (changing?'updated':stage) + ' allocations and timetables to ' + recipients + ' teachers and copy their subject and phase heads?')) void act('send'); }}>
                        {status === 'sending' ? 'Retry' : 'Send'} {changing?'changes to affected teachers':stage+' allocations'}
                    </button>}
                    {current===3 && status === 'sent' && stage==='tentative' && <button className={primary} onClick={() => {
                        if (window.confirm('Start final allocations from the current matrix? A separate SMT approval is required.')) void act('startFinal');
                    }}>Prepare final allocations</button>}
                </>}
            </fieldset>}
            {current===3 && !view.mailReady && <p className="text-xs">Email sender pending setup.</p>}
            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        </section>
        {(changing || (isFinal && status==='sent')) && <div key={'changes-'+phase+stage}>
            <PhaseChanges view={view} data={setup.data} metadata={setup.metadata} admin={admin} busy={busy||editing}
                preview={day=>{setAsOf(day);selectStep(0);}}
                begin={c=>void act('startChange',undefined,undefined,undefined,undefined,c)}
                cancel={changing && view.editable ? ()=>void act('cancelChange'):undefined}/>
        </div>}
            {showWeek && !editing && <button className={button+' ml-auto'} disabled={busy} onClick={()=>setEditing(true)}>Timetable settings</button>}

        {outcome && showWeek && !editing && <p role="status" className="rounded-lg bg-teal-50 p-3 text-sm font-medium text-teal-950 dark:bg-teal-950 dark:text-teal-100">{outcome}</p>}
        {showWeek && editing ? <div key={phase+stage+review.revision}><PhaseRulesEditor data={setup.data} rules={view.schedule.rules}
            editable={view.editable} generated={view.schedule.generated} busy={busy} cancel={()=>setEditing(false)}
            save={rules=>void act('configure',undefined,undefined,undefined,rules)}/></div> : showWeek ? <div key={phase+stage}><PhaseTimetable revision={review.revision} data={setup.data} schedule={view.schedule} editable={view.editable} busy={busy}
            ready={view.ready} change={(action,lesson,slot,fix)=>void act(action,undefined,lesson,slot,undefined,undefined,fix)} /></div> :
        current===0 && <div key={phase + stage}><AcademicAllocationMatrix onOpenTeachers={openTeacher ?? (code=>{setError('');setTeacherCode(code);})} setup={setup} phaseView={view} canEdit={view.editable && !busy} canAutoAllocate={view.editable}
            workloadReport={<Workloads view={view}/>} onSave={(_,__,changes) => act('save',changes)}
            onSaveProjection={async () => { throw Error('Use the phase approval workflow.'); }} /></div>}
    </div>;
}
