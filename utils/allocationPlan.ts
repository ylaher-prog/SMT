import { MOCK_ALLOCATIONS, MOCK_CLASS_GROUPS, MOCK_TEACHERS } from '../constants';
import { AllocationRole, type TeacherAllocation } from '../types';

const storageKey = 'smt.sample-allocation-plan.v1';
const sampleGroups = new Map(MOCK_CLASS_GROUPS.map(group => [group.id, group]));
const sampleTeachers = new Map(MOCK_TEACHERS.map(teacher => [teacher.id, teacher]));

export function isSampleAllocation(value: unknown): value is TeacherAllocation {
    if (!value || typeof value !== 'object') return false;
    const allocation = value as Partial<TeacherAllocation>;
    const group = sampleGroups.get(allocation.classGroupId ?? '');
    const teacher = sampleTeachers.get(allocation.teacherId ?? '');
    return typeof allocation.id === 'string' &&
        Boolean(group && teacher && group.tenantId === allocation.tenantId &&
            teacher.tenantIds.includes(group.tenantId) &&
            group.subjectIds.includes(allocation.subjectId ?? '')) &&
        Object.values(AllocationRole).some(role => role === allocation.role);
}

export function loadSampleAllocationPlan(): TeacherAllocation[] {
    try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
            const saved: unknown = JSON.parse(raw);
            if (Array.isArray(saved) && saved.every(isSampleAllocation)) return saved;
        }
    } catch {
        // A fresh session can still use the sample plan when storage is unavailable.
    }
    return MOCK_ALLOCATIONS;
}
