import { AcademicColourLabel } from './AcademicColours';
import { usesScheduledPeriods } from '../utils/academicSetup2027';

export interface SubjectPeriodInput {
    mode: string;
    periods: string;
}

export default function SubjectPeriodsFields({ modes, entries, onChange, teacherLimits = false }: {
    teacherLimits?: boolean;
    modes: string[];
    entries: SubjectPeriodInput[];
    onChange: (entries: SubjectPeriodInput[]) => void;
}) {
    const periods = new Map(entries.map(entry => [entry.mode, entry.periods]));
    function update(mode:string,value:string) {
        if (value === '') periods.delete(mode);
        else periods.set(mode,value);
        onChange(availableModes.flatMap(mode=>{
            const value=periods.get(mode);
            return value===undefined ? [] : [{mode,periods:value}];
        }));
    }
    const availableModes = [...new Set([...modes, ...periods.keys()])];
    return (
        <fieldset className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-700">
            <legend className="pr-2 text-sm font-semibold">{teacherLimits ? 'Weekly period limits by delivery mode' : 'Weekly periods by delivery mode'}</legend>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {availableModes.map(mode => (
                    <label key={mode} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm dark:border-slate-700">
                        <AcademicColourLabel kind="mode" value={mode}>{mode}</AcademicColourLabel>
                        {usesScheduledPeriods(mode) ? <input type="number" min="0" max="10000" step="1" value={periods.get(mode) ?? ''}
                            aria-label={`Weekly ${teacherLimits ? 'period limit' : 'periods'} for ${mode}`}
                            className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-600 dark:bg-slate-800"
                            onChange={event=>update(mode,event.currentTarget.value)} /> :
                            <span className="grid gap-1 text-xs text-slate-600 dark:text-slate-300">
                                {!teacherLimits && <span className="flex items-center gap-2 font-medium">
                                    <input type="checkbox" aria-label={`Include ${mode} in allocations`}
                                        className="h-4 w-4 accent-teal-600" checked={periods.has(mode)}
                                        onChange={event=>update(mode,event.currentTarget.checked?'0':'')} />
                                    Include in allocations
                                </span>}
                                <span>No scheduled periods</span>
                            </span>}
                    </label>
                ))}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">{teacherLimits ? 'Leave a mode blank if the teacher does not teach in that mode.' : 'Leave a mode blank if the subject is not taught in that mode.'}</p>
        </fieldset>
    );
}
