import { z } from 'zod';
import {
    DEFAULT_ALLOCATION_SETTINGS, MOCK_ACADEMIC_STRUCTURE, MOCK_CLASS_GROUPS, MOCK_PHASE_STRUCTURES, MOCK_TEACHERS,
} from '../constants';
import { AllocationStrategy, SubjectCategory, type AcademicStructure, type AllocationSettings, type ClassGroup, type PhaseStructure, type Teacher } from '../types';
import { seniorPlanScope } from './sharedAllocationPlan';

export const academicSetupPath = '/api/academic-setup';
const tenantId = z.literal(seniorPlanScope.tenantId);
const label = z.string().trim().min(1).max(160);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const choices = z.array(label).max(100);
const ids = z.array(id).max(100);
const count = z.number().int().min(0).max(10000);
const year = z.string().regex(/^\d{4}$/);
const allocationTeacherIds = new Set(
    MOCK_TEACHERS.filter(teacher => teacher.tenantIds.includes(seniorPlanScope.tenantId)).map(teacher => teacher.id)
);

export const academicSetupSchema = z.object({
    academicYears: z.array(year).min(1).max(30),
    grades: choices,
    modes: choices,
    curricula: z.array(z.object({ id, name: label, tenantId })).max(100),
    subjects: z.array(z.object({
        id, name: label, tenantId, grades: choices, modes: choices, curriculumIds: ids,
        category: z.nativeEnum(SubjectCategory),
        electiveGroup: z.string().trim().max(160).optional(),
        periodsByMode: z.array(z.object({ mode: label, periods: count })).max(100),
        periodOverrides: z.array(z.object({ curriculumId: id, grade: label, mode: label, periods: count })).max(300).optional(),
    })).max(250),
    phases: z.array(z.object({ id, phase: label, grades: choices, curriculumIds: ids, phaseHeadId: z.string().max(100), tenantId })).max(40),
    classGroups: z.array(z.object({
        id, name: label, curriculumId: id, grade: label, mode: label, learnerCount: count,
        subjectIds: ids, academicYear: year, timeGridId: id.optional(), addToTimetable: z.boolean().optional(), tenantId,
    })).max(300),
    allocationSettings: z.object({
        strategy: z.nativeEnum(AllocationStrategy), prioritizePreferredGrades: z.boolean(), tenantId,
    }),
    teacherCapacity: z.array(z.object({
        teacherId: id, maxLearners: count, maxPeriodsByMode: z.record(label, count),
    })).max(100),
});

export type AcademicSetup = z.infer<typeof academicSetupSchema>;
export interface SavedAcademicSetup {
    version: number;
    savedAt: string | null;
    setup: AcademicSetup;
}

export const initialAcademicSetup: SavedAcademicSetup = {
    version: 0,
    savedAt: null,
    setup: {
        academicYears: MOCK_ACADEMIC_STRUCTURE.academicYears,
        grades: MOCK_ACADEMIC_STRUCTURE.grades,
        modes: MOCK_ACADEMIC_STRUCTURE.modes,
        curricula: MOCK_ACADEMIC_STRUCTURE.curricula.filter(item => item.tenantId === seniorPlanScope.tenantId),
        subjects: MOCK_ACADEMIC_STRUCTURE.subjects.filter(item => item.tenantId === seniorPlanScope.tenantId),
        phases: MOCK_PHASE_STRUCTURES.filter(item => item.tenantId === seniorPlanScope.tenantId),
        classGroups: MOCK_CLASS_GROUPS.filter(item => item.tenantId === seniorPlanScope.tenantId),
        allocationSettings: DEFAULT_ALLOCATION_SETTINGS.find(item => item.tenantId === seniorPlanScope.tenantId)!,
        teacherCapacity: MOCK_TEACHERS.filter(teacher => allocationTeacherIds.has(teacher.id)).map(teacher => ({
            teacherId: teacher.id, maxLearners: teacher.maxLearners, maxPeriodsByMode: teacher.maxPeriodsByMode,
        })),
    },
};

export function academicSetupDraft(
    structure: AcademicStructure,
    phases: PhaseStructure[],
    classGroups: ClassGroup[],
    allocationSettings: AllocationSettings,
    teachers: Teacher[],
): AcademicSetup {
    return {
        academicYears: structure.academicYears,
        grades: structure.grades,
        modes: structure.modes,
        curricula: structure.curricula,
        subjects: structure.subjects,
        phases,
        classGroups,
        allocationSettings,
        teacherCapacity: teachers.filter(teacher => allocationTeacherIds.has(teacher.id))
            .map(({ id, maxLearners, maxPeriodsByMode }) => ({ teacherId: id, maxLearners, maxPeriodsByMode })),
    };
}

export const academicSetupSaveSchema = z.object({ version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), setup: academicSetupSchema });

export function seniorGroups(setup: Pick<AcademicSetup, 'phases' | 'classGroups'>) {
    const phase = setup.phases.find(item => item.id === seniorPlanScope.phaseId);
    return setup.classGroups.filter(group => phase && group.academicYear === seniorPlanScope.academicYear &&
        phase.grades.includes(group.grade) && phase.curriculumIds.includes(group.curriculumId));
}

export function findSetupProblem(setup: AcademicSetup): string | undefined {
    const { grades, modes, academicYears, curricula, subjects, phases, classGroups, teacherCapacity } = setup;
    const curriculumIds = new Set(curricula.map(item => item.id));
    const subjectIds = new Set(subjects.map(item => item.id));
    const unique = (values: string[]) => new Set(values).size === values.length;
    if (![grades, modes, academicYears].every(unique) ||
        curriculumIds.size !== curricula.length || subjectIds.size !== subjects.length ||
        !unique(phases.map(item => item.id)) || !unique(classGroups.map(item => item.id)) ||
        !unique(teacherCapacity.map(item => item.teacherId))) return 'Each academic setup item needs a unique code or name.';
    if (!academicYears.includes(seniorPlanScope.academicYear) || !phases.some(item => item.id === seniorPlanScope.phaseId)) {
        return 'Keep the current shared plan’s academic year and Senior Phase in Academic Setup.';
    }
    for (const subject of subjects) {
        if (subject.grades.some(grade => !grades.includes(grade)) || subject.modes.some(mode => !modes.includes(mode)) ||
            subject.curriculumIds.some(curriculum => !curriculumIds.has(curriculum)) ||
            subject.periodsByMode.some(item => !modes.includes(item.mode)) ||
            subject.periodOverrides?.some(item => !modes.includes(item.mode) || !grades.includes(item.grade) || !curriculumIds.has(item.curriculumId))) {
            return `Review the grades, modes, or curricula used by ${subject.name}.`;
        }
    }
    for (const phase of phases) {
        if (phase.grades.some(grade => !grades.includes(grade)) ||
            phase.curriculumIds.some(curriculum => !curriculumIds.has(curriculum))) {
            return `Review the grades and curricula used by ${phase.phase}.`;
        }
    }
    for (const group of classGroups) {
        if (!grades.includes(group.grade) || !modes.includes(group.mode) || !academicYears.includes(group.academicYear) ||
            !curriculumIds.has(group.curriculumId) || group.subjectIds.some(subject => !subjectIds.has(subject))) {
            return `Review the academic year, grade, mode, curriculum, or subjects used by ${group.name}.`;
        }
    }
    if (teacherCapacity.some(item => !allocationTeacherIds.has(item.teacherId))) {
        return 'Shared capacity settings support the built-in sandbox teachers.';
    }
}
