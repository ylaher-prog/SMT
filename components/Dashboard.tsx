import { AcademicColourLabel, useAcademicPalette } from './AcademicColours';
import { displayColour } from '../utils/academicColours';
import React, { useMemo } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import type { Curriculum, Teacher, TeacherWorkload, PhaseStructure, ClassGroup, TeacherAllocation, CpdCourse, TeacherCpdRecord } from '../types';
import { EmploymentStatus } from '../types';
import { UserGroupIcon, ClockIcon, ExclamationTriangleIcon } from './Icons';
import { isTeacherOverloaded } from '../utils';
import { seniorPlanScope, type SharedAllocationPlan } from '../utils/sharedAllocationPlan';
import KpiCard from './KpiCard';
import CpdExpiryWidget from './CpdExpiryWidget';

const STATUS_COLORS = ['#8D1D4B', '#AD9040', '#0B2042', '#4B5563', '#F97316'];

interface DashboardProps {
    curricula: Curriculum[];
    teachers: Teacher[];
    workloads: Map<string, TeacherWorkload>;
    phaseStructures: PhaseStructure[];
    allocations: TeacherAllocation[];
    classGroups: ClassGroup[];
    publishedPlan?: SharedAllocationPlan;
    onOpenAllocations: () => void;
    canEditAllocations: boolean;
    onShowOverloaded?: (teacherIds: string[]) => void;
    selectedPhaseId: string;
    selectedCurriculum: string;
    selectedMode: string;
    cpdCourses: CpdCourse[];
    teacherCpdRecords: TeacherCpdRecord[];
}

const Dashboard = ({
    curricula, teachers, workloads, phaseStructures, allocations, classGroups, onShowOverloaded,
    selectedPhaseId, selectedCurriculum, selectedMode, cpdCourses, teacherCpdRecords,
    publishedPlan, onOpenAllocations, canEditAllocations,
}: DashboardProps) => {
    const phase = phaseStructures.find(item => item.id === selectedPhaseId);
    const hasFilters = Boolean(phase) || selectedCurriculum !== 'all' || selectedMode !== 'all';
    const visibleGroups = classGroups.filter(group =>
        (!phase || (phase.grades.includes(group.grade) && phase.curriculumIds.includes(group.curriculumId))) &&
        (selectedCurriculum === 'all' || group.curriculumId === selectedCurriculum) &&
        (selectedMode === 'all' || group.mode === selectedMode)
    );
    const visibleGroupIds = new Set(visibleGroups.map(group => group.id));
    const visibleTeacherIds = new Set(
        allocations.filter(allocation => visibleGroupIds.has(allocation.classGroupId)).map(allocation => allocation.teacherId)
    );
    const visibleTeachers = hasFilters ? teachers.filter(teacher => visibleTeacherIds.has(teacher.id)) : teachers;
    const activeTeachers = visibleTeachers.filter(teacher =>
        teacher.employmentStatus !== EmploymentStatus.OnLeave && teacher.employmentStatus !== EmploymentStatus.Exited
    );
    const overloadedTeachers = activeTeachers.filter(teacher => isTeacherOverloaded(teacher, workloads.get(teacher.id)));
    const enrolledGroups=visibleGroups.filter(g=>!g.mergedLoads);
    const learners = enrolledGroups.reduce((total, group) => total + group.learnerCount, 0);
    const { palette } = useAcademicPalette();
    const curriculumNames = new Map(curricula.map(item => [item.id, item.name]));
    const learnerBreakdown = (kind: 'curriculum' | 'mode') => {
        const counts = new Map<string, number>();
        for (const group of enrolledGroups) {
            const code = kind === 'curriculum' ? group.curriculumId : group.mode;
            counts.set(code, (counts.get(code) ?? 0) + group.learnerCount);
        }
        return [...counts].map(([code, count]) => ({
            code, count, colour: displayColour(palette, kind, code),
            label: kind === 'curriculum' ? curriculumNames.get(code) ?? code : code,
        })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    };
    const breakdowns = [
        { kind: 'curriculum' as const, title: 'Learners by curriculum', rows: learnerBreakdown('curriculum') },
        { kind: 'mode' as const, title: 'Learners by delivery mode', rows: learnerBreakdown('mode') },
    ].filter(item => item.rows.some(row => row.colour));

    const workloadData = activeTeachers.map(teacher => {
        const workload = workloads.get(teacher.id);
        return { name: teacher.fullName.split(' ')[0], Periods: workload?.totalPeriods ?? 0, Learners: workload?.totalLearners ?? 0 };
    });

    const statusData = useMemo(() => {
        const counts = new Map<EmploymentStatus, number>();
        for (const teacher of teachers) {
            counts.set(teacher.employmentStatus, (counts.get(teacher.employmentStatus) ?? 0) + 1);
        }
        return Array.from(counts, ([name, value]) => ({ name, value }));
    }, [teachers]);

    return (
        <div className="workspace-page mx-auto max-w-screen-2xl space-y-5">
            {publishedPlan && (
                <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-brand-navy p-5 text-white sm:p-6">
                    <div>
                        <p className="text-sm font-medium text-slate-200">Senior Phase · {seniorPlanScope.academicYear}</p>
                        <h2 className="mt-1 text-2xl font-semibold">Shared allocation plan</h2>
                        <p className="mt-1 text-sm text-slate-200">
                            {publishedPlan.savedAt ? `Version ${publishedPlan.version} · Saved ${new Date(publishedPlan.savedAt).toLocaleString()}` : 'Sample plan'}
                        </p>
                    </div>
                    <button type="button" onClick={onOpenAllocations}
                        className="rounded-md bg-white px-3 py-2 text-sm font-semibold text-brand-navy hover:bg-slate-100">
                        {canEditAllocations ? 'Open allocations' : 'Open shared plan'}
                    </button>
                </section>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <KpiCard title="Active Teachers" value={activeTeachers.length} icon={<UserGroupIcon />} iconBgColor="bg-sky-100 dark:bg-sky-900/50" iconTextColor="text-sky-600 dark:text-sky-400" />
                <KpiCard title="Learners in Class Groups" value={learners.toLocaleString()} icon={<ClockIcon />} iconBgColor="bg-indigo-100 dark:bg-indigo-900/50" iconTextColor="text-indigo-600 dark:text-indigo-400" />
                <KpiCard
                    title="Overloaded Staff"
                    value={overloadedTeachers.length}
                    icon={<ExclamationTriangleIcon />}
                    trend="bad"
                    iconBgColor="bg-amber-100 dark:bg-amber-900/50"
                    iconTextColor="text-amber-700 dark:text-amber-400"
                    onClick={onShowOverloaded && overloadedTeachers.length > 0 ? () => onShowOverloaded(overloadedTeachers.map(teacher => teacher.id)) : undefined}
                />
            </div>
            {breakdowns.length > 0 && <div className="grid gap-4 sm:grid-cols-2">
                {breakdowns.map(({ kind, title, rows }) => (
                    <section key={kind} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
                        <h2 className="font-semibold">{title}</h2>
                        <ul className="mt-3 space-y-3">
                            {rows.map(row => <li key={row.code}>
                                <div className="flex items-baseline justify-between gap-2 text-sm">
                                    <AcademicColourLabel kind={kind} value={row.code}>{row.label}</AcademicColourLabel>
                                    <span className="tabular-nums">{row.count.toLocaleString()}</span>
                                </div>
                                <div aria-hidden="true" className="mt-1 h-1.5 overflow-hidden rounded bg-slate-100 dark:bg-slate-700">
                                    <div className="h-full rounded" style={{ width: `${learners ? 100 * row.count / learners : 0}%`, backgroundColor: row.colour ?? '#64748B' }} />
                                </div>
                            </li>)}
                        </ul>
                    </section>
                ))}
            </div>}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
                <div className="min-w-0 xl:col-span-2 bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                    <h2 className="text-lg font-semibold text-brand-text-dark dark:text-white mb-4">Teacher Workload Distribution</h2>
                    <p className="mb-4 text-sm text-brand-text-light dark:text-gray-400">Total assigned periods and learners per teacher.</p>
                    {workloadData.length === 0 ? (
                        <p className="py-12 text-center text-sm text-brand-text-light dark:text-gray-400">No active teachers match these filters.</p>
                    ) : (
                    <ResponsiveContainer width="100%" height={300}>
                        <BarChart data={workloadData} margin={{ top: 5, right: 20, left: -10, bottom: 5 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-gray-200 dark:stroke-slate-700" />
                            <XAxis dataKey="name" tick={{ fontSize: 12, fill: 'rgb(107 114 128)', fillOpacity: 0.9 }} className="dark:text-gray-400" />
                            <YAxis yAxisId="left" orientation="left" stroke="#8D1D4B" tick={{ fontSize: 12, fill: 'rgb(107 114 128)', fillOpacity: 0.9 }} className="dark:text-gray-400" />
                            <YAxis yAxisId="right" orientation="right" stroke="#AD9040" tick={{ fontSize: 12, fill: 'rgb(107 114 128)', fillOpacity: 0.9 }} className="dark:text-gray-400" />
                            <Tooltip 
                                contentStyle={{
                                    backgroundColor: 'rgba(255, 255, 255, 0.8)',
                                    backdropFilter: 'blur(4px)',
                                    border: '1px solid #e5e7eb',
                                    borderRadius: '0.5rem',
                                }} 
                                wrapperClassName="dark:!bg-slate-700/80 dark:!border-slate-600"
                            />
                            <Legend wrapperStyle={{fontSize: "14px", paddingTop: "20px"}} />
                            <Bar yAxisId="left" dataKey="Periods" fill="#8D1D4B" radius={[4, 4, 0, 0]} />
                            <Bar yAxisId="right" dataKey="Learners" fill="#AD9040" radius={[4, 4, 0, 0]} />
                        </BarChart>
                    </ResponsiveContainer>
                    )}
                </div>

                <div className="space-y-6">
                    <CpdExpiryWidget cpdCourses={cpdCourses} teacherCpdRecords={teacherCpdRecords} teachers={teachers} />
                    <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                        <h2 className="text-lg font-semibold text-brand-text-dark dark:text-white mb-4">Employment Status</h2>
                        <p className="mb-3 text-sm text-brand-text-light dark:text-gray-400">All staff at the selected school.</p>
                         <ResponsiveContainer width="100%" height={150}>
                            <PieChart>
                                <Pie
                                    data={statusData}
                                    cx="50%"
                                    cy="50%"
                                    labelLine={false}
                                    outerRadius={60}
                                    fill="#8884d8"
                                    dataKey="value"
                                    nameKey="name"
                                >
                                    {statusData.map((entry, index) => (
                                        <Cell key={`cell-${index}`} fill={STATUS_COLORS[index % STATUS_COLORS.length]} />
                                    ))}
                                </Pie>
                                 <Tooltip formatter={(value, name) => [value, name]} wrapperClassName="dark:!bg-slate-700/80 dark:!border-slate-600" />
                                 <Legend wrapperStyle={{fontSize: "12px"}} />
                            </PieChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Dashboard;