import { useMemo, useRef, useState, type ReactNode } from 'react';
import { academicAllocationModel, allocateProgrammes, type AcademicAllocationChange } from '../utils/allocation2027';
import { curriculumColourKey } from '../utils/curriculumCodes';
import type { ActiveSetup } from '../utils/setupCatalogue';
import AllocationGrid from './AllocationGrid';
import { SparklesIcon } from './Icons';
import { useSaveFeedback } from './SaveFeedback';
import TabButton from './TabButton';
import SettingsDialog from './SettingsDialog';

type SavedSet = ActiveSetup & { data: NonNullable<ActiveSetup['data']> };
const filters = ['Phase', 'Curriculum', 'Department', 'Modes'] as const;
const control = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800';
const secondary = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800';
const primary = 'rounded-lg bg-brand-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50';
const surface = 'rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900';

export default function AcademicAllocationMatrix({ setup, canEdit, canAutoAllocate, workloadReport, onSave }: {
    setup: SavedSet;
    canEdit: boolean;
    canAutoAllocate: boolean;
    workloadReport: ReactNode;
    onSave: (id: string, version: number, changes: AcademicAllocationChange[]) => Promise<void>;
}) {
    const { data, metadata, version } = setup;
    const notify = useSaveFeedback();
    const [tab, setTab] = useState<'matrix' | 'workloads'>('matrix');
    const [scope, setScope] = useState<Partial<Record<typeof filters[number], string>>>({});
    const [busy, setBusy] = useState(false);
    const saving = useRef(false);
    const [error, setError] = useState('');
    const [preview, setPreview] = useState<(ReturnType<typeof allocateProgrammes> & { version: number })>();
    const model: ReturnType<typeof academicAllocationModel> = useMemo(() => academicAllocationModel(data), [data]);
    const curriculumKeys = new Map(data.curricula.map(row => [row.CurriculumName, curriculumColourKey(row)]));
    const choices: Record<typeof filters[number], { value: string; label: string }[]> = {
        Phase: data.phases.map(row => ({ value: row.Code, label: row.Name })),
        Curriculum: data.curricula.map(row => ({ value: row.CurriculumName, label: row.CurriculumName })),
        Modes: data.modes.map(row => ({ value: row.Mode, label: row.Mode })),
        Department: [...data.departments.map(row => ({ value: row.Code, label: row.Name })), { value: '__unassigned__', label: 'No department' }],
    };
    const slots = useMemo(() => model.slots.filter(slot =>
        (!scope.Phase || slot.phases.some(phase => phase.Code === scope.Phase)) &&
        (!scope.Curriculum || slot.programme.Curriculum === scope.Curriculum) &&
        (!scope.Modes || slot.group.Mode === scope.Modes) &&
        (!scope.Department || (slot.department?.Code ?? '__unassigned__') === scope.Department)), [model, scope]);
    const assigned = slots.filter(slot => model.assignments.has(slot.key)).length;
    const readOnly = !canEdit || version === undefined;

    async function save(changes: AcademicAllocationChange[]) {
        if (readOnly || version === undefined || saving.current) return;
        saving.current = true;
        setBusy(true);
        setError('');
        notify('Allocations', 'saving', 'Saving the allocation plan…');
        try {
            await onSave(metadata.id, version, changes);
            setPreview(undefined);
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

    return <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Allocation views" className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <TabButton label="Matrix" tabId="matrix" activeTab={tab} setActiveTab={() => setTab('matrix')} />
                <TabButton label="Teacher Workloads" tabId="workloads" activeTab={tab} setActiveTab={() => setTab('workloads')} />
            </nav>
            {tab === 'matrix' && !readOnly && canAutoAllocate && <button type="button" className={`${primary} inline-flex items-center gap-2`} disabled={busy || assigned === slots.length}
                onClick={() => {
                    setError('');
                    setPreview({ ...allocateProgrammes(data, model, new Set(slots.map(slot => slot.key))), version: version! });
                }}><SparklesIcon aria-hidden="true" className="h-4 w-4" />Smart auto-allocate</button>}
        </div>
        {tab === 'workloads' ? workloadReport : <>
            <section className={`${surface} px-4 py-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold">Allocation matrix <span className="ml-1 text-sm font-normal text-slate-600 dark:text-slate-300">{metadata.name}{readOnly && ' · View only'}</span></h2>
                    <div className="flex items-center gap-3 text-sm tabular-nums">
                        {Object.values(scope).some(Boolean) && <button type="button" className="text-brand-primary hover:underline dark:text-rose-300" onClick={() => setScope({})}>Reset filters</button>}
                        {slots.length > 0 && <>
                            <progress className="hidden h-1.5 w-24 overflow-hidden rounded accent-teal-600 sm:block" aria-label="Assignments filled" max={slots.length} value={assigned} />
                            <span>{assigned} of {slots.length} filled</span>
                            <span className="font-medium">{slots.length - assigned} open</span>
                        </>}
                    </div>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
                    {filters.map(filter => <label className="min-w-0 space-y-1 text-sm font-medium" key={filter}>
                        <span>{filter}</span>
                        <select className={control} value={scope[filter] ?? ''} onChange={event => {
                            const value = event.target.value;
                            setScope(previous => ({ ...previous, [filter]: value }));
                        }}>
                            <option value="">All</option>
                            {choices[filter].map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                    </label>)}
                </div>
                {error && !preview && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
            </section>
            {slots.length ? <AllocationGrid slots={slots} curriculumKeys={curriculumKeys} model={model} readOnly={readOnly} busy={busy} save={save} /> :
                <p className={`${surface} p-6 text-center text-sm`}>
                    {data.groups.length ? 'No group subjects match these filters.' : 'Add groups with linked subjects in Academic Setup to start allocating.'}
                </p>}
        </>}
        {preview && <SettingsDialog title="Review auto-allocations" busy={busy} onClose={() => setPreview(undefined)}>
            <p className="text-sm">{preview.additions.length} suggested · {preview.unlinked} without eligible teachers · {preview.overCapacity} without spare capacity</p>
            <p className="mt-2 text-sm">Only open assignments in the current filters are considered. Suggestions respect configured period and learner limits.</p>
            {!!preview.additions.length && <ul className="mt-3 max-h-[45dvh] divide-y divide-slate-200 overflow-auto dark:divide-slate-700">
                {preview.additions.map(row => {
                    const slot = slots.find(item => item.group.Code === row.Class && item.subject.CourseCode === row.Subject);
                    return <li className="py-2 text-sm" key={JSON.stringify([row.Class, row.Subject])}>
                        <strong>{slot?.subject.CourseSubjectName ?? row.Subject}</strong> · {slot?.group.Name ?? row.Class} → {model.teachers.get(row.Teacher)?.row.Name ?? row.Teacher}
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
