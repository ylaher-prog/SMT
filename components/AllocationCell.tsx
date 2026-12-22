import { AcademicColourLabel } from './AcademicColours';
import type { Teacher, ClassGroup, Subject, TeacherAllocation, TeacherWorkload, Permission } from '../types';
import { canTeachSubject, getEffectiveLearnerCount, getSubjectPeriods } from '../utils';
import { hasPermission } from '../permissions';

interface AllocationCellProps {
    classGroup: ClassGroup;
    subject: Subject;
    teachers: Teacher[];
    currentAllocation?: TeacherAllocation;
    teacherWorkloads: Map<string, TeacherWorkload>;
    onUpdate: (classGroupId: string, subjectId: string, teacherId: string) => void;
    subjectMap: Map<string, Subject>;
    permissions: Permission[];
    disabled?: boolean;
}

const AllocationCell = ({
    classGroup, subject, teachers, currentAllocation, teacherWorkloads, onUpdate, subjectMap, permissions, disabled,
}: AllocationCellProps) => {
    const assignedTeacher = teachers.find(teacher => teacher.id === currentAllocation?.teacherId);
    const eligibleTeachers = teachers.filter(teacher => canTeachSubject(teacher, subject));
    const assignedIsEligible = eligibleTeachers.some(teacher => teacher.id === assignedTeacher?.id);
    const workload = assignedTeacher && teacherWorkloads.get(assignedTeacher.id);
    const modeLimit = assignedTeacher?.maxPeriodsByMode?.[classGroup.mode] ?? 0;
    const modePeriods = workload?.periodsByMode[classGroup.mode] ?? 0;
    const maxLearners = assignedTeacher?.maxLearners ?? 0;
    const learners = workload?.totalLearners ?? 0;
    const overPeriods = modeLimit > 0 && modePeriods > modeLimit;
    const overLearners = maxLearners > 0 && learners > maxLearners;
    const slotPeriods = getSubjectPeriods(subject, classGroup.curriculumId, classGroup.grade, classGroup.mode);
    const slotLearners = getEffectiveLearnerCount(subject, classGroup, subjectMap);

    return (
        <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <label className="block text-sm font-semibold text-brand-text-dark dark:text-white">
                <span className="sr-only">{classGroup.name} · </span>{subject.name}
                <select
                    value={currentAllocation?.teacherId ?? 'unassigned'}
                    onChange={event => onUpdate(classGroup.id, subject.id, event.target.value)}
                    disabled={disabled || !hasPermission(permissions, 'edit:allocations')}
                    className="mt-2 block w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm font-normal focus-visible:outline-brand-primary disabled:opacity-70 dark:border-slate-600 dark:bg-slate-800"
                >
                    <option value="unassigned">Unassigned</option>
                    {currentAllocation && !assignedIsEligible && (
                        <option value={currentAllocation.teacherId}>{assignedTeacher?.fullName ?? 'Unavailable teacher'} (current)</option>
                    )}
                    {eligibleTeachers.map(teacher => (
                        <option key={teacher.id} value={teacher.id}>{teacher.fullName}</option>
                    ))}
                </select>
            </label>
            <p className="mt-2 text-xs text-brand-text-light dark:text-slate-300">
                {slotPeriods} periods · {slotLearners} learners
            </p>
            {assignedTeacher ? (
                <div className="mt-2 space-y-1 text-xs" aria-live="polite">
                    {!assignedIsEligible && (
                        <p className="font-medium text-amber-800 dark:text-amber-300">Current teacher is unavailable or lacks this subject specialty.</p>
                    )}
                    <p className={overPeriods ? 'font-semibold text-red-700 dark:text-red-300' : 'text-brand-text-light dark:text-slate-300'}>
                        <AcademicColourLabel kind="mode" value={classGroup.mode}>{classGroup.mode}</AcademicColourLabel> periods {modeLimit ? `${modePeriods} of ${modeLimit}` : `${modePeriods} · no limit set`}
                        {overPeriods && ` · ${modePeriods - modeLimit} over capacity`}
                    </p>
                    <p className={overLearners ? 'font-semibold text-red-700 dark:text-red-300' : 'text-brand-text-light dark:text-slate-300'}>
                        Learners {maxLearners ? `${learners} of ${maxLearners}` : `${learners} · no limit set`}
                        {overLearners && ` · ${learners - maxLearners} over capacity`}
                    </p>
                </div>
            ) : eligibleTeachers.length === 0 && !currentAllocation && (
                <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">No available teacher has this subject specialty.</p>
            )}
        </div>
    );
};

export default AllocationCell;
