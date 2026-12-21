import type { TeacherAllocation } from '../types';

export const sharedPlanPath = '/api/allocations/senior-phase';
export const seniorPlanScope = { tenantId: 'tenant-1', academicYear: '2026', phaseId: 'phase-1' };
export const seniorPlanGroupIds = new Set<string>(['group-demo-8a', 'group-demo-9a']);

export interface SharedAllocationPlan {
    version: number;
    allocations: TeacherAllocation[];
    savedAt: string | null;
}
