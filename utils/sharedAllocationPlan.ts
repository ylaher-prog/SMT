import type { TeacherAllocation } from '../types';

export const sharedPlanPath = '/api/allocations/senior-phase';
export const seniorPlanScope = { tenantId: 'tenant-1', academicYear: '2026', phaseId: 'phase-1' };

export interface SharedAllocationPlan {
    version: number;
    settingsVersion: number;
    allocations: TeacherAllocation[];
    savedAt: string | null;
}
