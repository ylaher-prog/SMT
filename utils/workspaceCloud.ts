import { defaultSetupId } from './setupCatalogue';

export function workspaceStorageAccount(account: string, setupId?: string) {
    return setupId && setupId !== defaultSetupId ? JSON.stringify([account, setupId]) : account;
}

export const workspaceCloudPath = '/api/workspace';
export const cloudWorkspaceLimit = 24 * 1024 * 1024;

export const workspaceSections = [
    'allTeachers', 'allAcademicStructure', 'allPhaseStructures', 'allClassGroups', 'allAllocations',
    'allLeaveRequests', 'allObservations', 'allProcurementRequests', 'allParentQueries',
    'allTimeGrids', 'allTimeConstraints', 'allTimetableHistory', 'allTaskBoards', 'allWorkflows',
    'allAllocationSettings', 'allGeneralSettings', 'allMonitoringTemplates', 'allAuditLog',
    'allNotifications', 'allDocuments', 'allChangeRequests', 'allParentQuerySlaSettings',
    'allLeavePolicies', 'allVendors', 'allBudgets', 'allRateCards', 'allPayrollHistory',
    'allWorkflowTemplates', 'allVacancies', 'allApplications', 'allInterviews', 'allCpdCourses',
    'allTeacherCpdRecords', 'allAssets', 'allAssetAssignments', 'allPrograms', 'candidates',
] as const;

export type WorkspaceSection = typeof workspaceSections[number];
export type CloudSections = Partial<Record<WorkspaceSection, { version: number; content: string }>>;
export type CloudVersions = Partial<Record<WorkspaceSection, number>>;
