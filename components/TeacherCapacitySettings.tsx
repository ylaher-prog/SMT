import { AcademicColourLabel } from './AcademicColours';
import { useState, type Dispatch, type SetStateAction } from 'react';
import type { Teacher } from '../types';

interface Props {
    teachers: Teacher[];
    modes: string[];
    setTeachers: Dispatch<SetStateAction<Teacher[]>>;
}

const fieldClass = 'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800';

export default function TeacherCapacitySettings({ teachers, modes, setTeachers }: Props) {
    const [teacherId, setTeacherId] = useState(teachers[0]?.id ?? '');
    const teacher = teachers.find(item => item.id === teacherId) ?? teachers[0];
    if (!teacher) return <p>No teachers are available for capacity settings.</p>;

    function updateLimit(mode: string | undefined, value: string) {
        const limit = Number(value);
        if (!Number.isInteger(limit) || limit < 0 || limit > 10000) return;
        setTeachers(previous => previous.map(item => {
            if (item.id !== teacher?.id) return item;
            if (!mode) return { ...item, maxLearners: limit };
            return { ...item, maxPeriodsByMode: { ...item.maxPeriodsByMode, [mode]: limit } };
        }));
    }

    return (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 sm:p-6">
            <h3 className="text-lg font-semibold">Teacher capacity</h3>
            <label className="block max-w-md space-y-1 text-sm font-medium">
                Teacher
                <select className={fieldClass} value={teacher.id} onChange={event => setTeacherId(event.target.value)}>
                    {teachers.map(item => <option key={item.id} value={item.id}>{item.fullName}</option>)}
                </select>
            </label>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <label className="space-y-1 text-sm font-medium">
                    Maximum learners
                    <input className={fieldClass} type="number" min="0" max="10000" value={teacher.maxLearners}
                        onChange={event => updateLimit(undefined, event.target.value)} />
                </label>
                {modes.map(mode => (
                    <label key={mode} className="space-y-1 text-sm font-medium">
                        <AcademicColourLabel kind="mode" value={mode}>{mode}</AcademicColourLabel> periods
                        <input className={fieldClass} type="number" min="0" max="10000" value={teacher.maxPeriodsByMode[mode] ?? 0}
                            onChange={event => updateLimit(mode, event.target.value)} />
                    </label>
                ))}
            </div>
            <p className="text-sm text-brand-text-light dark:text-slate-300">Use 0 where no limit applies.</p>
        </section>
    );
}
