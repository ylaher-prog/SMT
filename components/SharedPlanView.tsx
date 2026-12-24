import { AcademicColourLabel } from './AcademicColours';
import { useState } from 'react';
import type { Curriculum, ClassGroup, Subject, Teacher, TeacherWorkload } from '../types';
import type { useSharedAllocationPlan } from '../utils/useSharedAllocationPlan';
import { seniorPlanScope, type SharedAllocationPlan } from '../utils/sharedAllocationPlan';
import { isTeacherOverloaded } from '../utils';

interface SharedPlanViewProps {
    shared: ReturnType<typeof useSharedAllocationPlan>;
    plan?: SharedAllocationPlan;
    classGroups: ClassGroup[];
    curricula: Curriculum[];
    subjects: Subject[];
    teachers: Teacher[];
    workloads: Map<string, TeacherWorkload>;
    settingsError: string;
    onEdit?: () => void;
}

export default function SharedPlanView({ shared, plan, curricula, classGroups, subjects, teachers, workloads, settingsError, onEdit }: SharedPlanViewProps) {
    const [openOnly, setOpenOnly] = useState(false);
    const { status, error } = shared;
    const subjectNames = new Map(subjects.map(subject => [subject.id, subject.name]));
    const teachersById = new Map(teachers.map(teacher => [teacher.id, teacher]));
    const slotsByClass = new Map<string, Map<string, string>>();
    for (const assignment of plan?.allocations ?? []) {
        const groupSlots = slotsByClass.get(assignment.classGroupId) ?? new Map<string, string>();
        groupSlots.set(assignment.subjectId, assignment.teacherId);
        slotsByClass.set(assignment.classGroupId, groupSlots);
    }
    const rows = classGroups.map(group => ({
        group,
        slots: [...new Set(group.subjectIds)].map(id => ({
            id, subject: subjectNames.get(id) ?? id,
            teacherId: slotsByClass.get(group.id)?.get(id),
        })).sort((left, right) => left.subject.localeCompare(right.subject)),
    }));
    const slots = rows.flatMap(row => row.slots);
    const openSlots = slots.filter(slot => !slot.teacherId).length;
    const assignedTeacherIds = new Set(slots.flatMap(slot => slot.teacherId ? [slot.teacherId] : []));
    const assignedTeachers = teachers.filter(teacher => assignedTeacherIds.has(teacher.id));
    const date = plan?.savedAt && new Date(plan.savedAt).toLocaleString();
    const refreshing = status === 'loading' || status === 'saving';
    const visibleRows = rows.map(row => ({
        ...row, slots: openOnly ? row.slots.filter(slot => !slot.teacherId) : row.slots,
    })).filter(row => row.slots.length > 0);

    return (
        <div className="space-y-4">
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                <div className="flex flex-wrap items-start justify-between gap-4 bg-brand-navy p-5 text-white sm:p-6">
                    <div>
                        <p className="text-sm font-medium text-slate-200"><AcademicColourLabel kind="phase" value={seniorPlanScope.phaseId}>Senior Phase</AcademicColourLabel> · {seniorPlanScope.academicYear}</p>
                        <h2 className="mt-1 text-2xl font-semibold">Shared plan</h2>
                        <p className="mt-2 text-sm text-slate-200" role="status">
                            {refreshing ? 'Updating the shared plan…' : plan && date ? `Version ${plan.version} · Saved ${date}` :
                                plan ? 'Sample plan · A Super Admin can save the first shared version' : 'Opening the shared plan…'}
                        </p>
                        {!onEdit && <p className="mt-1 text-sm text-slate-200">Read-only access</p>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <button type="button" className="rounded-md border border-white/40 px-3 py-2 text-sm font-semibold hover:bg-white/10 disabled:opacity-50"
                            disabled={refreshing || Boolean(settingsError)} onClick={() => void shared.load()}>Open latest plan</button>
                        {onEdit && <button type="button" className="rounded-md bg-white px-3 py-2 text-sm font-semibold text-brand-navy hover:bg-slate-100"
                            onClick={onEdit}>Edit allocations</button>}
                    </div>
                </div>
                {(error || settingsError) && <p role="alert" className="px-5 pt-4 text-sm text-red-700 dark:text-red-300">{settingsError || error}</p>}
                {plan && (
                    <dl className="grid grid-cols-3 divide-x divide-slate-200 text-sm dark:divide-slate-700">
                        {[['Classes', rows.length], ['Assigned', slots.length - openSlots], ['Open slots', openSlots]].map(([label, value]) => (
                            <div key={label} className="px-3 py-4 sm:px-6">
                                <dt className="text-brand-text-light dark:text-slate-300">{label}</dt>
                                <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
                            </div>
                        ))}
                    </dl>
                )}
            </section>

            {plan && <>
                <label className="inline-flex items-center gap-2 text-sm font-medium">
                    <input type="checkbox" className="h-4 w-4 accent-brand-primary" checked={openOnly} onChange={event => setOpenOnly(event.target.checked)} />
                    Show open slots only
                </label>
                <div className="grid items-start gap-4 xl:grid-cols-2">
                    {visibleRows.map(({ group, slots }) => (
                        <section key={group.id} className="rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                            <div className="flex flex-wrap items-baseline justify-between gap-1 px-4 py-3">
                                <h3 className="font-semibold">{group.name}</h3>
                                <p className="text-sm text-brand-text-light dark:text-slate-300"><AcademicColourLabel kind="curriculum" value={group.curriculumId}>{curricula.find(item => item.id === group.curriculumId)?.name ?? group.curriculumId}</AcademicColourLabel>
                                    {' · '}<AcademicColourLabel kind="mode" value={group.mode}>{group.mode}</AcademicColourLabel> · {group.learnerCount} learners</p>
                            </div>
                            <dl className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
                                {slots.map(slot => (
                                    <div key={slot.id} className="grid grid-cols-2 gap-3 px-4 py-2.5 text-sm">
                                        <dt>{slot.subject}</dt>
                                        <dd className={slot.teacherId ? 'text-right font-medium' : 'text-right text-amber-800 dark:text-amber-300'}>
                                            {slot.teacherId ? teachersById.get(slot.teacherId)?.fullName ?? slot.teacherId : 'Unassigned'}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </section>
                    ))}
                </div>
                {!visibleRows.length && (
                    <p className="rounded-lg border border-dashed border-slate-300 p-5 text-sm dark:border-slate-600">
                        {openOnly && slots.length ? 'All subjects have an assigned teacher.' : 'No classes with subjects are in the saved Senior Phase setup.'}
                    </p>
                )}
                {assignedTeachers.length > 0 && (
                    <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
                        <h3 className="font-semibold">Teacher workloads</h3>
                        <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                            {assignedTeachers.map(teacher => {
                                const workload = workloads.get(teacher.id);
                                return <li key={teacher.id} className="py-2 text-sm">
                                    <div className="flex flex-wrap justify-between gap-x-2">
                                        <span className="font-medium">{teacher.fullName}{isTeacherOverloaded(teacher, workload) && <span className="ml-2 text-amber-800 dark:text-amber-300">Over capacity</span>}</span>
                                        <span>{workload?.totalPeriods ?? 0} periods · {workload?.totalLearners ?? 0} learners</span>
                                    </div>
                                    <p className="mt-1 text-brand-text-light dark:text-slate-300">
                                        {Object.entries(workload?.periodsByMode ?? {}).map(([mode, periods]) => {
                                            const limit = teacher.maxPeriodsByMode?.[mode] ?? 0;
                                            return <span key={mode} className="mr-3 inline-block"><AcademicColourLabel kind="mode" value={mode}>{mode}</AcademicColourLabel>
                                                {' '}periods {periods}{limit > 0 ? ` of ${limit}` : ''}</span>;
                                        })}
                                    </p>
                                </li>;
                            })}
                        </ul>
                    </section>
                )}
            </>}
        </div>
    );
}
