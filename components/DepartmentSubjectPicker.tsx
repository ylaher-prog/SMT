import { useState } from 'react';
import { splitValues, type SetupData, type SetupRow } from '../utils/academicSetup2027';

const input = 'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900';

export default function DepartmentSubjectPicker({ subjects, selected, onChange }: {
    subjects: SetupData['subjects'];
    selected: string[];
    onChange: (codes: string[]) => void;
}) {
    const [search, setSearch] = useState('');
    const [curriculum, setCurriculum] = useState('');
    const [grade, setGrade] = useState('');
    const [selectedOnly, setSelectedOnly] = useState(false);
    const chosen = new Set(selected);
    const collator = new Intl.Collator(undefined, { numeric: true });
    const options = (field: keyof SetupRow) => [...new Set(subjects.flatMap(subject => splitValues(subject[field])))].sort(collator.compare);
    const query = search.trim().toLowerCase();
    const results = subjects.filter(subject =>
        (!selectedOnly || chosen.has(subject.CourseCode)) &&
        (!curriculum || splitValues(subject.Curricula).includes(curriculum)) &&
        (!grade || splitValues(subject.Grades).includes(grade)) &&
        `${subject.CourseCode} ${subject.CourseSubjectName}`.toLowerCase().includes(query),
    ).sort((left, right) => collator.compare(left.CourseSubjectName, right.CourseSubjectName));
    const filtering = Boolean(search || curriculum || grade || selectedOnly);
    const filters = [
        { label: 'Curriculum', value: curriculum, set: setCurriculum, values: options('Curricula') },
        { label: 'Grade', value: grade, set: setGrade, values: options('Grades') },
    ];

    return <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <legend className="px-1 text-sm font-semibold">Department subjects</legend>
        <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr]">
            <label className="space-y-1 text-xs font-medium">Search subjects
                <input type="search" className={input} placeholder="Subject code or name" value={search}
                    onChange={event => setSearch(event.target.value)} />
            </label>
            {filters.map(filter => <label key={filter.label} className="space-y-1 text-xs font-medium">{filter.label}
                <select className={input} value={filter.value} onChange={event => filter.set(event.target.value)}>
                    <option value="">All {filter.label === 'Curriculum' ? 'curricula' : 'grades'}</option>
                    {filter.values.map(value => <option key={value} value={value}>{value}</option>)}
                </select>
            </label>)}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
            <p aria-live="polite" className="tabular-nums">{results.length} shown · {chosen.size} selected</p>
            <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={selectedOnly} onChange={event => setSelectedOnly(event.target.checked)} />
                Show selected only
            </label>
            {filtering && <button type="button" className="font-medium text-brand-primary hover:underline dark:text-rose-300"
                onClick={() => { setSearch(''); setCurriculum(''); setGrade(''); setSelectedOnly(false); }}>Clear subject filters</button>}
        </div>
        {results.length ? <ul aria-label="Subject results" className="grid max-h-72 gap-2 overflow-y-auto sm:grid-cols-2">
            {results.map(subject => {
                const code = subject.CourseCode;
                const label = `${code} · ${subject.CourseSubjectName}`;
                const details = [subject.Curricula, subject.Grades ? `Grades ${splitValues(subject.Grades).join(', ')}` : ''].filter(Boolean).join(' · ');
                return <li key={code}>
                    <label className="flex h-full cursor-pointer items-start gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm hover:border-slate-400 has-[:checked]:border-brand-primary has-[:checked]:bg-rose-50 dark:border-slate-700 dark:bg-slate-900 dark:has-[:checked]:bg-rose-950/40">
                        <input type="checkbox" className="mt-0.5 accent-brand-primary" aria-label={label}
                            checked={chosen.has(code)} onChange={event => onChange(event.target.checked
                                ? [...selected, code] : selected.filter(value => value !== code))} />
                        <span className="min-w-0 break-words">
                            <span className="block font-medium">{subject.CourseSubjectName}</span>
                            <span className="text-xs text-slate-600 dark:text-slate-300">{[code, details].filter(Boolean).join(' · ')}</span>
                        </span>
                    </label>
                </li>;
            })}
        </ul> : <p className="rounded-md bg-slate-100 p-3 text-sm dark:bg-slate-900">
            {subjects.length ? 'No subjects match these filters.' : 'No unassigned subjects are available for this department.'}
        </p>}
    </fieldset>;
}
