/// <reference types="vite/client" />
import { AcademicColourLabel } from './AcademicColours';
import React, { useMemo, useState, useEffect } from 'react';
import type {
    Teacher, ClassGroup, TeacherAllocation, Subject, AcademicStructure, TeacherWorkload, AllocationSettings,
    GeneralSettings, PhaseStructure, TimeGrid, TimetableHistoryEntry, Permission,
} from '../types';
import { AllocationRole, AllocationStrategy } from '../types';
import { hasPermission } from '../permissions';
import { canTeachSubject, getSubjectPeriods, getEffectiveLearnerCount } from '../utils';
import { saveSampleAllocationPlan } from '../utils/allocationPlan';
import { seniorPlanScope } from '../utils/sharedAllocationPlan';
import type { useSharedAllocationPlan } from '../utils/useSharedAllocationPlan';
import AllocationCell from './AllocationCell';
import SharedPlanView from './SharedPlanView';
import AllocationTeacherDashboard from './AllocationTeacherDashboard';
import TabButton from './TabButton';
import MultiSelectFilter from './MultiSelectFilter';
import ConfirmationModal from './ConfirmationModal';

interface AllocationsProps {
    teachers: Teacher[];
    setTeachers: React.Dispatch<React.SetStateAction<Teacher[]>>;
    classGroups: ClassGroup[];
    allocations: TeacherAllocation[];
    academicStructure: AcademicStructure;
    phaseStructures: PhaseStructure[];
    setAllocations: React.Dispatch<React.SetStateAction<TeacherAllocation[]>>;
    teacherWorkloads: Map<string, TeacherWorkload>;
    allocationSettings: AllocationSettings;
    generalSettings: GeneralSettings;
    timeGrids: TimeGrid[];
    timetableHistory: TimetableHistoryEntry[];
    permissions: Permission[];
    currentTenantId: string;
    currentAcademicYear: string;
    sharedGroupIds: ReadonlySet<string>;
    sharedPlan: ReturnType<typeof useSharedAllocationPlan>;
    published: { classGroups: ClassGroup[]; subjects: Subject[]; teachers: Teacher[]; workloads: Map<string, TeacherWorkload> };
    onOpenSettings?: () => void;
    settingsVersion?: number;
    settingsError: string;
    unsavedSharedSetup: boolean;
}

type AllocationsTab = 'builder' | 'data' | 'shared';
type FilterName = 'curricula' | 'grades' | 'modes' | 'subjects';
const emptyFilters: Record<FilterName, string[]> = { curricula: [], grades: [], modes: [], subjects: [] };
const secondaryButton = 'rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800';
const primaryButton = 'rounded-md bg-brand-navy px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-brand-primary';
const strategyWeights = {
    [AllocationStrategy.Strict]: { newGrade: 200, preferredGrade: 0.4 },
    [AllocationStrategy.Balanced]: { newGrade: 100, preferredGrade: 0.2 },
    [AllocationStrategy.Flexible]: { newGrade: 10, preferredGrade: 0.1 },
};

function slotKey(groupId: string, subjectId: string): string {
    return JSON.stringify([groupId, subjectId]);
}

const Allocations = ({
    teachers, setTeachers, classGroups, allocations, academicStructure, phaseStructures, setAllocations,
    teacherWorkloads, allocationSettings, generalSettings, timeGrids, timetableHistory, permissions, currentTenantId, currentAcademicYear, sharedGroupIds, sharedPlan, published, onOpenSettings, settingsVersion, settingsError, unsavedSharedSetup,
}: AllocationsProps) => {
    const sharedYear = import.meta.env.PROD && currentTenantId === seniorPlanScope.tenantId &&
        currentAcademicYear === seniorPlanScope.academicYear;
    const [activeTab, setActiveTab] = useState<AllocationsTab>('builder');
    const [phaseId, setPhaseId] = useState(() => sharedYear ? seniorPlanScope.phaseId : phaseStructures[0]?.id ?? 'all');
    const [filters, setFilters] = useState(emptyFilters);
    const [clearDialogOpen, setClearDialogOpen] = useState(false);
    const [localPending, setLocalPending] = useState<string[]>([]);
    const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();

    const { subjects, curricula, grades, modes } = academicStructure;
    const subjectMap = useMemo(() => new Map(subjects.map(subject => [subject.id, subject])), [subjects]);
    const phase = phaseStructures.find(item => item.id === phaseId);
    const sharedPhase = sharedYear && phase?.id === seniorPlanScope.phaseId;
    const matchingPlan = sharedPlan.plan && sharedPlan.plan.settingsVersion === settingsVersion ? sharedPlan.plan : undefined;
    const sharedBusy = sharedYear && (settingsVersion === undefined || sharedPlan.status === 'loading' || sharedPlan.status === 'saving');
    const editingDisabled = sharedBusy || (sharedYear && (!matchingPlan || unsavedSharedSetup || sharedPlan.status === 'error'));
    const phaseGroups = classGroups.filter(group =>
        !phase || (phase.grades.includes(group.grade) && phase.curriculumIds.includes(group.curriculumId))
    );
    const rows = phaseGroups
        .filter(group =>
            (!filters.curricula.length || filters.curricula.includes(group.curriculumId)) &&
            (!filters.grades.length || filters.grades.includes(group.grade)) &&
            (!filters.modes.length || filters.modes.includes(group.mode))
        )
        .map(group => ({
            group,
            subjects: [...new Set(group.subjectIds)]
                .map(id => subjectMap.get(id))
                .filter((subject): subject is Subject =>
                    Boolean(subject && (!filters.subjects.length || filters.subjects.includes(subject.id))))
                .sort((left, right) => left.name.localeCompare(right.name)),
        }))
        .filter(row => row.subjects.length > 0);

    const allocationBySlot = new Map<string, TeacherAllocation>();
    for (const allocation of allocations) {
        const key = slotKey(allocation.classGroupId, allocation.subjectId);
        if (!allocationBySlot.has(key)) allocationBySlot.set(key, allocation);
    }
    const slots = rows.flatMap(({ group, subjects }) => subjects.map(subject => ({ group, subject })));
    const visibleKeys = new Set(slots.map(({ group, subject }) => slotKey(group.id, subject.id)));
    const openSlots = slots.filter(({ group, subject }) => !allocationBySlot.has(slotKey(group.id, subject.id)));
    const canEdit = hasPermission(permissions, 'edit:allocations');
    const activeView = sharedYear && !canEdit ? 'shared' : activeTab;
    const canAutoAllocate = hasPermission(permissions, 'auto:allocations');
    const canClear = hasPermission(permissions, 'reset:allocations');

    const showChange = (groupIds: string[]) => {
        if (sharedYear && groupIds.some(id => sharedGroupIds.has(id))) sharedPlan.markChanged();
        const localIds = sharedYear ? groupIds.filter(id => !sharedGroupIds.has(id)) : groupIds;
        if (localIds.length) setLocalPending(previous => [...new Set([...previous, ...localIds])]);
        setFeedback(undefined);
    };

    useEffect(() => {
        if (!localPending.length) return;
        try {
            saveSampleAllocationPlan(allocations, classGroups.filter(group => localPending.includes(group.id)));
            setFeedback({ text: 'Plan saved in this browser. It will reopen here after a reload.' });
        } catch (error) {
            setFeedback({ text: error instanceof Error ? error.message : 'Unable to save this plan.', error: true });
        }
        setLocalPending([]);
    }, [allocations, classGroups, localPending]);

    function handleUpdateAllocation(classGroupId: string, subjectId: string, teacherId: string) {
        const subject = subjectMap.get(subjectId);
        const teacher = teachers.find(item => item.id === teacherId);
        if (!canEdit || editingDisabled || !visibleKeys.has(slotKey(classGroupId, subjectId))) return;
        if (teacherId !== 'unassigned' && (!teacher || !subject || !canTeachSubject(teacher, subject))) return;

        setAllocations(previous => {
            const current = previous.find(allocation => allocation.tenantId === currentTenantId &&
                allocation.classGroupId === classGroupId && allocation.subjectId === subjectId);
            if (teacherId === 'unassigned') return previous.filter(allocation => allocation !== current);
            if (current) return previous.map(allocation => allocation === current ? { ...allocation, teacherId } : allocation);
            return [...previous, {
                id: `alloc-${classGroupId}-${subjectId}`,
                classGroupId, subjectId, teacherId, tenantId: currentTenantId, role: AllocationRole.Lead,
            }];
        });
        showChange([classGroupId]);
    }

    function handleAutoAllocate() {
        if (!canAutoAllocate || editingDisabled) return;
        const groupsById = new Map(classGroups.map(group => [group.id, group]));
        const groupIdsByTeacher = new Map<string, Set<string>>();
        for (const allocation of allocations) {
            if (!groupsById.has(allocation.classGroupId) || !subjectMap.has(allocation.subjectId)) continue;
            const ids = groupIdsByTeacher.get(allocation.teacherId) ?? new Set<string>();
            ids.add(allocation.classGroupId);
            groupIdsByTeacher.set(allocation.teacherId, ids);
        }
        const workloads = new Map<string, Pick<TeacherWorkload, 'totalPeriods' | 'totalLearners' | 'periodsByMode'>>(teachers.map(teacher => {
            const current = teacherWorkloads.get(teacher.id);
            return [teacher.id, {
                totalPeriods: current?.totalPeriods ?? 0,
                totalLearners: current?.totalLearners ?? 0,
                periodsByMode: { ...current?.periodsByMode },
            }];
        }));
        const weights = strategyWeights[allocationSettings.strategy];
        const additions: TeacherAllocation[] = [];
        const orderedSlots = openSlots.map(({ group, subject }) => ({
            group, subject, periods: getSubjectPeriods(subject, group.curriculumId, group.grade, group.mode),
        })).sort((left, right) => right.periods - left.periods);

        for (const { group, subject, periods } of orderedSlots) {
            const learners = getEffectiveLearnerCount(subject, group, subjectMap);
            const candidates = teachers.filter(teacher => canTeachSubject(teacher, subject)).flatMap(teacher => {
                const current = workloads.get(teacher.id)!;
                const assignedGroups = groupIdsByTeacher.get(teacher.id) ?? new Set<string>();
                const addedLearners = assignedGroups.has(group.id) ? 0 : learners;
                const modePeriods = (current.periodsByMode[group.mode] ?? 0) + periods;
                const totalLearners = current.totalLearners + addedLearners;
                const modeLimit = teacher.maxPeriodsByMode?.[group.mode] ?? 0;
                const learnerLimit = teacher.maxLearners;
                if ((modeLimit > 0 && modePeriods > modeLimit) || (learnerLimit > 0 && totalLearners > learnerLimit)) return [];

                const totalPeriodLimit = Object.values(teacher.maxPeriodsByMode ?? {}).reduce((sum, limit) => sum + limit, 0);
                const totalPeriods = current.totalPeriods + periods;
                if (totalPeriodLimit > 0 && totalPeriods > totalPeriodLimit) return [];
                const newGrade = assignedGroups.size > 0 &&
                    !Array.from(assignedGroups).some(id => groupsById.get(id)?.grade === group.grade);
                const preferred = allocationSettings.prioritizePreferredGrades && teacher.preferredGrades?.includes(group.grade);
                const score = 0.7 * (totalPeriodLimit > 0 ? totalPeriods / totalPeriodLimit : 1) +
                    0.3 * (learnerLimit > 0 ? totalLearners / learnerLimit : 1) +
                    (newGrade ? weights.newGrade : 0) - (preferred ? weights.preferredGrade : 0);
                return [{ teacher, score, totalPeriods, totalLearners, modePeriods, assignedGroups, current }];
            }).sort((left, right) => left.score - right.score);
            const best = candidates[0];
            if (!best) continue;

            additions.push({
                id: `alloc-${group.id}-${subject.id}`, classGroupId: group.id, subjectId: subject.id,
                teacherId: best.teacher.id, tenantId: currentTenantId, role: AllocationRole.Lead,
            });
            best.current.totalPeriods = best.totalPeriods;
            best.current.totalLearners = best.totalLearners;
            best.current.periodsByMode[group.mode] = best.modePeriods;
            best.assignedGroups.add(group.id);
            groupIdsByTeacher.set(best.teacher.id, best.assignedGroups);
        }

        if (additions.length) {
            setAllocations(previous => {
                const occupied = new Set(previous.filter(allocation => allocation.tenantId === currentTenantId)
                    .map(allocation => slotKey(allocation.classGroupId, allocation.subjectId)));
                return [...previous, ...additions.filter(allocation => !occupied.has(slotKey(allocation.classGroupId, allocation.subjectId)))];
            });
            showChange(additions.map(item => item.classGroupId));
            setFeedback({ text: `Filled ${additions.length} of ${openSlots.length} open slots within teacher capacity.` });
        } else {
            setFeedback({ text: 'No available teachers matched the open subjects within their configured capacity.' });
        }
    }

    function handleClearVisible() {
        if (!canClear || editingDisabled) return;
        setAllocations(previous => previous.filter(allocation =>
            allocation.tenantId !== currentTenantId || !visibleKeys.has(slotKey(allocation.classGroupId, allocation.subjectId))));
        setClearDialogOpen(false);
        showChange(slots.map(slot => slot.group.id));
    }

    async function handleSave() {
        if (!canEdit || editingDisabled) return;
        if (sharedPhase) {
            setFeedback(undefined);
            if (phaseGroups.some(group => !sharedGroupIds.has(group.id))) {
                setFeedback({ text: 'Save your class changes in Academic Setup before saving the shared plan.', error: true });
                return;
            }
            const assignments = allocations.filter(allocation => sharedGroupIds.has(allocation.classGroupId));
            if (await sharedPlan.save(assignments)) {
                setActiveTab('shared');
            }
            return;
        }
        if (sharedYear && phaseGroups.some(group => sharedGroupIds.has(group.id))) return;
        try {
            saveSampleAllocationPlan(allocations, phaseGroups);
            setFeedback({ text: 'Plan saved in this browser. It will reopen here after a reload.' });
        } catch (error) {
            setFeedback({ text: error instanceof Error ? error.message : 'Unable to save this plan.', error: true });
        }
    }

    function reopenSharedPlan() {
        if (sharedPlan.dirty && !window.confirm('Open the latest shared plan and discard your unsaved changes?')) return;
        setFeedback(undefined);
        void sharedPlan.load({ resetDraft: true });
    }

    const localSaveAvailable = !sharedYear || !phaseGroups.some(group => sharedGroupIds.has(group.id));
    const changeFilter = (name: FilterName, selectedValues: string[]) =>
        setFilters(previous => ({ ...previous, [name]: selectedValues }));

    return (
        <div className="mx-auto max-w-screen-2xl space-y-4">
            {!(sharedYear && !canEdit) && (
                <nav aria-label="Allocation views" className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1 dark:bg-slate-800/50">
                    <TabButton label="Allocation Builder" tabId="builder" activeTab={activeView} setActiveTab={() => setActiveTab('builder')} />
                    {sharedYear && <TabButton label="Shared plan" tabId="shared" activeTab={activeView} setActiveTab={() => setActiveTab('shared')} />}
                    <TabButton label="Teacher Workloads" tabId="data" activeTab={activeView} setActiveTab={() => setActiveTab('data')} />
                </nav>
            )}

            {activeView === 'shared' ? (
                <SharedPlanView curricula={curricula} shared={sharedPlan} plan={matchingPlan} {...published} settingsError={settingsError}
                    onEdit={canEdit ? () => { setPhaseId(seniorPlanScope.phaseId); setFilters(emptyFilters); setActiveTab('builder'); } : undefined} />
            ) : activeView === 'builder' ? (
                <>
                    <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 sm:p-5">
                        <div className="flex flex-wrap items-end justify-between gap-4">
                            <div>
                                <h2 className="text-lg font-semibold text-brand-text-dark dark:text-white">{sharedPhase ? 'Senior Phase allocations' : 'Teacher allocation plan'}</h2>
                                {sharedPhase && <p className="mt-1 text-sm text-brand-text-light dark:text-slate-300">Assignments save automatically for staff.</p>}
                                <label className="mt-3 block text-sm font-medium">
                                    Phase
                                    <select
                                        className="ml-2 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-800"
                                        value={phase?.id ?? 'all'}
                                        onChange={event => { setPhaseId(event.target.value); setFilters(emptyFilters); setFeedback(undefined); }}
                                    >
                                        <option value="all">All phases</option>
                                        {phaseStructures.map(item => <option key={item.id} value={item.id}>{item.phase}</option>)}
                                    </select>
                                </label>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {sharedPhase && onOpenSettings && <button className={secondaryButton} onClick={onOpenSettings}>Academic setup</button>}
                                {canAutoAllocate && <button className={secondaryButton} disabled={editingDisabled || !openSlots.length} onClick={handleAutoAllocate}>Fill open slots</button>}
                                {sharedPhase && <button className={secondaryButton} disabled={sharedBusy || unsavedSharedSetup} onClick={reopenSharedPlan}>Open latest plan</button>}
                                {canEdit && (sharedPhase || localSaveAvailable) && (
                                    <button className={primaryButton}
                                        disabled={!phaseGroups.length || (sharedPhase && (editingDisabled || sharedPlan.status !== 'ready' || (!sharedPlan.dirty && Boolean(sharedPlan.plan?.savedAt))))}
                                        onClick={handleSave}>{sharedPhase ? 'Save shared plan' : 'Save plan'}</button>
                                )}
                            </div>
                        </div>
                        {sharedPhase ? (
                            <dl aria-label="Visible allocation slots" className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-slate-100 px-3 py-3 text-sm dark:bg-slate-800 sm:px-4">
                                <div><dt>Classes</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{rows.length}</dd></div>
                                <div><dt>Assigned</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{slots.length - openSlots.length} of {slots.length}</dd></div>
                                <div><dt>Open slots</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{openSlots.length}</dd></div>
                            </dl>
                        ) : (
                            <p className="mt-4 text-sm text-brand-text-light dark:text-slate-300">
                                {rows.length} classes · {slots.length - openSlots.length} of {slots.length} subjects assigned · {openSlots.length} open
                            </p>
                        )}
                        {sharedPhase && (
                            <p className="mt-2 text-sm text-brand-text-light dark:text-slate-300">
                                {(settingsVersion === undefined || sharedPlan.status === 'loading') ? 'Opening shared plan…' :
                                    sharedPlan.status === 'saving' ? 'Saving shared plan…' :
                                    sharedPlan.dirty ? (sharedPlan.error ? 'Changes need attention' : 'Saving allocation changes…') :
                                    sharedPlan.plan?.savedAt ? `Shared version ${sharedPlan.plan.version} · saved ${new Date(sharedPlan.plan.savedAt).toLocaleString()}` :
                                    canEdit ? 'Save this plan to share it with staff who can access SMT.' :
                                    'A Super Admin can save the shared plan.'}
                            </p>
                        )}
                        {sharedPhase && unsavedSharedSetup && (
                            <p role="status" className="mt-2 text-sm text-brand-text-light dark:text-slate-300">Wait for Academic Setup to save, or resolve any save errors in Settings.</p>
                        )}
                        {sharedPhase && settingsVersion === undefined && settingsError && (
                            <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">Academic Setup could not be opened. Reload SMT to try again.</p>
                        )}
                        {sharedYear && sharedPlan.error && (
                            <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{sharedPlan.error}</p>
                        )}
                        {feedback && (
                            <p className={`mt-3 text-sm ${feedback.error ? 'text-red-700 dark:text-red-300' : 'text-brand-text-dark dark:text-slate-200'}`}
                                role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>
                        )}
                        <details className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-700">
                            <summary className="cursor-pointer text-sm font-medium">Filters and bulk actions</summary>
                            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                                <MultiSelectFilter label="Curricula" colourKind="curriculum" options={curricula} selected={filters.curricula} onChange={values => changeFilter('curricula', values)} />
                                <MultiSelectFilter label="Grades" options={grades.map(grade => ({ id: grade, name: grade }))} selected={filters.grades} onChange={values => changeFilter('grades', values)} />
                                <MultiSelectFilter label="Modes" colourKind="mode" options={modes.map(mode => ({ id: mode, name: mode }))} selected={filters.modes} onChange={values => changeFilter('modes', values)} />
                                <MultiSelectFilter label="Subjects" options={subjects} selected={filters.subjects} onChange={values => changeFilter('subjects', values)} />
                            </div>
                            <div className="mt-3 flex flex-wrap gap-2">
                                <button className={secondaryButton} onClick={() => setFilters(emptyFilters)}>Reset filters</button>
                                {canClear && <button className={secondaryButton} disabled={editingDisabled || slots.length === openSlots.length} onClick={() => setClearDialogOpen(true)}>Clear visible assignments</button>}
                            </div>
                        </details>
                    </section>
                    {(!sharedPhase || matchingPlan) && rows.map(({ group, subjects }) => (
                        <section key={group.id} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 sm:p-5">
                            <h3 className="font-semibold text-brand-text-dark dark:text-white">{group.name}</h3>
                            <p className="mt-1 text-sm text-brand-text-light dark:text-slate-300">
                                <AcademicColourLabel kind="curriculum" value={group.curriculumId}>{curricula.find(item => item.id === group.curriculumId)?.name ?? group.curriculumId}</AcademicColourLabel>
                                {' · '}<AcademicColourLabel kind="mode" value={group.mode}>{group.mode}</AcademicColourLabel> · {group.learnerCount} learners
                            </p>
                            <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                                {subjects.map(subject => (
                                    <li key={subject.id}>
                                        <AllocationCell classGroup={group} subject={subject} teachers={teachers}
                                            currentAllocation={allocationBySlot.get(slotKey(group.id, subject.id))} teacherWorkloads={teacherWorkloads}
                                            onUpdate={handleUpdateAllocation} subjectMap={subjectMap} permissions={permissions} disabled={editingDisabled} />
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                    {rows.length === 0 && (
                        <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm dark:border-slate-600">
                            {classGroups.length ? 'No classes with subjects match this phase and filter selection.' : 'Add class groups with subjects in Settings to start an allocation plan.'}
                        </p>
                    )}
                </>
            ) : (
                <AllocationTeacherDashboard teachers={teachers} setTeachers={setTeachers} workloads={teacherWorkloads}
                    subjects={subjects} academicStructure={academicStructure} phaseStructures={phaseStructures}
                    allocations={allocations} classGroups={classGroups} generalSettings={generalSettings}
                    timeGrids={timeGrids} timetableHistory={timetableHistory} />
            )}
            {clearDialogOpen && (
                <ConfirmationModal isOpen onClose={() => setClearDialogOpen(false)} onConfirm={handleClearVisible}
                    title="Clear visible assignments"
                    message="Unassign teachers from the class subjects currently visible. Save the plan to keep this change."
                    confirmButtonText="Clear visible assignments" />
            )}
        </div>
    );
};

export default Allocations;
