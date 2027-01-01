import OutstandingItems from './OutstandingItems';
import { Insights } from './PlanningInsights';
import { WorkspaceFilters } from './WorkspaceFocus';
import MultiSelectFilter from './MultiSelectFilter';
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { academicAllocationModel, allocateProgrammes, allocationKey, type AcademicAllocationChange, type PlanningLoad } from '../utils/allocation2027';
import { curriculumColourKey } from '../utils/curriculumCodes';
import { generateLearnerProjection } from '../utils/learnerProjections';
import type { LearnerProjection } from '../utils/learnerProjectionSchema';
import type { ActiveSetup } from '../utils/setupCatalogue';
import AllocationGrid from './AllocationGrid';
import { SparklesIcon } from './Icons';
import { useSaveFeedback } from './SaveFeedback';
import TabButton from './TabButton';
import SettingsDialog from './SettingsDialog';

type SavedSet = ActiveSetup & { data: NonNullable<ActiveSetup['data']> };
const filters = ['Phase', 'Curriculum', 'Grade', 'Department', 'Modes'] as const;
type Filter = typeof filters[number];
type Scope = Partial<Record<Filter, string[]>>;
type Slot = ReturnType<typeof academicAllocationModel>['slots'][number];

function filterMatrix(all: Slot[], scope: Scope) {
    const options = new Map(filters.map(key => [key, new Map<string, string>()]));
    const selected = new Map(filters.map(key => [key, new Set(scope[key])]));
    const slots = all.filter(slot => {
        const { programme, group, department } = slot;
        const values: Record<Filter, [string, string][]> = {
            Phase: slot.phases.map(phase => [phase.Code, phase.Name]),
            Curriculum: [[programme.Curriculum, programme.Curriculum]],
            Grade: [[programme.Grade, programme.Grade]],
            Department: [[department?.Code ?? '__unassigned__', department?.Name || 'No department']],
            Modes: [[group.Mode, group.Mode]],
        };
        // Each dropdown respects the other four selections, so it can still be changed directly.
        for (const key of filters) {
            const active = selected.get(key)!;
            for (const [value, label] of values[key]) if (active.has(value)) options.get(key)!.set(value, label);
        }
        const missed = filters.filter(key => {
            const active = selected.get(key)!;
            return active.size > 0 && !values[key].some(([value]) => active.has(value));
        });
        if (missed.length > 1) return false;
        for (const key of missed.length ? missed : filters) {
            for (const [value, label] of values[key]) if (value) options.get(key)!.set(value, label);
        }
        return !missed.length;
    });
    const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const choices = new Map([...options].map(([key, entries]) =>
        [key, [
            ...entries,
            ...(scope[key] ?? []).filter(value => !entries.has(value)).map(value => [value, value] as const),
        ].sort((a, b) => byName.compare(a[1], b[1])).map(([id, name]) => ({ id, name }))]));
    return { slots, choices };
}

const secondary = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800';
const primary = 'rounded-lg bg-brand-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50';
const surface = 'rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900';

export default function AcademicAllocationMatrix({ phaseView, setup, canEdit, canAutoAllocate, workloadReport, onSave, onSaveProjection, onOpenTeachers, onOpenProjections }: {
    phaseView?: { outstanding?: {open:string[]; invalid:string[]}; stage: 'tentative' | 'final' | 'change'; counts: [string, number][]; schoolLoads?:[string,PlanningLoad][] };
    setup: SavedSet;
    canEdit: boolean;
    canAutoAllocate: boolean;
    onOpenTeachers?: (code?:string) => void;
    onOpenProjections?: () => void;
    workloadReport: ReactNode;
    onSaveProjection: (id: string, version: number, plan: LearnerProjection, confirmAllocation?: boolean) => Promise<void>;
    onSave: (id: string, version: number, changes: AcademicAllocationChange[]) => Promise<void>;
}) {
    const { data, metadata, version } = setup;
    const notify = useSaveFeedback();
    const [tab, setTab] = useState<'matrix' | 'workloads'>('matrix');
    const [scope, setScope] = useState<Scope>({});
    const [busy, setBusy] = useState(false);
    const [confirm, setConfirm] = useState(false);
    const plan = data.allocationProjection ?? data.projection;
    const confirmed = plan?.stage === 'confirmed';
    const projection = useMemo(() => plan?.stage === 'tentative' ? generateLearnerProjection(data, plan) : undefined, [data, plan]);
    const unplaced = projection?.rows.reduce((sum, row) => sum + row.unplaced, 0) ?? 0;
    const awaitingRollover = projection?.unresolved.reduce((sum, row) => sum + row.learners, 0) ?? 0;
    const saving = useRef(false);
    const [error, setError] = useState('');
    const [removal,setRemoval]=useState<{version:number; id:string; changes:AcademicAllocationChange[]; full:boolean; typed:string}>();
    const [preview, setPreview] = useState<(ReturnType<typeof allocateProgrammes> & { version: number; all?:boolean; estimates?:boolean })>();
    const model: ReturnType<typeof academicAllocationModel> = useMemo(() => academicAllocationModel(data, phaseView ? new Map(phaseView.counts) : undefined), [data, phaseView]);
    const curriculumKeys = new Map(data.curricula.map(row => [row.CurriculumName, curriculumColourKey(row)]));
    const { slots, choices } = useMemo(() => filterMatrix(model.slots, scope), [model, scope]);
    const slotsByKey = useMemo(() => new Map(slots.map(slot => [slot.key, slot])), [slots]);
    const analysis = useMemo(() => allocateProgrammes(data, model, new Set(slotsByKey.keys()),phaseView?.schoolLoads), [data, model, slotsByKey,phaseView?.schoolLoads]);
    const allSlots=useMemo(()=>new Map(model.slots.map(slot=>[slot.key,slot])),[model]);
    const hasOpen=model.slots.some(slot=>!model.assignments.has(slot.key));
    function reviewAll(all:boolean,estimates=false) {
        setError('');
        if(version===undefined) return;
        const plan=all || estimates ? allocateProgrammes(data,model,new Set((all?allSlots:slotsByKey).keys()),phaseView?.schoolLoads,estimates) : analysis;
        setPreview({...plan,version,all,estimates});
    }
    const filled = slots.filter(slot => model.assignments.has(slot.key));
    const assigned = filled.length;
    const filterLabels=filters.flatMap(key=>(scope[key]??[]).map(id=>choices.get(key)?.find(c=>c.id===id)?.name??id));
    const fullReset=!filterLabels.length || !model.slots.some(s=>!slotsByKey.has(s.key) && model.assignments.has(s.key));
    const staleRemoval=removal && (removal.id!==metadata.id || removal.version!==version || removal.full!==fullReset ||
        removal.changes.length!==assigned || removal.changes.some(c=>!slotsByKey.has(allocationKey(c.Class,c.Subject)) || !model.assignments.has(allocationKey(c.Class,c.Subject))));
    const readOnly = !canEdit || version === undefined;

    const [target, setTarget] = useState<{key:string}>();
    const outstanding = useMemo(() => {
        if (!phaseView) return [];
        const open = new Set(phaseView.outstanding?.open ?? model.slots.filter(s=>!model.assignments.has(s.key)).map(s=>s.key));
        const invalid = new Set(phaseView.outstanding?.invalid);
        return model.slots.filter(s => open.has(s.key) || invalid.has(s.key)).map(s => ({
            key:s.key,
            label:[s.group.Name, s.subject.CourseSubjectName, invalid.has(s.key) ? 'Check eligibility' :
                s.eligible.length ? 'Assign teacher' : 'No eligible teacher'].join(' · '),
        }));
    }, [model, phaseView]);

    function locate(key:string) {
        setTab('matrix');
        if (!slotsByKey.has(key)) setScope({});
        setTarget({key});
    }
    useLayoutEffect(() => {
        if (!target) return;
        const cell = document.getElementById(target.key);
        cell?.scrollIntoView({block:'center',inline:'center'});
        (cell?.querySelector('button') ?? cell)?.focus({preventScroll:true});
    }, [target]);

    async function save(changes: AcademicAllocationChange[]) {
        if (readOnly || version === undefined || saving.current) return;
        saving.current = true;
        setBusy(true);
        setError('');
        notify('Allocations', 'saving', 'Saving the allocation plan…');
        try {
            await onSave(metadata.id, version, changes);
            setPreview(undefined);
            setRemoval(undefined);
            notify('Allocations', 'saved', changes.length === 1 ? 'Allocation saved.' : `${changes.length} allocations saved.`);
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Could not save the allocation plan.';
            setError(message);
            notify('Allocations', 'error', message);
        } finally {
            saving.current = false;
            setBusy(false);
        }
    }

    async function confirmAllocations() {
        if (readOnly || version === undefined || plan?.stage !== 'tentative' || saving.current) return;
        saving.current = true;
        setBusy(true);
        setError('');
        try {
            await onSaveProjection(metadata.id, version, { ...plan, stage: 'confirmed' }, true);
            setConfirm(false);
            notify('Allocations', 'saved', 'Allocations confirmed.');
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Could not confirm allocations.';
            setError(message);
            notify('Allocations', 'error', message);
        } finally {
            saving.current = false;
            setBusy(false);
        }
    }

    return <div className="academic-workspace space-y-3">
        <OutstandingItems items={outstanding} disabled={busy} jump={locate}/>
        <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Allocation views" className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <TabButton label="Matrix" tabId="matrix" activeTab={tab} setActiveTab={() => setTab('matrix')} />
                <TabButton label="Teacher Workloads" tabId="workloads" activeTab={tab} setActiveTab={() => setTab('workloads')} />
            </nav>
            <div className="flex flex-wrap gap-2">
            {!import.meta.env.PROD && !phaseView && tab === 'matrix' && !readOnly && plan?.stage === 'tentative' && <button type="button" className={secondary} disabled={busy}
                onClick={() => { setError(''); setConfirm(true); }}>Confirm allocations</button>}
            {tab === 'matrix' && !readOnly && <button type="button" className={secondary} disabled={busy || !assigned}
                onClick={()=>{
                    setError('');
                    setRemoval({version:version!,id:metadata.id,full:fullReset,typed:'',changes:filled.map(s=>({
                        Class:s.group.Code,Subject:s.subject.CourseCode,Teacher:'',clear:'all'
                    }))});
                }}>{filterLabels.length?'Unassign filtered':'Unassign all'}</button>}
            {tab === 'matrix' && !readOnly && canAutoAllocate && <button type="button" className={`${primary} inline-flex items-center gap-2`} disabled={busy || !hasOpen}
                onClick={() => reviewAll(assigned===slots.length)}><SparklesIcon aria-hidden="true" className="h-4 w-4" />Smart auto-allocate</button>}
            </div>
        </div>
        {tab === 'workloads' ? workloadReport : <>
            <section className={`${surface} academic-stage-surface px-4 py-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold">{phaseView?.stage === 'change' ? 'Proposed allocation changes' : phaseView?.stage === 'final' ? 'Final Allocations' : confirmed ? 'Allocations' : 'Tentative Allocations'} <span className="ml-1 text-sm font-normal text-slate-600 dark:text-slate-300">{metadata.name}{readOnly && ' · View only'}</span></h2>
                    <div className="flex items-center gap-3 text-sm tabular-nums">
                        {filters.some(key => scope[key]?.length) && <button type="button" className="text-brand-primary hover:underline dark:text-rose-300" onClick={() => setScope({})}>Reset filters</button>}
                        {slots.length > 0 && <>
                            <progress className="hidden h-1.5 w-24 overflow-hidden rounded accent-teal-600 sm:block" aria-label="Assignments filled" max={slots.length} value={assigned} />
                            <span>{assigned} of {slots.length} filled</span>
                            <span className="font-medium">{slots.length - assigned} open</span>
                        </>}
                    </div>
                </div>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{phaseView ? (phaseView.counts.length ? 'Learner counts come from the applied projection.' : 'No projected learner counts are available for this phase.') : confirmed ? 'Live learner counts are awaiting a portal connection.' :
                    plan?.stage === 'tentative' ? (plan.projectionYear ?
                        `Learner counts use the ${plan.projectionYear} projection from ${plan.sourceYear} historic counts.` : 'Learner counts use the applied projections.') : 'Apply a projection in Settings → Learner Projections to load learner counts.'}</p>
                {onOpenProjections && <button type="button"
                    className="mt-2 rounded-md border border-teal-200 px-2.5 py-1 text-xs font-semibold text-teal-800 dark:border-teal-700 dark:text-teal-200"
                    onClick={onOpenProjections}>Open Learner Growth <span aria-hidden="true">→</span></button>}
                {(unplaced > 0 || awaitingRollover > 0) && <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">
                    {[unplaced > 0 && `${unplaced} projected learners without seats`, awaitingRollover > 0 && `${awaitingRollover} learners awaiting rollover review`].filter(Boolean).join(' · ')}
                </p>}
                {slots.length > assigned && <Insights summary={analysis.blockers.length + ' blocked · ' + analysis.additions.length + ' possible assignments'}
                    facts={{ eligibleSuggestions: analysis.additions.length, noEligibleTeacher: analysis.unlinked,
                        capacityBlocked: analysis.overCapacity, missingCounts: analysis.missingCounts }}>
                    <p className="py-2">Visible open assignments only. Capacity includes earlier suggestions in this preview. Nothing has been saved.</p>
                    {!!analysis.additions.length && canAutoAllocate && !readOnly && <button
                        className="py-2 text-xs font-semibold underline underline-offset-4"
                        disabled={busy} onClick={() => { setError(''); setPreview({ ...analysis, version: version! }); }}>
                        Review {analysis.additions.length} proposed assignments
                    </button>}
                    {analysis.blockers.map(({key, reason, evidence}) => {
                        const slot = slotsByKey.get(key)!;
                        const missing = reason === 'Missing learner counts';
                        return <div key={key} className="py-2">
                            <strong>{slot.group.Name} · {slot.subject.CourseSubjectName} — {reason}</strong>
                            <p>{slot.learnerCount ?? 'Unknown'} learners · {slot.periods} periods · {slot.eligible.length} eligible</p>
                            {evidence.map((line,i) => <p key={i}>{line}</p>)}
                            <div className="flex gap-4 text-xs font-semibold underline underline-offset-4">
                                <button onClick={() => locate(key)}>Locate assignment</button>
                                {missing ? !confirmed && onOpenProjections && <button onClick={onOpenProjections}>Review projections</button> :
                                    !phaseView && onOpenTeachers && <button onClick={()=>onOpenTeachers()}>Review teacher settings</button>}
                            </div>
                        </div>;
                    })}
                </Insights>}
                <WorkspaceFilters label="Allocation filters" count={filters.reduce((total, key) => total + (scope[key]?.length ?? 0), 0)}>
                <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-5">
                    {filters.map(filter => <div key={filter}>
                        <MultiSelectFilter label={filter} field floating emptyLabel="All" options={choices.get(filter) ?? []}
                            selected={scope[filter] ?? []} onChange={values => setScope(previous => ({ ...previous, [filter]: values }))} />
                    </div>)}
                </div>
                </WorkspaceFilters>
                {error && !preview && !removal && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
            </section>
            {slots.length ? <AllocationGrid editTeacher={onOpenTeachers} slots={slots} curriculumKeys={curriculumKeys} model={model} readOnly={readOnly} busy={busy} save={save} /> :
                <p className={`${surface} p-6 text-center text-sm`}>
                    {data.groups.length ? 'No group subjects match these filters.' : 'Add groups with linked subjects in Academic Setup to start allocating.'}
                </p>}
        </>}
        {confirm && <SettingsDialog title="Confirm allocations" busy={busy} onClose={() => setConfirm(false)}>
            <p className="text-sm">This confirms the current teacher assignments and switches learner counts from projections to the live portal source. Learner totals will show as pending until that source is connected.</p>
            {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
            <div className="mt-4 flex justify-end gap-2">
                <button type="button" className={secondary} disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
                <button type="button" className={primary} disabled={busy || plan?.stage !== 'tentative'} onClick={() => void confirmAllocations()}>Confirm</button>
            </div>
        </SettingsDialog>}
        {removal && <SettingsDialog title={removal.full?'Warning — Unassign all':'Unassign filtered allocations'} busy={busy} onClose={()=>setRemoval(undefined)}>
            {removal.full && <div role="alert" className="mb-4 rounded-lg border-2 border-red-600 bg-red-50 p-4 text-lg font-bold text-red-900">
                {filterLabels.length?'These filters cover every assignment.':'No matrix filters applied.'} This clears every filled cell {phaseView?'in this phase':'across all phases in this setup'}.
            </div>}
            <p>Are you sure you want to remove all teachers, including co-teachers, from {removal.changes.length} filled {removal.changes.length===1?'cell':'cells'}?</p>
            {!!filterLabels.length && <p className="mt-2 text-sm font-medium">{filterLabels.join(' · ')}</p>}
            <p className="my-2 text-sm">Teacher search does not limit this action. {phaseView && 'The phase timetable will need to be regenerated.'}</p>
            {removal.full && <label className="block font-semibold">Type RESET to confirm
                <input className="ml-2 w-32 rounded border bg-transparent p-2" value={removal.typed} disabled={busy}
                    onChange={e=>setRemoval({...removal,typed:e.target.value})}/>
            </label>}
            {(error || staleRemoval) && <p role="alert">{error || 'Allocations changed. Close and review again.'}</p>}
            <div className="mt-4 flex justify-end gap-2">
                <button className={secondary} disabled={busy} onClick={()=>setRemoval(undefined)}>Cancel</button>
                <button className="rounded-md bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-40"
                    disabled={busy || readOnly || staleRemoval || (removal.full && removal.typed!=='RESET')}
                    onClick={()=>void save(removal.changes)}>Yes, unassign</button>
            </div>
        </SettingsDialog>}
        {preview && <SettingsDialog title="Review auto-allocations" busy={busy} onClose={() => setPreview(undefined)}>
            <p className="text-sm">{preview.additions.length} suggested · {preview.unlinked} without eligible teachers · {preview.overCapacity} without spare capacity{preview.missingCounts > 0 && ` · ${preview.missingCounts} missing learner counts`}</p>
            {slots.length<model.slots.length && <label className="my-3 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={!!preview.all} disabled={busy} onChange={e=>reviewAll(e.target.checked,preview.estimates)}/>
                Include openings outside these filters {phaseView?'in this phase':'across all phases'}
            </label>}
            <p className="mt-2 text-sm">{preview.coveredPeriods} teaching periods added · Existing assignments stay in place.</p>
            {!!preview.capacity.length && <details className="mt-3 text-sm">
                <summary className="cursor-pointer font-semibold">{preview.full} of {preview.capacity.length} eligible teachers at their period limit</summary>
                <div className="max-h-40 overflow-auto">{preview.capacity.map(t=><div className="flex justify-between gap-3 py-1" key={t.code}>
                    <span>{t.name}<small className="block opacity-80">{t.detail}</small></span>
                    <span>{t.used}/{t.limit} periods · {t.left} left</span>
                </div>)}</div>
            </details>}
            {preview.usesMaxima && <p className="mt-2 text-sm font-medium">Pending learner counts use class maximums for capacity checks.</p>}
            {preview.usesMaxima && (preview.overCapacity>0 || preview.estimates) && <label className="mt-2 flex items-center gap-2 text-sm">
                <input type="checkbox" disabled={busy} checked={!!preview.estimates} onChange={e=>reviewAll(!!preview.all,e.target.checked)}/>
                Use spare periods when estimated learner totals exceed limits
            </label>}
            {preview.provisional>0 && <p role="alert" className="mt-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
                {preview.provisional} suggestions exceed estimated learner limits. Verify counts before approval. Known learner and mode period limits still apply.
            </p>}
            {preview.blockers.length>0 && <details className="mt-3 text-sm" open={!preview.additions.length}>
                <summary className="cursor-pointer font-semibold">{preview.blockers.length} need attention</summary>
                <div className="max-h-40 overflow-auto">{preview.blockers.map(b=>{
                    const slot=allSlots.get(b.key);
                    return <button key={b.key} className="block py-1 text-left underline" onClick={()=>{setPreview(undefined);locate(b.key);}}>
                        {slot?.group.Name} · {slot?.subject.CourseSubjectName} — {b.reason}
                        <span className="block text-xs">{b.evidence[0]}</span>
                    </button>;
                })}</div>
            </details>}
            {!!preview.additions.length && <ul className="mt-3 max-h-[45dvh] divide-y divide-slate-200 overflow-auto dark:divide-slate-700">
                {preview.additions.map(row => {
                    const slot = allSlots.get(allocationKey(row.Class, row.Subject));
                    return <li className="py-2 text-sm" key={JSON.stringify([row.Class, row.Subject])}>
                        <strong>{slot?.subject.CourseSubjectName ?? row.Subject}</strong> · {slot?.group.Name ?? row.Class} → {model.teachers.get(row.Teacher)?.row.Name ?? row.Teacher}
                        <div className="text-xs text-slate-600 dark:text-slate-300">{preview.reasons.get(allocationKey(row.Class,row.Subject))}</div>
                    </li>;
                })}
            </ul>}
            {(error || preview.version !== version) && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
                {error || 'The setup changed. Close this preview and run auto-allocate again.'}
            </p>}
            <div className="mt-4 flex justify-end gap-2">
                <button type="button" className={secondary} disabled={busy} onClick={() => setPreview(undefined)}>Close</button>
                <button type="button" className={primary} disabled={busy || !preview.additions.length || preview.version !== version}
                    onClick={() => void save(preview.additions)}>Apply suggestions</button>
            </div>
        </SettingsDialog>}
    </div>;
}
