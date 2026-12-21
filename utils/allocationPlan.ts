import { MOCK_ALLOCATIONS, MOCK_CLASS_GROUPS, MOCK_TEACHERS } from '../constants';
import { AllocationRole, type ClassGroup, type TeacherAllocation } from '../types';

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

export function saveSampleAllocationPlan(allocations: TeacherAllocation[], groups: ClassGroup[]): void {
    const groupIds = new Set(groups.map(group => group.id));
    const assignments = allocations.filter(allocation => groupIds.has(allocation.classGroupId));
    if (groups.some(group => !sampleGroups.has(group.id)) || !assignments.every(isSampleAllocation)) {
        throw new Error('Browser saves support the built-in sample teachers, classes, and subjects. Custom records last for this session.');
    }
    const otherAssignments = loadSampleAllocationPlan().filter(allocation => !groupIds.has(allocation.classGroupId));
    try {
        localStorage.setItem(storageKey, JSON.stringify([...otherAssignments, ...assignments]));
    } catch {
        throw new Error('The browser could not save this plan. Check that site storage is available, then try again.');
    }
}
