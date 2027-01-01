import type { Subject, ClassGroup, Teacher, TeacherWorkload } from './types';
import { EmploymentStatus, SubjectCategory } from './types';

export const getSubjectPeriods = (subject: Subject, curriculumId: string, grade: string, mode: string): number => {
    // FIX: Use curriculumId to find period overrides
    const override = subject.periodOverrides?.find(o => o.curriculumId === curriculumId && o.grade === grade && o.mode === mode);
    if (override) {
        return Number(override.periods) || 0;
    }
    
    const modePeriod = (subject.periodsByMode || []).find(p => p.mode === mode);
    return modePeriod ? (Number(modePeriod.periods) || 0) : 0;
};

export const getEffectiveLearnerCount = (subject: Subject, group: ClassGroup, subjectMap: Map<string, Subject>): number => {
    if (group.subjectLearners?.[subject.id] !== undefined) return group.subjectLearners[subject.id];
    if (subject.category === SubjectCategory.Elective && subject.electiveGroup) {
        const competingSubjects = group.subjectIds
            .map(id => subjectMap.get(id))
            .filter((s): s is Subject => !!s)
            .filter(s => s.category === SubjectCategory.Elective && s.electiveGroup === subject.electiveGroup);

        if (competingSubjects.length > 1) {
            return Math.ceil(group.learnerCount / competingSubjects.length);
        }
    }
    return group.learnerCount;
};

export const isTeacherOverloaded = (teacher: Teacher, workload?: TeacherWorkload): boolean => {
    if (!workload) return false;
    const maxPeriods = Object.values(teacher.maxPeriodsByMode || {}).reduce((sum, periods) => sum + periods, 0);
    return (maxPeriods > 0 && workload.totalPeriods > maxPeriods) ||
        (teacher.maxLearners > 0 && workload.totalLearners > teacher.maxLearners);
};

export function canTeachSubject(teacher: Teacher, subject: Subject): boolean {
    return teacher.employmentStatus !== EmploymentStatus.OnLeave &&
        teacher.employmentStatus !== EmploymentStatus.Exited &&
        (teacher.specialties.includes(subject.id) || teacher.specialties.includes(subject.name));
}
