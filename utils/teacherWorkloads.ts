import type { ClassGroup, Subject, Teacher, TeacherAllocation, TeacherWorkload } from '../types';
import { getEffectiveLearnerCount, getSubjectPeriods } from '../utils';

export function calculateTeacherWorkloads(
    teachers: Teacher[],
    allocations: TeacherAllocation[],
    classGroups: ClassGroup[],
    subjects: Subject[],
): Map<string, TeacherWorkload> {
    const groupsById = new Map(classGroups.map(group => [group.id, group]));
    const subjectsById = new Map(subjects.map(subject => [subject.id, subject]));
    const assignedGroups = new Map(teachers.map(teacher => [teacher.id, new Set<string>()]));
    const workloads = new Map<string, TeacherWorkload>(teachers.map(teacher => [
        teacher.id, { totalPeriods: 0, totalLearners: 0, totalClasses: 0, periodsByMode: {} },
    ]));

    for (const allocation of allocations) {
        const workload = workloads.get(allocation.teacherId);
        const groups = assignedGroups.get(allocation.teacherId);
        const group = groupsById.get(allocation.classGroupId);
        const subject = subjectsById.get(allocation.subjectId);
        if (!workload || !groups || !group || !subject) continue;

        const periods = getSubjectPeriods(subject, group.curriculumId, group.grade, group.mode);
        workload.totalPeriods += periods;
        workload.periodsByMode[group.mode] = (workload.periodsByMode[group.mode] ?? 0) + periods;
        if (!groups.has(group.id)) {
            groups.add(group.id);
            workload.totalClasses++;
            if (group.learnerCountPending) workload.learnerCountPending = true;
            else workload.totalLearners += getEffectiveLearnerCount(subject, group, subjectsById);
        }
    }
    return workloads;
}
