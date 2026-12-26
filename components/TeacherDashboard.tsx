import React from 'react';
import type { Teacher, TeacherWorkload, TimetableHistoryEntry, TimeGrid, AcademicStructure, LeaveRequest, Observation, ParentQuery, ClassGroup, TeacherAllocation } from '../types';
import { ArrowRightOnRectangleIcon } from './Icons';
import TeacherTimetableViewer from './TeacherTimetableViewer';
import StatusTag from './StatusTag';
import { WorkspaceFilters, WorkspaceFocus, WorkspaceFocusButton, useWorkspaceFocusPreference } from './WorkspaceFocus';

interface TeacherDashboardProps {
    currentUser: Teacher;
    onLogout: () => void;
    workload?: TeacherWorkload;
    timetableHistory: TimetableHistoryEntry[];
    timeGrids: TimeGrid[];
    academicStructure: AcademicStructure & { monitoringTemplates: any[] };
    leaveRequests: LeaveRequest[];
    observations: Observation[];
    parentQueries: ParentQuery[];
    classGroups: ClassGroup[];
    allocations: TeacherAllocation[];
}

const TeacherDashboard: React.FC<TeacherDashboardProps> = (props) => {
    const { currentUser, onLogout, workload, timetableHistory, timeGrids, academicStructure, leaveRequests, observations, parentQueries, classGroups, allocations } = props;
    
    const [focused, setFocused] = useWorkspaceFocusPreference();
    const totalMaxPeriods = Object.values(currentUser.maxPeriodsByMode || {}).reduce((a, b) => a + b, 0);

    return (
        <WorkspaceFocus.Provider value={focused}>
        <div className="min-h-screen bg-brand-bg dark:bg-brand-navy font-sans text-brand-text-dark dark:text-gray-300">
            <header className={`flex items-center justify-between gap-2 bg-white shadow-sm dark:bg-slate-800/50 ${focused ? "p-2" : "p-4"}`}>
                <div>
                    <h1 className="text-xl font-bold text-brand-navy dark:text-white">Welcome, {currentUser.fullName}</h1>
                    {!focused && <p className="text-sm text-brand-text-light dark:text-gray-400">Your Personal Dashboard</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                <WorkspaceFocusButton focused={focused} onToggle={() => setFocused(value => !value)} />
                <button
                  onClick={onLogout}
                  className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-gray-700 bg-white border border-gray-300 rounded-md shadow-sm hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-primary dark:bg-slate-700 dark:text-gray-200 dark:border-slate-600 dark:hover:bg-slate-600"
                >
                  <ArrowRightOnRectangleIcon className="w-4 h-4" />
                  Logout
                </button>
                </div>
            </header>

            <main className={focused ? "space-y-2 p-2 sm:p-3" : "space-y-6 p-6"}>
                <WorkspaceFilters label="Workload summary">
                {/* Workload KPIs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                        <p className="text-sm font-medium text-brand-text-light dark:text-gray-400">Period Load</p>
                        <p className="text-3xl font-bold mt-1 text-brand-text-dark dark:text-white">{workload?.totalPeriods || 0} / {totalMaxPeriods}</p>
                    </div>
                    <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                        <p className="text-sm font-medium text-brand-text-light dark:text-gray-400">Learner Load</p>
                        <p className="text-3xl font-bold mt-1 text-brand-text-dark dark:text-white">{workload?.totalLearners || 0} / {currentUser.maxLearners}</p>
                    </div>
                    <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                        <p className="text-sm font-medium text-brand-text-light dark:text-gray-400">Class Load</p>
                        <p className="text-3xl font-bold mt-1 text-brand-text-dark dark:text-white">{workload?.totalClasses || 0}</p>
                    </div>
                </div>

                </WorkspaceFilters>

                {/* Timetable */}
                <div className={`rounded-xl bg-white shadow-sm dark:bg-slate-800/50 ${focused ? "p-3" : "p-6"}`}>
                     <h3 className="text-lg font-semibold text-brand-text-dark dark:text-white mb-4">Your Timetable</h3>
                     <TeacherTimetableViewer
                        teacher={currentUser}
                        timetableHistory={timetableHistory}
                        timeGrids={timeGrids}
                        academicStructure={academicStructure}
                        classGroups={classGroups}
                        allocations={allocations}
                     />
                </div>

                <WorkspaceFilters label="Monitoring, leave and parent queries">
                {/* Other Info */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                        <h3 className="text-lg font-semibold text-brand-text-dark dark:text-white mb-4">Recent Monitoring</h3>
                        <ul className="space-y-3">
                            {observations.slice(0, 5).map(obs => (
                                <li key={obs.id} className="text-sm flex justify-between">
                                    <span>{academicStructure.monitoringTemplates.find(t => t.id === obs.observationType)?.name || obs.observationType} ({obs.observationDate})</span>
                                    <StatusTag status={obs.status} />
                                </li>
                            ))}
                            {observations.length === 0 && <p className="text-sm text-gray-500">No entries.</p>}
                        </ul>
                    </div>
                    <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                        <h3 className="text-lg font-semibold text-brand-text-dark dark:text-white mb-4">Leave Requests</h3>
                         <ul className="space-y-3">
                            {leaveRequests.slice(0, 5).map(req => (
                                <li key={req.id} className="text-sm flex justify-between">
                                    <span>{req.leaveType}: {req.startDate} to {req.endDate}</span>
                                    <StatusTag status={req.status} />
                                </li>
                            ))}
                            {leaveRequests.length === 0 && <p className="text-sm text-gray-500">No requests.</p>}
                        </ul>
                    </div>
                    <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                        <h3 className="text-lg font-semibold text-brand-text-dark dark:text-white mb-4">Parent Queries</h3>
                         <ul className="space-y-3">
                            {parentQueries.slice(0, 5).map(q => (
                                <li key={q.id} className="text-sm flex justify-between">
                                    <span className="truncate pr-2">{q.parentName} ({q.studentName})</span>
                                    <StatusTag status={q.status} />
                                </li>
                            ))}
                            {parentQueries.length === 0 && <p className="text-sm text-gray-500">No open queries.</p>}
                        </ul>
                    </div>
                </div>
                </WorkspaceFilters>
            </main>
        </div>
        </WorkspaceFocus.Provider>
    );
};

export default TeacherDashboard;
