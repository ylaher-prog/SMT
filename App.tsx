import { curriculumColourKey } from './utils/curriculumCodes';
import { academicYearForSetup, defaultSetupId } from './utils/setupCatalogue';
import { academicPortalData, isAcademicSetupGroup, useActiveAcademicSetup } from './utils/activeAcademicSetup';
/// <reference types="vite/client" />
import React, { lazy, Suspense, useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useSaveFeedback } from './components/SaveFeedback';
import { AcademicColoursProvider } from './components/AcademicColours';
import Layout from './components/Layout';
import Dashboard from './components/Dashboard';

// FIX: Add Vendor and Budget to type imports
// FIX: Add Program to type imports to resolve downstream prop error
import type { Teacher, AcademicStructure, PhaseStructure, TeacherAllocation, ClassGroup, LeaveRequest, Observation, MonitoringTemplate, TimetableHistoryEntry, TimeGrid, Permission, Page, Subject, AllocationSettings, GeneralSettings, TimeConstraint, ParentQuery, TaskBoard, Workflow, AuditLog, Notification, ProcurementRequest, TeacherDocument, ProfileChangeRequest, ParentQuerySlaSetting, LeavePolicy, Vendor, Budget, RateCard, PayrollRun, WorkflowTemplate, Vacancy, Candidate, Application, Interview, Tenant, CpdCourse, TeacherCpdRecord, Asset, AssetAssignment, Program } from './types';

// FIX: Add MOCK_PROGRAMS to imports
import { MOCK_TEACHERS, MOCK_CLASS_GROUPS, MOCK_ACADEMIC_STRUCTURE, MOCK_PHASE_STRUCTURES, DEFAULT_TIME_GRIDS, DEFAULT_ALLOCATION_SETTINGS, DEFAULT_GENERAL_SETTINGS, DEFAULT_MONITORING_TEMPLATES, MOCK_TASK_BOARDS, MOCK_WORKFLOWS, MOCK_DOCUMENTS, MOCK_CHANGE_REQUESTS, MOCK_PARENT_QUERIES, MOCK_PARENT_QUERY_SLA_SETTINGS, MOCK_LEAVE_POLICIES, MOCK_VENDORS, MOCK_BUDGETS, MOCK_PROCUREMENT_REQUESTS, MOCK_RATE_CARDS, MOCK_WORKFLOW_TEMPLATES, MOCK_VACANCIES, MOCK_CANDIDATES, MOCK_APPLICATIONS, MOCK_INTERVIEWS, MOCK_TENANTS, MOCK_CPD_COURSES, MOCK_TEACHER_CPD_RECORDS, MOCK_ASSETS, MOCK_ASSET_ASSIGNMENTS, MOCK_PROGRAMS } from './constants';
import { ALL_PERMISSIONS, getUserPermissions, hasPermission } from './permissions';
import { calculateTeacherWorkloads } from './utils/teacherWorkloads';
import { useSharedAllocationPlan } from './utils/useSharedAllocationPlan';
import { loadSampleAllocationPlan } from './utils/allocationPlan';
import { academicSetupDraft, initialAcademicSetup, seniorGroups, type AcademicSetup } from './utils/academicSetup';
import { seniorPlanScope } from './utils/sharedAllocationPlan';
import { workspaceStorageAccount } from './utils/workspaceCloud';
import { clearBrowserWorkspace, useBrowserWorkspace, useWorkspaceField } from './utils/useBrowserWorkspace';
import { useAcademicSetup } from './utils/useAcademicSetup';
import { learnerAnalyticsAdminPage, learnerAnalyticsPage } from './utils/learnerAnalytics';
import { SignIn, signOut, useAccess } from './components/TeacherAccess';
import { type SandboxIdentity } from './utils/sandboxAccess';
import { generateNotification } from './utils/notifications';
import { formatLogDetails } from './utils/logging';
import TeacherDashboard from './components/TeacherDashboard';


// Lazy load page components for better performance
const AcademicTeam = lazy(() => import('./components/AcademicTeam'));
const Allocations = lazy(() => import('./components/Allocations'));
const LearnerProjections = lazy(() => import('./components/LearnerProjections'));
const PhaseWorkspace = lazy(() => import('./components/PhaseWorkspace'));
const AcademicAllocationMatrix = lazy(() => import('./components/AcademicAllocationMatrix'));
const AllocationTeacherDashboard = lazy(() => import('./components/AllocationTeacherDashboard'));
const Timetable = lazy(() => import('./components/Timetable'));
const Tasks = lazy(() => import('./components/Tasks'));
const Workflow = lazy(() => import('./components/Workflow'));
const Payroll = lazy(() => import('./components/Payroll'));
const Leave = lazy(() => import('./components/Leave'));
const Monitoring = lazy(() => import('./components/Monitoring'));
const Procurement = lazy(() => import('./components/Procurement'));
// FIX: The lazy import for Parents was failing, likely due to a syntax error in an imported dependency (constants.ts). The syntax error is fixed in constants.ts. The import itself is correct.
const Parents = lazy(() => import('./components/Parents'));
const Settings = lazy(() => import('./components/Settings'));
const Recruitment = lazy(() => import('./components/Recruitment'));
const Assets = lazy(() => import('./components/Assets'));
const LearnerAnalytics = lazy(() => import('./components/LearnerAnalyticsPage'));
const Analytics = lazy(() => import('./components/Analytics.tsx'));

const LoadingFallback: React.FC = () => (
    <div className="flex items-center justify-center h-full">
        <p>Loading page...</p>
    </div>
);

function createBrowserWorkspace() {
    return {
        allTeachers: MOCK_TEACHERS,
        allAcademicStructure: MOCK_ACADEMIC_STRUCTURE,
        allPhaseStructures: MOCK_PHASE_STRUCTURES,
        allClassGroups: MOCK_CLASS_GROUPS,
        allAllocations: loadSampleAllocationPlan(),
        allLeaveRequests: [] as LeaveRequest[],
        allObservations: [] as Observation[],
        allProcurementRequests: MOCK_PROCUREMENT_REQUESTS,
        allParentQueries: MOCK_PARENT_QUERIES,
        allTimeGrids: DEFAULT_TIME_GRIDS,
        allTimeConstraints: [] as TimeConstraint[],
        allTimetableHistory: [] as TimetableHistoryEntry[],
        allTaskBoards: MOCK_TASK_BOARDS,
        allWorkflows: MOCK_WORKFLOWS,
        allAllocationSettings: DEFAULT_ALLOCATION_SETTINGS,
        allGeneralSettings: DEFAULT_GENERAL_SETTINGS,
        allMonitoringTemplates: DEFAULT_MONITORING_TEMPLATES,
        allAuditLog: [] as AuditLog[],
        allNotifications: [] as Notification[],
        allDocuments: MOCK_DOCUMENTS,
        allChangeRequests: MOCK_CHANGE_REQUESTS,
        allParentQuerySlaSettings: MOCK_PARENT_QUERY_SLA_SETTINGS,
        allLeavePolicies: MOCK_LEAVE_POLICIES,
        allVendors: MOCK_VENDORS,
        allBudgets: MOCK_BUDGETS,
        allRateCards: MOCK_RATE_CARDS,
        allPayrollHistory: [] as PayrollRun[],
        allWorkflowTemplates: MOCK_WORKFLOW_TEMPLATES,
        allVacancies: MOCK_VACANCIES,
        allApplications: MOCK_APPLICATIONS,
        allInterviews: MOCK_INTERVIEWS,
        allCpdCourses: MOCK_CPD_COURSES,
        allTeacherCpdRecords: MOCK_TEACHER_CPD_RECORDS,
        allAssets: MOCK_ASSETS,
        allAssetAssignments: MOCK_ASSET_ASSIGNMENTS,
        allPrograms: MOCK_PROGRAMS,
        candidates: MOCK_CANDIDATES,
    };
}

function createSetupWorkspace(): ReturnType<typeof createBrowserWorkspace> {
    const defaults = createBrowserWorkspace();
    return {
        ...defaults,
        allAcademicStructure: { ...defaults.allAcademicStructure, curricula: [], subjects: [], academicYears: [] },
        allPhaseStructures: [], allClassGroups: [], allAllocations: [],
        allProcurementRequests: [], allParentQueries: [], allTaskBoards: [], allWorkflows: [],
        allDocuments: [], allChangeRequests: [], allParentQuerySlaSettings: [], allLeavePolicies: [],
        allVendors: [], allBudgets: [], allRateCards: [], allWorkflowTemplates: [], allVacancies: [],
        allApplications: [], allInterviews: [], allCpdCourses: [], allTeacherCpdRecords: [],
        allAssets: [], allAssetAssignments: [], allPrograms: [], candidates: [],
    };
}

function settingsYearFromUrl() {
    const year = new URLSearchParams(window.location.search).get('settings');
    return year === '2026' || year === '2027' ? year : undefined;
}

const App: React.FC = () => import.meta.env.PROD
    ? <SignIn>{({ teacher, session }) => session.isSuperAdmin
        ? <Management key={teacher.id} sandboxIdentity={session} />
        : <StaffPortal key={teacher.id} session={session} />}</SignIn>
    : <Management />;

function StaffPortal({ session }: {session: SandboxIdentity}) {
    const staff = session.staff!;
    return <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
        <div className="hub-strip mb-4">SMT HUB <strong>SANDBOX</strong></div>
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b pb-4">
            <div><h1 className="text-xl font-bold">{staff.name}</h1>
                <p className="text-sm">{session.email} · {staff.phaseHead ? 'Phase Head' : 'Staff'}</p></div>
            {session.canViewLearnerAnalytics && <a className="underline" href={learnerAnalyticsPage}>Learner Analytics</a>}
            <button type="button" className="font-semibold underline" onClick={() => void signOut()}>Sign out</button>
        </header>
        <section className="mb-6 rounded-lg border bg-white p-5">
            <h2 className="mb-2 font-semibold">My published week</h2>
            {staff.week?.length ? <div className="overflow-x-auto"><table className="w-full text-left text-sm">
                <thead><tr>{['Day and time (SAST)', 'Phase', 'Class', 'Subject'].map(label =>
                    <th className="py-2 pr-4" key={label}>{label}</th>)}</tr></thead>
                <tbody>{staff.week.map((lesson, index) => <tr className="border-t" key={index}>
                    <td className="whitespace-nowrap py-2 pr-4">{lesson.slot}</td><td>{lesson.phase}</td>
                    <td>{lesson.group}</td><td>{lesson.subject}</td>
                </tr>)}</tbody>
            </table></div> : <p>No published lessons are available for your account.</p>}
        </section>
        {staff.phaseHead ? <Suspense fallback={<p>Loading allocations…</p>}>
            <PhaseWorkspace key={JSON.stringify([session.email, staff.code, staff.setupId])} id={staff.setupId} />
        </Suspense> : <p>Your staff account is verified. Contact SMT if you need additional access.</p>}
    </main>;
}

function Management({ sandboxIdentity }: { sandboxIdentity?: SandboxIdentity }) {
    const announceSave = useSaveFeedback();
    useEffect(() => {
        try {
            if (sessionStorage.getItem('smt.workspace-reset-completed') !== 'yes') return;
            sessionStorage.removeItem('smt.workspace-reset-completed');
            announceSave('Workspace reset', 'saved', 'This browser’s workspace was reset.');
        } catch { /* Session storage may be unavailable. */ }
    }, [announceSave]);
    const [activePage, setActivePage] = useState<Page>(() =>
        window.location.pathname.replace(/\/$/, '') === learnerAnalyticsAdminPage ? 'learner-analytics' :
            settingsYearFromUrl() ? 'settings' : 'dashboard');
    const [settingsVisited, setSettingsVisited] = useState(() => Boolean(settingsYearFromUrl()));
    const [showAllPhases, setShowAllPhases] = useState(false);
    const [teacherRequest, setTeacherRequest] = useState(0);
    const [openGrowthRequest, setOpenGrowthRequest] = useState(0);
    const [settingsEntryYear, setSettingsEntryYear] = useState<'2026' | '2027'>(() => settingsYearFromUrl() ?? '2027');
    useEffect(() => {
        const navigateBack = () => {
            const year = settingsYearFromUrl();
            if (year) setSettingsEntryYear(year);
            setActivePage(window.location.pathname.replace(/\/$/, '') === learnerAnalyticsAdminPage
                ? 'learner-analytics' : year ? 'settings' : 'dashboard');
        };
        window.addEventListener('popstate', navigateBack);
        return () => window.removeEventListener('popstate', navigateBack);
    }, []);
    useEffect(() => {
        if (activePage === 'learner-analytics') return;
        const url = new URL(window.location.href);
        if (activePage === 'settings') url.searchParams.set('settings', settingsEntryYear);
        else url.searchParams.delete('settings');
        if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
    }, [activePage, settingsEntryYear]);
    const isHostedSandbox = import.meta.env.PROD;
    const canManageSandbox = !isHostedSandbox || sandboxIdentity?.isSuperAdmin === true;

    const canViewLearnerAnalytics = sandboxIdentity?.canViewLearnerAnalytics === true;

    const [isDarkMode, setIsDarkMode] = useState(() => {
        try {
            const theme = localStorage.getItem('theme');
            if (theme) return theme === 'dark';
        } catch { /* Use the browser colour preference when site storage is unavailable. */ }
        return window.matchMedia('(prefers-color-scheme: dark)').matches;
    });
    const previousTheme = useRef(isDarkMode);

    useEffect(() => {
        const changed = previousTheme.current !== isDarkMode;
        previousTheme.current = isDarkMode;
        document.documentElement.classList.toggle('dark', isDarkMode);
        try {
            localStorage.setItem('theme', isDarkMode ? 'dark' : 'light');
            if (changed) announceSave('Appearance', 'saved', 'Theme preference saved in this browser.');
        } catch {
            if (changed) announceSave('Appearance', 'error', 'This browser could not save your theme preference.');
        }
    }, [isDarkMode, announceSave]);

    const [currentTenantId, setCurrentTenantId] = useState<string | null>(null);
    const usesAcademicSetup = currentTenantId === seniorPlanScope.tenantId;
    const activeAcademic = useActiveAcademicSetup(usesAcademicSetup);
    const activeSetup = usesAcademicSetup && activeAcademic.active?.data ? activeAcademic.active : undefined;
    const workspaceSetupId = usesAcademicSetup ? activeAcademic.active?.metadata.id : undefined;
    const scopedWorkspace = !!workspaceSetupId && workspaceSetupId !== defaultSetupId;
    const baseWorkspaceAccount = isHostedSandbox ? sandboxIdentity &&
        `${sandboxIdentity.email}:${sandboxIdentity.isSuperAdmin ? 'admin' : 'staff'}` : 'sample';
    const workspaceAccount = baseWorkspaceAccount && workspaceStorageAccount(baseWorkspaceAccount, workspaceSetupId);
    const workspace = useBrowserWorkspace(workspaceAccount, scopedWorkspace ? createSetupWorkspace : createBrowserWorkspace, (_state, changes) => {
        if (!changes.allTeachers) return changes;
        return { ...changes, allTeachers: changes.allTeachers.map(teacher => {
            const { passwordHash: _passwordHash, ...record } = teacher;
            return record;
        }) };
    }, isHostedSandbox, scopedWorkspace ? workspaceSetupId : undefined);
    const [allTeachers, setAllTeachers] = useWorkspaceField(workspace.state, workspace.setState, 'allTeachers');
    const [allAcademicStructure, setAllAcademicStructure] = useWorkspaceField(workspace.state, workspace.setState, 'allAcademicStructure');
    const [allPhaseStructures, setAllPhaseStructures] = useWorkspaceField(workspace.state, workspace.setState, 'allPhaseStructures');
    const [allClassGroups, setAllClassGroups] = useWorkspaceField(workspace.state, workspace.setState, 'allClassGroups');
    const [allAllocations, setAllAllocations] = useWorkspaceField(workspace.state, workspace.setState, 'allAllocations');
    const [allLeaveRequests, setAllLeaveRequests] = useWorkspaceField(workspace.state, workspace.setState, 'allLeaveRequests');
    const [allObservations, setAllObservations] = useWorkspaceField(workspace.state, workspace.setState, 'allObservations');
    const [allProcurementRequests, setAllProcurementRequests] = useWorkspaceField(workspace.state, workspace.setState, 'allProcurementRequests');
    const [allParentQueries, setAllQueries] = useWorkspaceField(workspace.state, workspace.setState, 'allParentQueries');
    const [allTimeGrids, setAllTimeGrids] = useWorkspaceField(workspace.state, workspace.setState, 'allTimeGrids');
    const [allTimeConstraints, setAllTimeConstraints] = useWorkspaceField(workspace.state, workspace.setState, 'allTimeConstraints');
    const [allTimetableHistory, setAllTimetableHistory] = useWorkspaceField(workspace.state, workspace.setState, 'allTimetableHistory');
    const [allTaskBoards, setAllBoards] = useWorkspaceField(workspace.state, workspace.setState, 'allTaskBoards');
    const [allWorkflows, setAllWorkflows] = useWorkspaceField(workspace.state, workspace.setState, 'allWorkflows');
    const [allAllocationSettings, setAllAllocationSettings] = useWorkspaceField(workspace.state, workspace.setState, 'allAllocationSettings');
    const [allGeneralSettings, setAllGeneralSettings] = useWorkspaceField(workspace.state, workspace.setState, 'allGeneralSettings');
    const [allMonitoringTemplates, setAllMonitoringTemplates] = useWorkspaceField(workspace.state, workspace.setState, 'allMonitoringTemplates');
    const [allAuditLog, setAllAuditLog] = useWorkspaceField(workspace.state, workspace.setState, 'allAuditLog');
    const [allNotifications, setAllNotifications] = useWorkspaceField(workspace.state, workspace.setState, 'allNotifications');
    const [allDocuments, setAllDocuments] = useWorkspaceField(workspace.state, workspace.setState, 'allDocuments');
    const [allChangeRequests, setAllChangeRequests] = useWorkspaceField(workspace.state, workspace.setState, 'allChangeRequests');
    const [allParentQuerySlaSettings, setAllParentQuerySlaSettings] = useWorkspaceField(workspace.state, workspace.setState, 'allParentQuerySlaSettings');
    const [allLeavePolicies, setAllLeavePolicies] = useWorkspaceField(workspace.state, workspace.setState, 'allLeavePolicies');
    const [allVendors, setAllVendors] = useWorkspaceField(workspace.state, workspace.setState, 'allVendors');
    const [allBudgets, setAllBudgets] = useWorkspaceField(workspace.state, workspace.setState, 'allBudgets');
    const [allRateCards, setAllRateCards] = useWorkspaceField(workspace.state, workspace.setState, 'allRateCards');
    const [allPayrollHistory, setAllPayrollHistory] = useWorkspaceField(workspace.state, workspace.setState, 'allPayrollHistory');
    const [allWorkflowTemplates, setAllWorkflowTemplates] = useWorkspaceField(workspace.state, workspace.setState, 'allWorkflowTemplates');
    const [allVacancies, setAllVacancies] = useWorkspaceField(workspace.state, workspace.setState, 'allVacancies');
    const [allApplications, setAllApplications] = useWorkspaceField(workspace.state, workspace.setState, 'allApplications');
    const [allInterviews, setAllInterviews] = useWorkspaceField(workspace.state, workspace.setState, 'allInterviews');
    const [allCpdCourses, setAllCpdCourses] = useWorkspaceField(workspace.state, workspace.setState, 'allCpdCourses');
    const [allTeacherCpdRecords, setAllTeacherCpdRecords] = useWorkspaceField(workspace.state, workspace.setState, 'allTeacherCpdRecords');
    const [allAssets, setAllAssets] = useWorkspaceField(workspace.state, workspace.setState, 'allAssets');
    const [allAssetAssignments, setAllAssetAssignments] = useWorkspaceField(workspace.state, workspace.setState, 'allAssetAssignments');
    const [allPrograms, setAllPrograms] = useWorkspaceField(workspace.state, workspace.setState, 'allPrograms');
    const [candidates, setCandidates] = useWorkspaceField(workspace.state, workspace.setState, 'candidates');

    const [legacyAcademicYear, setCurrentAcademicYear] = useState<string>(allAcademicStructure.academicYears[0] || new Date().getFullYear().toString());
    const [selectedPhaseId, setSelectedPhaseId] = useState<string>('all');
    const [selectedCurriculum, setSelectedCurriculum] = useState<string>('all');
    const [selectedMode, setSelectedMode] = useState<string>('all');
    const [teacherListFilters, setTeacherListFilters] = useState<Record<string, any> | null>(null);
    
    const access = useAccess();
    const [sampleUser, setCurrentUser] = useState<Teacher | null>(() =>
        isHostedSandbox ? null : allTeachers.find(t => t.username === 'admin') ?? null);
    const currentUser = isHostedSandbox ? access?.teacher : sampleUser;
    const [tenants, setTenants] = useState<Tenant[]>(MOCK_TENANTS);
    const curriculumAliases = useMemo(() => Object.fromEntries((activeSetup?.data?.curricula ?? [])
        .filter(row => row.ColourKey).map(row => [row.ID, curriculumColourKey(row)])), [activeSetup?.data?.curricula]);
    const currentAcademicYear = activeSetup ? academicYearForSetup(activeSetup.metadata) : legacyAcademicYear;
    useEffect(() => {
        setSelectedPhaseId('all');
        setSelectedCurriculum('all');
        setSelectedMode('all');
    }, [activeSetup?.metadata.id]);

    const applyAcademicSetup = useCallback((setup: AcademicSetup) => {
        const tenantId = seniorPlanScope.tenantId;
        setAllAcademicStructure(previous => ({
            ...previous,
            academicYears: setup.academicYears,
            grades: setup.grades,
            modes: setup.modes,
            curricula: [...previous.curricula.filter(item => item.tenantId !== tenantId), ...setup.curricula],
            subjects: [...previous.subjects.filter(item => item.tenantId !== tenantId), ...setup.subjects],
        }));
        setAllPhaseStructures(previous => [...previous.filter(item => item.tenantId !== tenantId), ...setup.phases]);
        setAllClassGroups(previous => [...previous.filter(item => item.tenantId !== tenantId || isAcademicSetupGroup(item)), ...setup.classGroups]);
        setAllAllocationSettings(previous => [
            ...previous.filter(item => item.tenantId !== tenantId), setup.allocationSettings,
        ]);
        const capacity = new Map(setup.teacherCapacity.map(item => [item.teacherId, item]));
        setAllTeachers(previous => previous.map(teacher => {
            const limits = capacity.get(teacher.id);
            return limits ? { ...teacher, maxLearners: limits.maxLearners, maxPeriodsByMode: limits.maxPeriodsByMode } : teacher;
        }));
        setCurrentAcademicYear(previous => setup.academicYears.includes(previous) ? previous : setup.academicYears[0]);
    }, []);

    const academicSetup = useAcademicSetup(isHostedSandbox && !scopedWorkspace && !!workspaceAccount && workspace.ready, applyAcademicSetup);
    const savedSetup = academicSetup.saved?.setup;
    const sharedGroupIds = useMemo(() => new Set(seniorGroups(savedSetup ?? initialAcademicSetup.setup).map(group => group.id)), [savedSetup]);
    const sharedPlan = useSharedAllocationPlan(
        isHostedSandbox && !scopedWorkspace && academicSetup.saved !== undefined,
        sharedGroupIds,
        academicSetup.saved?.version,
        setAllAllocations,
    );

    useEffect(() => {
        if (currentUser && currentUser.tenantIds.length > 0) {
            if (!currentTenantId || !currentUser.tenantIds.includes(currentTenantId)) {
                setCurrentTenantId(currentUser.tenantIds[0]);
            }
        }
    }, [currentUser, currentTenantId]);

    // Tenant-specific and Year-specific data derived from global state (simulating RLS + Year filter)
    const tenantData = useMemo(() => {
        if (!currentTenantId) {
            return {
                teachers: [], academicStructure: { ...MOCK_ACADEMIC_STRUCTURE, curricula: [], subjects: [], positions: [] },
                phaseStructures: [], classGroups: [], allocations: [], leaveRequests: [], observations: [],
                procurementRequests: [], parentQueries: [], timeGrids: [], timeConstraints: [],
                timetableHistory: [], taskBoards: [], workflows: [], allocationSettings: DEFAULT_ALLOCATION_SETTINGS[0],
                generalSettings: DEFAULT_GENERAL_SETTINGS[0], monitoringTemplates: [], auditLog: [], notifications: [],
                documents: [], changeRequests: [], parentQuerySlaSettings: [], leavePolicies: [], vendors: [],
                budgets: [], rateCards: [], payrollHistory: [], workflowTemplates: [], vacancies: [],
                applications: [], interviews: [], cpdCourses: [], teacherCpdRecords: [], assets: [], assetAssignments: [], programs: []
            };
        }

        const teachers = allTeachers.filter(t => t.tenantIds.includes(currentTenantId));
        const academicStructure = {
            ...allAcademicStructure,
            curricula: allAcademicStructure.curricula.filter(c => c.tenantId === currentTenantId),
            subjects: allAcademicStructure.subjects.filter(s => s.tenantId === currentTenantId),
            positions: allAcademicStructure.positions.filter(p => p.tenantId === currentTenantId),
        };
        const phaseStructures = allPhaseStructures.filter(p => p.tenantId === currentTenantId);
        const timeGrids = allTimeGrids.filter(p => p.tenantId === currentTenantId);
        const taskBoards = allTaskBoards.filter(p => p.tenantId === currentTenantId);
        const workflows = allWorkflows.filter(p => p.tenantId === currentTenantId);
        const allocationSettings = allAllocationSettings.find(p => p.tenantId === currentTenantId) || DEFAULT_ALLOCATION_SETTINGS[0];
        const generalSettings = allGeneralSettings.find(p => p.tenantId === currentTenantId) || DEFAULT_GENERAL_SETTINGS[0];
        const monitoringTemplates = allMonitoringTemplates.filter(p => p.tenantId === currentTenantId);
        const auditLog = allAuditLog.filter(p => p.tenantId === currentTenantId);
        const notifications = allNotifications.filter(p => p.tenantId === currentTenantId);
        const documents = allDocuments.filter(p => p.tenantId === currentTenantId);
        const changeRequests = allChangeRequests.filter(p => p.tenantId === currentTenantId);
        const parentQuerySlaSettings = allParentQuerySlaSettings.filter(p => p.tenantId === currentTenantId);
        const leavePolicies = allLeavePolicies.filter(p => p.tenantId === currentTenantId);
        const vendors = allVendors.filter(p => p.tenantId === currentTenantId);
        const rateCards = allRateCards.filter(p => p.tenantId === currentTenantId);
        const payrollHistory = allPayrollHistory.filter(p => p.tenantId === currentTenantId);
        const workflowTemplates = allWorkflowTemplates.filter(p => p.tenantId === currentTenantId);
        const applications = allApplications.filter(p => p.tenantId === currentTenantId);
        const interviews = allInterviews.filter(p => p.tenantId === currentTenantId);
        const cpdCourses = allCpdCourses.filter(c => c.tenantId === currentTenantId);
        const teacherCpdRecords = allTeacherCpdRecords.filter(r => r.tenantId === currentTenantId);
        const assets = allAssets.filter(a => a.tenantId === currentTenantId);
        const assetAssignments = allAssetAssignments.filter(a => a.tenantId === currentTenantId);
        const programs = allPrograms.filter(p => p.tenantId === currentTenantId);
        
        // Year-specific filtering
        const budgets = allBudgets.filter(p => p.tenantId === currentTenantId && p.academicYear === currentAcademicYear);
        const vacancies = allVacancies.filter(p => p.tenantId === currentTenantId && p.academicYear === currentAcademicYear);
        const classGroups = allClassGroups.filter(p => p.tenantId === currentTenantId && p.academicYear === currentAcademicYear);
        const validClassGroupIds = new Set(classGroups.map(cg => cg.id));
        const allocations = allAllocations.filter(p => p.tenantId === currentTenantId && validClassGroupIds.has(p.classGroupId));
        const leaveRequests = allLeaveRequests.filter(p => p.tenantId === currentTenantId && p.academicYear === currentAcademicYear);
        const observations = allObservations.filter(p => p.tenantId === currentTenantId && p.academicYear === currentAcademicYear);
        const procurementRequests = allProcurementRequests.filter(p => p.tenantId === currentTenantId && p.academicYear === currentAcademicYear);
        const parentQueries = allParentQueries.filter(p => p.tenantId === currentTenantId && p.academicYear === currentAcademicYear);
        const timeConstraints = allTimeConstraints.filter(p => p.tenantId === currentTenantId && p.academicYear === currentAcademicYear);
        const timetableHistory = allTimetableHistory.filter(p => p.tenantId === currentTenantId && p.academicYear === currentAcademicYear);


        return { teachers, academicStructure, phaseStructures, classGroups, allocations, leaveRequests, observations, procurementRequests, parentQueries, timeGrids, timeConstraints, timetableHistory, taskBoards, workflows, allocationSettings, generalSettings, monitoringTemplates, auditLog, notifications, documents, changeRequests, parentQuerySlaSettings, leavePolicies, vendors, budgets, rateCards, payrollHistory, workflowTemplates, vacancies, applications, interviews, cpdCourses, teacherCpdRecords, assets, assetAssignments, programs };
        
    }, [currentTenantId, currentAcademicYear, allTeachers, allAcademicStructure, allPhaseStructures, allClassGroups, allAllocations, allLeaveRequests, allObservations, allProcurementRequests, allParentQueries, allTimeGrids, allTimeConstraints, allTimetableHistory, allTaskBoards, allWorkflows, allAllocationSettings, allGeneralSettings, allMonitoringTemplates, allAuditLog, allNotifications, allDocuments, allChangeRequests, allParentQuerySlaSettings, allLeavePolicies, allVendors, allBudgets, allRateCards, allPayrollHistory, allWorkflowTemplates, allVacancies, allApplications, allInterviews, allCpdCourses, allTeacherCpdRecords, allAssets, allAssetAssignments, allPrograms]);

    const activePortalData = useMemo(() => activeSetup && currentTenantId
        ? academicPortalData(activeSetup, currentTenantId, tenantData.teachers, tenantData.academicStructure, allClassGroups)
        : undefined, [activeSetup, currentTenantId, tenantData.teachers, tenantData.academicStructure, allClassGroups]);
    const portalData = activePortalData ? { ...tenantData, ...activePortalData } : tenantData;
    const { teachers, academicStructure, phaseStructures, classGroups, allocations, leaveRequests, observations, procurementRequests, parentQueries, timeGrids, timeConstraints, timetableHistory, taskBoards, workflows, allocationSettings, generalSettings, monitoringTemplates, auditLog, notifications, documents, changeRequests, parentQuerySlaSettings, leavePolicies, vendors, budgets, rateCards, payrollHistory, workflowTemplates, vacancies, applications, interviews, cpdCourses, teacherCpdRecords, assets, assetAssignments, programs } = portalData;
    
    const pilotGroups = useMemo(() => allClassGroups.filter(group => group.tenantId === currentTenantId), [allClassGroups, currentTenantId]);
    const setupDraft = useMemo(() => academicSetupDraft(tenantData.academicStructure, tenantData.phaseStructures, pilotGroups, allocationSettings, tenantData.teachers),
        [tenantData.academicStructure, tenantData.phaseStructures, pilotGroups, allocationSettings, tenantData.teachers]);
    const setupDraftKey = JSON.stringify(setupDraft);
    const unsavedSharedSetup = Boolean(savedSetup && currentTenantId === seniorPlanScope.tenantId &&
        setupDraftKey !== JSON.stringify(savedSetup) && setupDraftKey !== academicSetup.lastSavedDraft.current);
    const lastSetupAttempt = useRef('');
    const canAutosaveShared = isHostedSandbox && !scopedWorkspace && sandboxIdentity?.isSuperAdmin === true;

    useEffect(() => {
        if (!unsavedSharedSetup) lastSetupAttempt.current = '';
        if (!canAutosaveShared || !unsavedSharedSetup || academicSetup.busy || sharedPlan.status === 'saving') return;
        const attempt = `${academicSetup.saved?.version}:${setupDraftKey}`;
        if (lastSetupAttempt.current === attempt) return;
        const timer = window.setTimeout(() => {
            lastSetupAttempt.current = attempt;
            void academicSetup.save(setupDraft);
        }, 300);
        return () => window.clearTimeout(timer);
    }, [canAutosaveShared, unsavedSharedSetup, academicSetup.busy, academicSetup.saved?.version,
        academicSetup.error, academicSetup.save, setupDraft, setupDraftKey, sharedPlan.status]);

    useEffect(() => {
        if (!canAutosaveShared || unsavedSharedSetup || academicSetup.busy || !sharedPlan.dirty ||
            sharedPlan.status !== 'ready' || sharedPlan.error) return;
        const timer = window.setTimeout(() => {
            void sharedPlan.save(allAllocations.filter(item => sharedGroupIds.has(item.classGroupId)));
        }, 300);
        return () => window.clearTimeout(timer);
    }, [canAutosaveShared, unsavedSharedSetup, academicSetup.busy, sharedPlan.dirty, sharedPlan.status, sharedPlan.error,
        sharedPlan.save, allAllocations, sharedGroupIds]);

    useEffect(() => {
        if (!canAutosaveShared || (!unsavedSharedSetup && !sharedPlan.dirty)) return;
        const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [canAutosaveShared, unsavedSharedSetup, sharedPlan.dirty]);

    const permissions = useMemo(() => {
        const userPermissions = sandboxIdentity?.isSuperAdmin ? ALL_PERMISSIONS : currentUser ? getUserPermissions(currentUser, tenantData.academicStructure.positions) : [];
        const verifiedPermissions = canManageSandbox ? userPermissions : userPermissions.filter(permission => permission !== 'view:settings' &&
            !permission.startsWith('edit:settings-') && permission !== 'action:reset-app' &&
            permission !== 'edit:allocations' && permission !== 'auto:allocations' && permission !== 'reset:allocations');
        if (activeSetup?.phaseHead && !verifiedPermissions.includes('view:allocations')) verifiedPermissions.push('view:allocations');
        return canViewLearnerAnalytics ? [...verifiedPermissions, 'view:learner-analytics' as const] : verifiedPermissions;
    }, [currentUser, sandboxIdentity?.isSuperAdmin, tenantData.academicStructure.positions, canManageSandbox, canViewLearnerAnalytics, activeSetup?.phaseHead]);
    
    useEffect(() => {
        if (isHostedSandbox || scopedWorkspace || !workspace.ready || !currentUser || !currentTenantId) return;

        // Seed the sample notification once per school.
        const mockInitialNotifications: Notification[] = [
            generateNotification(currentUser.id, 'newParentQuery', { parentName: 'Alice Johnson', studentName: 'Bob' }, currentTenantId),
        ].map(n => ({ ...n, id: `sample-parent-query-${currentTenantId}`, read: false }));
        setAllNotifications(prev => prev.some(n => n.id === mockInitialNotifications[0].id) ? prev : [...prev, ...mockInitialNotifications]);
        
    }, [workspace.ready, scopedWorkspace, currentUser, currentTenantId, setAllNotifications]);


    const sendNotification = useCallback(async (userId: string, type: Notification['type'], data: any) => {
        if (!currentUser || !currentTenantId) return;
        const newNotifData = generateNotification(userId, type, data, currentTenantId);
        
        // --- MOCK LOGIC ---
        // In a real-time app, this insert would trigger the Supabase subscription for the target user.
        // For this demo, if the notification is for the current user, we'll add it directly.
        if (userId === currentUser.id) {
             setAllNotifications(prev => [newNotifData, ...prev]);
        }
        console.log(`Mock DB Insert: Notification for ${userId} in tenant ${currentTenantId}`, newNotifData);
    }, [currentUser, currentTenantId, setAllNotifications]);
    
    const updateNotification = useCallback(async (notificationIds: string[], readStatus: boolean) => {
        setAllNotifications(prev =>
          prev.map(n => (notificationIds.includes(n.id) ? { ...n, read: readStatus } : n))
        );
        console.log(`Mock DB Update: Set notifications ${notificationIds.join(', ')} to read=${readStatus}`);
    }, [setAllNotifications]);

    const workloads = useMemo(() => calculateTeacherWorkloads(teachers, allocations, classGroups, academicStructure.subjects),
        [teachers, allocations, classGroups, academicStructure.subjects]);
    const isSeniorWorkspace = isHostedSandbox && currentTenantId === seniorPlanScope.tenantId &&
        currentAcademicYear === seniorPlanScope.academicYear;
    const savedClassGroups = useMemo(() => savedSetup?.classGroups.filter(group => group.academicYear === currentAcademicYear),
        [savedSetup, currentAcademicYear]);
    const savedSeniorGroups = useMemo(() => savedSetup ? seniorGroups(savedSetup) : [], [savedSetup]);
    const savedTeachers = useMemo(() => {
        if (!isSeniorWorkspace || !savedSetup) return teachers;
        const capacities = new Map<string, AcademicSetup['teacherCapacity'][number]>(
            savedSetup.teacherCapacity.map(capacity => [capacity.teacherId, capacity]),
        );
        return teachers.map(teacher => {
            const capacity = capacities.get(teacher.id);
            return capacity ? { ...teacher, maxLearners: capacity.maxLearners, maxPeriodsByMode: capacity.maxPeriodsByMode } : teacher;
        });
    }, [isSeniorWorkspace, savedSetup, teachers]);
    const publishedPlan = isSeniorWorkspace && sharedPlan.plan?.settingsVersion === academicSetup.saved?.version ? sharedPlan.plan : undefined;
    const publishedAllocations = useMemo(() => publishedPlan ? [
        ...allocations.filter(allocation => !sharedGroupIds.has(allocation.classGroupId)),
        ...publishedPlan.allocations,
    ] : allocations, [allocations, sharedGroupIds, publishedPlan]);
    const publishedClassGroups = publishedPlan && savedClassGroups ? savedClassGroups : classGroups;
    const publishedSubjects = publishedPlan && savedSetup ? savedSetup.subjects : academicStructure.subjects;
    const publishedPhases = publishedPlan && savedSetup ? savedSetup.phases : phaseStructures;
    const publishedWorkloads = useMemo(() => publishedPlan ?
        calculateTeacherWorkloads(savedTeachers, publishedAllocations, publishedClassGroups, publishedSubjects) : workloads,
        [publishedPlan, publishedAllocations, publishedClassGroups, publishedSubjects, savedTeachers, workloads]);

    const logAction = useCallback((action: string, details: any) => {
        if (!currentUser || !currentTenantId) return;
        const newLog: AuditLog = {
            id: `log-${Date.now()}`,
            timestamp: new Date().toISOString(),
            userId: currentUser.id,
            userName: currentUser.fullName,
            action,
            details: typeof details === 'string' ? details : formatLogDetails(action, details),
            tenantId: currentTenantId,
        };
        setAllAuditLog(prev => [newLog, ...prev]);
    }, [currentUser, currentTenantId]);
    
    const resetStateToDefault = async () => {
        if (!workspaceAccount) return;
        try {
            await clearBrowserWorkspace(workspaceAccount);
            if (!scopedWorkspace) {
                localStorage.removeItem('smt.sample-allocation-plan.v1');
                if (!isHostedSandbox) localStorage.removeItem('smt.setup-2027.v1');
            }
            try { sessionStorage.setItem('smt.workspace-reset-completed', 'yes'); } catch { /* The reset is already complete. */ }
            window.location.reload();
        } catch {
            announceSave('Workspace reset', 'error', 'This browser could not reset the saved workspace.');
        }
    };

    const handleSetAllocationSettings = (next: AllocationSettings) => {
        if (!currentTenantId) return;
        setAllAllocationSettings(previous => [...previous.filter(item => item.tenantId !== currentTenantId),
            { ...next, tenantId: currentTenantId }]);
    };

    const handleSetGeneralSettings = (update: React.SetStateAction<GeneralSettings>) => {
        if (!currentTenantId) return;
        setAllGeneralSettings(previous => {
            const current = previous.find(item => item.tenantId === currentTenantId) ?? DEFAULT_GENERAL_SETTINGS[0];
            const next = typeof update === 'function' ? update(current) : update;
            return [...previous.filter(item => item.tenantId !== currentTenantId), { ...next, tenantId: currentTenantId }];
        });
    };

    const showOverloadedTeachers = (teacherIds: string[]) => {
        setTeacherListFilters({ workload: 'overloaded', teacherIds });
        setActivePage('academic-team');
    };

    if (!workspace.ready || !currentUser || !currentTenantId) {
        // In a real app, this would be a login screen or a tenant selection screen.
        return <div className="flex items-center justify-center h-screen">Loading user data or select a school...</div>;
    }

    const renderSettings = () => {
        if (!hasPermission(permissions, 'view:settings')) return <p role="status">Settings require Super Admin access.</p>;
        return <Settings workspaceSetupId={workspaceSetupId} teacherRequest={teacherRequest} openGrowthRequest={usesAcademicSetup ? openGrowthRequest : 0}
            onOpenPlanningAllocations={activeSetup?.data && hasPermission(permissions, 'view:allocations') ? () => setActivePage('allocations') : undefined}
            learnerProjections={usesAcademicSetup && activeAcademic.active && <Suspense fallback={<LoadingFallback />}><LearnerProjections openGrowthRequest={openGrowthRequest} key={activeAcademic.active.metadata.id} setup={activeAcademic.active} onSave={activeAcademic.saveProjection} onApplyGrowth={activeAcademic.applyGrowth} /></Suspense>} initialSetupYear={settingsEntryYear} onSetupYearChange={year => { if (year === '2026' || year === '2027') setSettingsEntryYear(year); }} onOpenAllocations={isSeniorWorkspace ? () => setActivePage('allocations') : undefined} key={currentTenantId} sharedSetup={isHostedSandbox && currentTenantId === seniorPlanScope.tenantId ? academicSetup : undefined}
                    setupDraft={setupDraft} unsavedSharedSetup={unsavedSharedSetup} teachers={settingsEntryYear === '2026' ? tenantData.teachers : teachers} setTeachers={setAllTeachers} academicStructure={settingsEntryYear === '2026' ? tenantData.academicStructure : academicStructure} setAcademicStructure={setAllAcademicStructure} phaseStructures={settingsEntryYear === '2026' ? tenantData.phaseStructures : phaseStructures} setPhaseStructures={setAllPhaseStructures} classGroups={classGroups} setClassGroups={setAllClassGroups} allocationSettings={allocationSettings} setAllocationSettings={handleSetAllocationSettings} generalSettings={generalSettings} setGeneralSettings={handleSetGeneralSettings} currentUser={currentUser} onResetState={resetStateToDefault} currentAcademicYear={currentAcademicYear} permissions={permissions} auditLog={auditLog} logAction={logAction} allocations={allocations} workloads={workloads} vacancies={vacancies} setVacancies={setAllVacancies} budgets={budgets} currentTenantId={currentTenantId} cpdCourses={cpdCourses} setCpdCourses={setAllCpdCourses} teacherCpdRecords={teacherCpdRecords} programs={programs} setAllPrograms={setAllPrograms} />;
    };

    const setTimetableGroups: typeof setAllClassGroups = update => {
        if (!activePortalData) {
            setAllClassGroups(update);
            return;
        }
        const ids = new Set(classGroups.map(group => group.id));
        const updated = typeof update === 'function' ? update(classGroups) : update;
        setAllClassGroups(previous => [...previous.filter(group => !ids.has(group.id)), ...updated]);
    };

    const operationalStaff = activeSetup
        ? [currentUser, ...teachers.filter(teacher => teacher.id !== currentUser.id)]
        : allTeachers;

    const renderPage = () => {
        switch (activePage) {
            case 'dashboard':
                if (isSeniorWorkspace && !publishedPlan) {
                    const error = academicSetup.error || sharedPlan.error;
                    return <section className="max-w-xl rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
                        <h2 className="font-semibold">Senior Phase dashboard</h2>
                        <p className="mt-2 text-sm" role={error ? 'alert' : 'status'}>{error || 'Opening the saved allocation plan…'}</p>
                        {error && <button type="button" className="mt-3 rounded-md border px-3 py-2 text-sm" onClick={() => {
                            if (academicSetup.error || !academicSetup.saved) void academicSetup.load();
                            else if (sharedPlan.error.startsWith('Academic Settings changed.')) window.location.reload();
                            else void sharedPlan.load();
                        }}>Try again</button>}
                    </section>;
                }
                return <Dashboard curricula={academicStructure.curricula} publishedPlan={publishedPlan} onOpenAllocations={() => setActivePage('allocations')} canEditAllocations={hasPermission(permissions, 'edit:allocations')} teachers={savedTeachers} workloads={publishedWorkloads} phaseStructures={publishedPhases} allocations={publishedAllocations} classGroups={publishedClassGroups} onShowOverloaded={hasPermission(permissions, 'view:academic-team') ? showOverloadedTeachers : undefined} selectedPhaseId={selectedPhaseId} selectedCurriculum={selectedCurriculum} selectedMode={selectedMode} cpdCourses={cpdCourses} teacherCpdRecords={teacherCpdRecords}/>;
            case 'academic-team':
                // FIX: Pass currentTenantId to AcademicTeam component
                // FIX: Pass the 'setAssets' prop down to the AcademicTeam component to resolve a downstream missing prop error.
                return <AcademicTeam teachers={teachers} setTeachers={setAllTeachers} academicStructure={academicStructure} phaseStructures={phaseStructures} workloads={workloads} allocations={allocations} classGroups={classGroups} leaveRequests={leaveRequests} observations={observations} monitoringTemplates={monitoringTemplates} timeGrids={timeGrids} timetableHistory={timetableHistory} permissions={permissions} currentUser={currentUser} logAction={logAction} initialFilters={teacherListFilters} onClearInitialFilters={() => setTeacherListFilters(null)} documents={documents} setDocuments={setAllDocuments} changeRequests={changeRequests} setChangeRequests={setAllChangeRequests} auditLog={auditLog} currentTenantId={currentTenantId} cpdCourses={cpdCourses} teacherCpdRecords={teacherCpdRecords} setTeacherCpdRecords={setAllTeacherCpdRecords} assets={assets} setAssets={setAllAssets} assetAssignments={assetAssignments} setAssetAssignments={setAllAssetAssignments} />;
            case 'allocations':
                if (activeSetup?.data) return <>
                    {isHostedSandbox && canManageSandbox && <button className="mb-3 rounded-lg border px-3 py-2 text-sm font-semibold"
                        onClick={() => setShowAllPhases(value => !value)}>{showAllPhases ? 'Back to SMT reviews' : 'All phases and planning tools'}</button>}
                    {isHostedSandbox && !(canManageSandbox && showAllPhases) ?
                    <PhaseWorkspace key={activeSetup.metadata.id} id={activeSetup.metadata.id} /> :
                    <AcademicAllocationMatrix key={activeSetup.metadata.id}
                    setup={{ ...activeSetup, data: activeSetup.data }} canEdit={canManageSandbox && hasPermission(permissions, 'edit:allocations')}
                    canAutoAllocate={hasPermission(permissions, 'auto:allocations')}
                    onOpenTeachers={usesAcademicSetup && canManageSandbox && hasPermission(permissions, 'view:settings') && hasPermission(permissions, 'edit:settings-base') ? () => {
                        setSettingsEntryYear('2027');
                        setSettingsVisited(true);
                        setOpenGrowthRequest(0);
                        setTeacherRequest(value => value + 1);
                        setActivePage('settings');
                    } : undefined}
                    onOpenProjections={usesAcademicSetup && hasPermission(permissions, 'view:settings') ? () => {
                        setSettingsEntryYear('2027');
                        setSettingsVisited(true);
                        setTeacherRequest(0);
                        setOpenGrowthRequest(value => value + 1);
                        setActivePage('settings');
                    } : undefined}
                    onSave={activeAcademic.saveAllocations} onSaveProjection={activeAcademic.saveProjection}
                    workloadReport={<AllocationTeacherDashboard teachers={teachers} setTeachers={setAllTeachers} workloads={workloads}
                        subjects={academicStructure.subjects} academicStructure={academicStructure} phaseStructures={phaseStructures}
                        allocations={allocations} classGroups={classGroups} generalSettings={generalSettings}
                        timeGrids={timeGrids} timetableHistory={timetableHistory} />} />}
                </>;
                // FIX: Pass currentTenantId to Allocations component
                return <Allocations key={`${currentTenantId}:${currentAcademicYear}`} sharedGroupIds={sharedGroupIds} sharedPlan={sharedPlan}
                    published={{ classGroups: savedSeniorGroups, subjects: publishedSubjects, teachers: savedTeachers, workloads: publishedWorkloads }}
                    onOpenSettings={hasPermission(permissions, 'view:settings') ? () => {
                        setSettingsVisited(true);
                        setSettingsEntryYear('2027');
                        setActivePage('settings');
                    } : undefined} settingsVersion={academicSetup.saved?.version} settingsError={academicSetup.error} unsavedSharedSetup={unsavedSharedSetup} currentAcademicYear={currentAcademicYear} teachers={teachers} setTeachers={setAllTeachers} classGroups={classGroups} allocations={allocations} academicStructure={academicStructure} phaseStructures={phaseStructures} setAllocations={setAllAllocations} teacherWorkloads={workloads} allocationSettings={allocationSettings} generalSettings={generalSettings} timeGrids={timeGrids} timetableHistory={timetableHistory} permissions={permissions} currentTenantId={currentTenantId}/>;
            case 'timetable':
                // FIX: Pass currentTenantId to Timetable component
                return <Timetable timeGrids={timeGrids} setTimeGrids={setAllTimeGrids} timeConstraints={timeConstraints} setTimeConstraints={setAllTimeConstraints} timetableHistory={timetableHistory} setTimetableHistory={setAllTimetableHistory} teachers={teachers} classGroups={classGroups} setClassGroups={setTimetableGroups} allocations={allocations} academicStructure={academicStructure} currentAcademicYear={currentAcademicYear} permissions={permissions} logAction={logAction} currentTenantId={currentTenantId} />;
            case 'tasks':
                // FIX: Pass currentTenantId to Tasks component
                return <Tasks boards={taskBoards} setBoards={setAllBoards} allTeachers={operationalStaff} currentUser={currentUser} permissions={permissions} workflowTemplates={workflowTemplates} setWorkflowTemplates={setAllWorkflowTemplates} parentQueries={parentQueries} procurementRequests={procurementRequests} observations={observations} currentTenantId={currentTenantId} />;
            case 'workflow':
                 // FIX: Pass currentTenantId to Workflow component
                 return <Workflow workflows={workflows} setWorkflows={setAllWorkflows} allTeachers={operationalStaff} taskBoards={taskBoards} permissions={permissions} currentTenantId={currentTenantId} />;
            case 'payroll':
                 // FIX: Pass currentTenantId to Payroll component
                 return <Payroll teachers={teachers} permissions={permissions} logAction={logAction} workloads={workloads} rateCards={rateCards} payrollHistory={payrollHistory} setPayrollHistory={setAllPayrollHistory} currentUser={currentUser} currentTenantId={currentTenantId} />;
            case 'leave':
                // FIX: Pass currentTenantId to Leave component
                return <Leave teachers={teachers} setTeachers={setAllTeachers} leaveRequests={leaveRequests} setLeaveRequests={setAllLeaveRequests} currentAcademicYear={currentAcademicYear} permissions={permissions} logAction={logAction} sendNotification={sendNotification} leavePolicies={leavePolicies} allocations={allocations} timetableHistory={timetableHistory} timeGrids={timeGrids} academicStructure={academicStructure} workloads={workloads} classGroups={classGroups} currentTenantId={currentTenantId} />;
            case 'observations':
                // FIX: Pass currentTenantId to Monitoring component
                return <Monitoring teachers={teachers} observations={observations} setObservations={setAllObservations} academicStructure={academicStructure} phaseStructures={phaseStructures} monitoringTemplates={monitoringTemplates} setMonitoringTemplates={setAllMonitoringTemplates} currentAcademicYear={currentAcademicYear} permissions={permissions} classGroups={classGroups} allocations={allocations} logAction={logAction} currentUser={currentUser} currentTenantId={currentTenantId} />;
            case 'procurement':
                // FIX: Pass currentTenantId to Procurement component
                return <Procurement teachers={teachers} procurementRequests={procurementRequests} setProcurementRequests={setAllProcurementRequests} currentAcademicYear={currentAcademicYear} permissions={permissions} logAction={logAction} currentUser={currentUser} vendors={vendors} setVendors={setAllVendors} budgets={budgets} setBudgets={setAllBudgets} academicStructure={academicStructure} currentTenantId={currentTenantId} />;
            case 'assets':
                return <Assets assets={assets} setAssets={setAllAssets} assetAssignments={assetAssignments} setAssetAssignments={setAllAssetAssignments} teachers={teachers} permissions={permissions} logAction={logAction} currentUser={currentUser} currentTenantId={currentTenantId} />;
            case 'parents':
                // FIX: Pass currentTenantId to Parents component
                return <Parents teachers={teachers} queries={parentQueries} setQueries={setAllQueries} currentAcademicYear={currentAcademicYear} permissions={permissions} logAction={logAction} sendNotification={sendNotification} slaSettings={parentQuerySlaSettings} currentUser={currentUser} currentTenantId={currentTenantId} />;
            case 'analytics':
                 return <Analytics teachers={teachers} workloads={workloads} observations={observations} payrollHistory={payrollHistory} applications={applications} candidates={candidates} />;
            case 'learner-analytics':
                if (!canViewLearnerAnalytics) {
                    return <p role="status">{'Ask Super Admin for learner analytics access.'}</p>;
                }
                return <LearnerAnalytics canManage={sandboxIdentity?.isSuperAdmin === true} />;
            case 'settings':
                return null;
            case 'recruitment':
                 // FIX: Pass currentTenantId to Recruitment component
                 return <Recruitment vacancies={vacancies} setVacancies={setAllVacancies} candidates={candidates} applications={applications} setApplications={setAllApplications} interviews={interviews} academicStructure={academicStructure} teachers={teachers} setTeachers={setAllTeachers} permissions={permissions} logAction={logAction} currentTenantId={currentTenantId} />;
            default:
                return <div>Page not found</div>;
        }
    };
    
    // Simple authentication check
    if (!currentUser) {
        // In a real app, you would have a router and a login page.
        // For this demo, we'll show a simple unauthorized message if the 'admin' user isn't found.
        return <div className="p-4">Could not log in. Please check initial data.</div>
    }
    
    if (!isHostedSandbox && !(activeSetup?.phaseHead && activePage === 'allocations') && currentUser.positionId !== 'pos-super-admin' && activePage !== 'dashboard' && activePage !== 'learner-analytics') {
        const workload = workloads.get(currentUser.id);
        const userLeave = leaveRequests.filter(lr => lr.teacherId === currentUser.id);
        const userObservations = observations.filter(o => o.teacherId === currentUser.id);
        const userQueries = parentQueries.filter(q => q.currentAssigneeId === currentUser.id);
        
        return <AcademicColoursProvider key={currentTenantId} tenant={currentTenantId} curriculumAliases={curriculumAliases}><TeacherDashboard
            currentUser={currentUser} 
            onLogout={() => setCurrentUser(null)}
            workload={workload}
            timetableHistory={timetableHistory}
            timeGrids={timeGrids}
            academicStructure={{...academicStructure, monitoringTemplates: monitoringTemplates}}
            leaveRequests={userLeave}
            observations={userObservations}
            parentQueries={userQueries}
            classGroups={classGroups}
            allocations={allocations}
        /></AcademicColoursProvider>
    }

    return (
        <AcademicColoursProvider key={currentTenantId} tenant={currentTenantId} curriculumAliases={curriculumAliases}>
        <Layout
            activePage={activePage}
            workspaceSave={workspaceAccount ? {
                status: workspace.status, error: workspace.error, cloud: isHostedSandbox,
                conflicts: workspace.conflicts, resolveConflict: workspace.resolveConflict,
            } : undefined}
            sharedSchool={currentTenantId === seniorPlanScope.tenantId && isHostedSandbox}
            setActivePage={page => {
                if (page === 'settings' && activePage !== 'settings') {
                    setSettingsVisited(true);
                    setSettingsEntryYear('2027');
                }
                if (page === 'learner-analytics') { window.location.assign(learnerAnalyticsPage); return; }
                if (activePage === 'learner-analytics') window.history.pushState(null, '', '/');
                setActivePage(page);
            }}
            currentUser={currentUser}
            sandboxProfile={isHostedSandbox ? {
                name: sandboxIdentity?.email ?? 'Sandbox user',
                role: sandboxIdentity ? (sandboxIdentity.isSuperAdmin ? 'Super Admin' : activeSetup?.phaseHead ? 'Phase Head' : 'Staff') : undefined,
            } : undefined}
            setTeachers={setAllTeachers}
            isDarkMode={isDarkMode}
            setIsDarkMode={setIsDarkMode}
            academicStructure={academicStructure}
            phaseStructures={phaseStructures}
            currentAcademicYear={currentAcademicYear}
            activeSetupName={activeSetup?.metadata.name}
            setCurrentAcademicYear={setCurrentAcademicYear}
            permissions={permissions}
            notifications={notifications}
            onUpdateNotifications={updateNotification}
            selectedPhaseId={selectedPhaseId}
            setSelectedPhaseId={setSelectedPhaseId}
            selectedCurriculum={selectedCurriculum}
            setSelectedCurriculum={setSelectedCurriculum}
            selectedMode={selectedMode}
            setSelectedMode={setSelectedMode}
            tenants={tenants}
            currentTenantId={currentTenantId}
            setCurrentTenantId={tenantId => {
                setCurrentTenantId(tenantId);
                setSelectedPhaseId('all');
                setSelectedCurriculum('all');
                setSelectedMode('all');
            }}
        >
            <Suspense fallback={<LoadingFallback />}>
                {activePage !== 'settings' && (isHostedSandbox && currentTenantId === seniorPlanScope.tenantId && !activeAcademic.active
                    ? <p role={activeAcademic.error ? 'alert' : 'status'}>{activeAcademic.error || 'Opening the active academic setup…'}</p>
                    : <React.Fragment key={workspaceSetupId ?? 'default'}>{renderPage()}</React.Fragment>)}
                {(settingsVisited || activePage === 'settings') && <div hidden={activePage !== 'settings'}>{renderSettings()}</div>}
            </Suspense>
        </Layout>
        </AcademicColoursProvider>
    );
};

export default App;