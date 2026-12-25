import { useMemo, useRef, useState, type ReactNode } from 'react';
import { academicAllocationModel, allocateProgrammes, type AcademicAllocationChange } from '../utils/allocation2027';
import { curriculumColourKey } from '../utils/curriculumCodes';
import type { ActiveSetup } from '../utils/setupCatalogue';
import { AcademicColourLabel } from './AcademicColours';
import { useSaveFeedback } from './SaveFeedback';
import TabButton from './TabButton';
import SettingsDialog from './SettingsDialog';

type SavedSet = ActiveSetup & { data: NonNullable<ActiveSetup['data']> };
type Slot = ReturnType<typeof academicAllocationModel>['slots'][number];
type Staff = Slot['eligible'][number];
const pageSize = 36;
const filters = ['Phase', 'Curriculum', 'Programme', 'Delivery mode', 'Department'] as const;
const control = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800';
function wouldExceedCapacity(teacher: Staff, slot: Slot) {
    const periods = (teacher.byMode.get(slot.group.Mode) ?? 0) + slot.periods;
    const learners = teacher.learners + (teacher.groupCodes.has(slot.group.Code) ? 0 : Number(slot.group.Learners));
    return (slot.scheduled && periods > (teacher.limits.get(slot.group.Mode) ?? 0)) || learners > teacher.maxLearners;
}

const secondary = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800';
const primary = 'rounded-lg bg-brand-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50';
const surface = 'rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900';

function capacityLabel(teacher: Staff, mode: string) {
    const used = teacher.byMode.get(mode) ?? 0;
    const limit = teacher.limits.get(mode);
    return limit === undefined ? `${used} periods` : `${used}/${limit} periods`;
}

function learnerLabel(teacher: Staff) {
    return `${teacher.learners}${Number.isFinite(teacher.maxLearners) ? `/${teacher.maxLearners}` : ''} learners`;
}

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
    const [page, setPage] = useState(0);
    const [scope, setScope] = useState<Partial<Record<typeof filters[number], string>>>({});
    const [teacherSearch, setTeacherSearch] = useState('');
    const [busy, setBusy] = useState(false);
    const saving = useRef(false);
    const [error, setError] = useState('');
    const [preview, setPreview] = useState<(ReturnType<typeof allocateProgrammes> & { version: number })>();
    const model: ReturnType<typeof academicAllocationModel> = useMemo(() => academicAllocationModel(data), [data]);
    const curriculumKeys = new Map(data.curricula.map(row => [row.CurriculumName, curriculumColourKey(row)]));
    const choices: Record<typeof filters[number], { value: string; label: string }[]> = {
        Phase: data.phases.map(row => ({ value: row.Code, label: row.Name })),
        Curriculum: data.curricula.map(row => ({ value: row.CurriculumName, label: row.CurriculumName })),
        Programme: [...new Map(model.slots.filter(slot => !scope.Curriculum || slot.programme.Curriculum === scope.Curriculum)
            .map(({ programme }) => [programme.Code, { value: programme.Code, label: programme.ProgramName || programme.Code }])).values()],
        'Delivery mode': data.modes.map(row => ({ value: row.Mode, label: row.Mode })),
        Department: [...data.departments.map(row => ({ value: row.Code, label: row.Name })), { value: '__unassigned__', label: 'No department' }],
    };
    const slots = model.slots.filter(slot =>
        (!scope.Phase || slot.phases.some(phase => phase.Code === scope.Phase)) &&
        (!scope.Curriculum || slot.programme.Curriculum === scope.Curriculum) &&
        (!scope.Programme || slot.programme.Code === scope.Programme) &&
        (!scope['Delivery mode'] || slot.group.Mode === scope['Delivery mode']) &&
        (!scope.Department || (slot.department?.Code ?? '__unassigned__') === scope.Department));
    const orderedSlots = [...slots].sort((a, b) =>
        (a.department?.Name ?? 'Subjects without a department').localeCompare(b.department?.Name ?? 'Subjects without a department') ||
        a.group.Name.localeCompare(b.group.Name) || a.subject.CourseSubjectName.localeCompare(b.subject.CourseSubjectName));
    const currentPage = Math.min(page, Math.max(0, Math.ceil(slots.length / pageSize) - 1));
    const first = currentPage * pageSize;
    const departments = new Map<string, { name: string; slots: Slot[] }>();
    const eligible = new Map<string, { staff: Staff; modes: Set<string> }>();
    for (const slot of orderedSlots.slice(first, first + pageSize)) {
        const key = slot.department?.Code ?? '';
        const section = departments.get(key) ?? { name: slot.department?.Name ?? 'Subjects without a department', slots: [] };
        section.slots.push(slot);
        departments.set(key, section);
    }
    for (const slot of slots) {
        for (const staff of slot.eligible) {
            const record = eligible.get(staff.row.Code) ?? { staff, modes: new Set<string>() };
            if (slot.scheduled) record.modes.add(slot.group.Mode);
            eligible.set(staff.row.Code, record);
        }
    }
    const assigned = slots.filter(slot => model.assignments.has(slot.key)).length;
    const staffRows = [...eligible.values()].filter(({ staff }) => [staff.row.Name, staff.row.Code]
        .some(value => value.toLowerCase().includes(teacherSearch.trim().toLowerCase())))
        .sort((a, b) => a.staff.row.Name.localeCompare(b.staff.row.Name));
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

    return <div className="mx-auto max-w-screen-2xl space-y-4">
        <nav aria-label="Allocation views" className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1 dark:bg-slate-800/50">
            <TabButton label="Matrix" tabId="matrix" activeTab={tab} setActiveTab={() => setTab('matrix')} />
            <TabButton label="Teacher Workloads" tabId="workloads" activeTab={tab} setActiveTab={() => setTab('workloads')} />
        </nav>
        {tab === 'workloads' ? workloadReport : <>
        <section className={`${surface} p-4 sm:p-5`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="text-xl font-semibold">Allocation matrix</h2>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                        {metadata.name} · {assigned} of {slots.length} assignments filled · {slots.length - assigned} open
                        {readOnly && ' · View only'}
                    </p>
                </div>
                {!readOnly && canAutoAllocate && <button type="button" className={primary} disabled={busy || assigned === slots.length}
                    onClick={() => {
                        setError('');
                        setPreview({ ...allocateProgrammes(data, model, new Set(slots.map(slot => slot.key))), version: version! });
                    }}>Smart auto-allocate</button>}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
                {filters.map(filter => <label className="min-w-0 space-y-1 text-sm font-medium" key={filter}>
                    <span>{filter}</span>
                    <select className={control} value={scope[filter] ?? ''} onChange={event => {
                        const value = event.target.value;
                        setPage(0);
                        setScope(previous => ({ ...previous, ...(filter === 'Curriculum' ? { Programme: '' } : {}), [filter]: value }));
                    }}>
                        <option value="">All</option>
                        {choices[filter].map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                </label>)}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
                {Object.values(scope).some(Boolean) && <button type="button" className={secondary} onClick={() => { setPage(0); setScope({}); }}>Reset filters</button>}
                {busy && <p role="status" className="text-sm">Saving allocations…</p>}
                {error && !preview && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
            </div>
        </section>

        <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
            <aside aria-label="Eligible teachers and workloads" className={`${surface} min-w-0 p-4 xl:sticky xl:top-3 xl:col-start-2 xl:row-start-1`}>
                <h3 className="font-semibold">Eligible teachers <span className="ml-1 text-sm font-normal">({eligible.size})</span></h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Workloads include assignments across the active setup.</p>
                {eligible.size > 0 && <input type="search" aria-label="Search eligible teachers" placeholder="Search teachers"
                    className={`${control} mt-3`} value={teacherSearch} onChange={event => setTeacherSearch(event.target.value)} />}
                <ul className="mt-2 max-h-64 divide-y divide-slate-200 overflow-y-auto dark:divide-slate-700 xl:max-h-[55dvh]">
                    {staffRows.map(({ staff, modes }) => <li key={staff.row.Code} className="space-y-1 py-2.5">
                        <p className="break-words text-sm font-semibold">{staff.row.Name} <span className="font-normal text-slate-500 dark:text-slate-400">{staff.row.Code}</span></p>
                        <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs">
                            <span>{learnerLabel(staff)}</span>
                            {[...modes].sort().map(mode => {
                                const remaining = (staff.limits.get(mode) ?? 0) - (staff.byMode.get(mode) ?? 0);
                                return <span key={mode} className={remaining <= 0 ? 'text-amber-800 dark:text-amber-300' : ''}>
                                    <AcademicColourLabel kind="mode" value={mode}>{mode}</AcademicColourLabel>{' '}
                                    {capacityLabel(staff, mode)} · {remaining < 0 ? `${-remaining} over` : `${remaining} left`}
                                </span>;
                            })}
                        </div>
                    </li>)}
                </ul>
                {staffRows.length === 0 && <p className="mt-3 text-sm">{eligible.size ? 'No teachers match your search.' : 'No eligible teachers for the visible assignments.'}</p>}
            </aside>
            <div className="min-w-0 space-y-4 xl:col-start-1 xl:row-start-1">
                {slots.length === 0 && <p className={`${surface} p-6 text-center text-sm`}>
                    {data.groups.length ? 'No group subjects match these filters.' : 'Add groups with linked subjects in Academic Setup to start allocating.'}
                </p>}
                {[...departments.values()].map(({ name, slots }) =>
                    <section key={slots[0].department?.Code ?? ''} className={`${surface} min-w-0 p-4`} aria-label={name}>
                        <h3 className="font-semibold">{name}</h3>
                        <div className="mt-2 hidden grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4 border-b border-slate-200 pb-2 text-xs font-semibold dark:border-slate-700 sm:grid">
                            <span>Subject and group</span><span>Teacher and workload</span>
                        </div>
                        <ul className="divide-y divide-slate-200 dark:divide-slate-700">
                            {slots.map(slot => {
                                const { subject, group, programme } = slot;
                                const [assignment, ...otherAssignments] = model.assignments.get(slot.key) ?? [];
                                const current = assignment && model.teachers.get(assignment.Teacher);
                                const eligible = [...slot.eligible].sort((a, b) => a.row.Name.localeCompare(b.row.Name));
                                const currentEligible = eligible.some(teacher => teacher.row.Code === assignment?.Teacher);
                                return <li key={slot.key} className="grid min-w-0 gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-4">
                                    <div className="min-w-0 space-y-1">
                                        <p className="break-words text-sm font-semibold">{subject.CourseSubjectName}</p>
                                        <p className="break-words text-sm">{group.Name} <span className="text-slate-500 dark:text-slate-400">· {programme.ProgramName || programme.Code}</span></p>
                                        <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                                            <AcademicColourLabel kind="curriculum" value={curriculumKeys.get(programme.Curriculum) ?? programme.Curriculum}>{programme.Curriculum}</AcademicColourLabel>
                                            <AcademicColourLabel kind="mode" value={group.Mode}>{group.Mode}</AcademicColourLabel>
                                            <span>{slot.scheduled ? `${slot.periods} periods/week` : 'No scheduled periods'} · {group.Learners} learners</span>
                                        </p>
                                    </div>
                                    <div className="min-w-0 space-y-1">
                                        {readOnly ? <p className="text-sm">{current?.row.Name ?? 'Unassigned'}</p> : <select className={control}
                                            aria-label={`Teacher for ${subject.CourseSubjectName} · ${group.Name}`}
                                            disabled={busy || (!assignment && !eligible.length)} value={assignment?.Teacher ?? ''}
                                            onChange={event => void save([{ Class: group.Code, Subject: subject.CourseCode, Teacher: event.target.value }])}>
                                            <option value="">{otherAssignments.length ? 'Remove current teacher' : 'Unassigned'}</option>
                                            {assignment && !currentEligible && <option value={assignment.Teacher}>{current?.row.Name ?? assignment.Teacher} (current)</option>}
                                            {eligible.map(teacher => <option key={teacher.row.Code} value={teacher.row.Code}>
                                                {teacher.row.Name} · {slot.scheduled ? `${capacityLabel(teacher, group.Mode)} · ` : ''}{learnerLabel(teacher)}
                                                {teacher.row.Code !== assignment?.Teacher && wouldExceedCapacity(teacher, slot) && ' · over limit if assigned'}
                                            </option>)}
                                        </select>}
                                        {current && <p className="text-xs text-slate-600 dark:text-slate-300">{slot.scheduled && `${capacityLabel(current, group.Mode)} · `}{learnerLabel(current)}
                                            {((slot.scheduled && (current.byMode.get(group.Mode) ?? 0) > (current.limits.get(group.Mode) ?? 0)) ||
                                                current.learners > current.maxLearners) && ' · over capacity'}</p>}
                                        {otherAssignments.length > 0 && <p className="text-xs text-slate-600 dark:text-slate-300">
                                            Also assigned: {otherAssignments.map(row => model.teachers.get(row.Teacher)?.row.Name ?? row.Teacher).join(', ')}
                                        </p>}
                                        {!readOnly && (!eligible.length || (assignment && !currentEligible)) && <p className="text-xs text-amber-800 dark:text-amber-300">
                                            {assignment && !currentEligible ? 'Current teacher no longer meets the eligibility rules.' : 'No eligible teacher. Check the phase, department, subject and delivery mode in Settings.'}
                                        </p>}
                                    </div>
                                </li>;
                            })}
                        </ul>
                    </section>)}
                {slots.length > pageSize && <nav aria-label="Matrix pages" className={`${surface} flex flex-wrap items-center justify-between gap-2 p-3 text-sm`}>
                    <span>{first + 1}–{Math.min(slots.length, first + pageSize)} of {slots.length} assignments</span>
                    <div className="flex gap-2">
                        <button type="button" className={secondary} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
                        <button type="button" className={secondary} disabled={first + pageSize >= slots.length} onClick={() => setPage(currentPage + 1)}>Next</button>
                    </div>
                </nav>}
            </div>
        </div>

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
