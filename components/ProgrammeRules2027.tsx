import { useState, type FormEvent } from 'react';
import { prefillProgrammeRules, restoreProgrammeGrades } from '../utils/prefillProgrammeRules2027';
import { AcademicColourLabel } from './AcademicColours';
import { programmeAllowsMode, setupYear, synchronizeProgrammes, type ProgrammeRule, type SetupData } from '../utils/academicSetup2027';

const gradeOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const input = 'rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800';
const action = 'rounded-md bg-brand-navy px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-brand-primary';

function CurriculumRules({ data, curriculumId, onApply }: {
    data: SetupData;
    curriculumId: string;
    onApply: (data: SetupData, message: string) => void;
}) {
    const saved = data.programmeRules?.find(rule => rule.curriculumId === curriculumId);
    const [draft, setDraft] = useState<Record<string, string[]>>(() => Object.fromEntries(
        (saved?.grades ?? []).map(item => [item.grade, item.modes]),
    ));
    const [error, setError] = useState('');
    const [gradeDirection, setGradeDirection] = useState<'ascending' | 'descending'>('ascending');
    const grades = [...data.grades].sort((left, right) => gradeDirection === 'ascending'
        ? gradeOrder.compare(left.Grade, right.Grade) : gradeOrder.compare(right.Grade, left.Grade));
    const offeredGrades = Object.entries(draft) as [string, string[]][];
    const picked = offeredGrades.length;
    const incomplete = offeredGrades.some(([, modes]) => !modes.length);
    const curriculum = data.curricula.find(row => row.ID === curriculumId);
    const programmesNeedGrades = data.programmes.some(row => row.AcademicYear === setupYear &&
        row.Curriculum === curriculum?.CurriculumName && !row.Grade);
    const nextKey = JSON.stringify(offeredGrades.sort(([a], [b]) => a.localeCompare(b)));
    const savedKey = JSON.stringify((saved?.grades ?? []).map(row => [row.grade, row.modes]).sort(([a], [b]) => String(a).localeCompare(String(b))));
    const changed = nextKey !== savedKey;

    function apply(e: FormEvent) {
        e.preventDefault();
        if (incomplete || !changed) return;
        const rule: ProgrammeRule = {
            curriculumId,
            grades: data.grades.flatMap(({ Grade }) => Object.hasOwn(draft, Grade) ? [{ grade: Grade, modes: draft[Grade] }] : []),
        };
        const programmeRules = [...(data.programmeRules ?? []).filter(item => item.curriculumId !== curriculumId), rule];
        const updated = synchronizeProgrammes({ ...data, programmeRules });
        const programmes = new Map(updated.programmes.map(programme => [programme.Code, programme]));
        const affected = updated.groups.filter(group => !programmeAllowsMode(updated, programmes.get(group.Programme), group.Mode));
        if (affected.length) {
            setError(`These classes use a mode or grade this change would remove: ${affected.map(row => row.Name || row.Code).join(', ')}. Keep those options available until you move the classes.`);
            return;
        }
        setError('');
        const added = updated.programmes.length - data.programmes.length;
        onApply(updated, added ? `${added} ${added === 1 ? 'programme generated' : 'programmes generated'}.`
            : 'Programme rules updated.');
    }

    return (
        <form onSubmit={apply} className="mt-4 space-y-4">
            {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">{error}</p>}
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                <table className="min-w-full text-left text-sm" aria-label={`Grade and mode rules for ${curriculum?.CurriculumName ?? curriculumId}`}>
                    <thead className="bg-slate-50 text-xs dark:bg-slate-800">
                        <tr>
                            <th scope="col" className="px-3 py-2.5" aria-sort={gradeDirection}>
                                <button type="button" className="inline-flex items-center gap-1.5 rounded font-semibold hover:underline focus-visible:outline focus-visible:outline-2"
                                    title={`Sort grade ${gradeDirection === 'ascending' ? 'descending' : 'ascending'}`}
                                    onClick={() => setGradeDirection(direction => direction === 'ascending' ? 'descending' : 'ascending')}>
                                    Grade <span aria-hidden="true" className="text-brand-primary dark:text-rose-300">{gradeDirection === 'ascending' ? '↑' : '↓'}</span>
                                </button>
                            </th>
                            {data.modes.map(({ Mode }) => <th scope="col" key={Mode} className="whitespace-nowrap px-3 py-2.5 text-center">
                                <AcademicColourLabel kind="mode" value={Mode}>{Mode}</AcademicColourLabel>
                            </th>)}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {grades.map(({ Grade }) => {
                            const selected = Object.hasOwn(draft, Grade);
                            return <tr key={Grade}>
                                <th scope="row" className="px-3 py-2.5 font-medium">
                                    <label className="flex min-w-24 items-center gap-2">
                                        <input type="checkbox" className="h-4 w-4 shrink-0 accent-brand-primary"
                                            checked={selected} aria-label={`Offer grade ${Grade}`}
                                            onChange={event => {
                                                const next = { ...draft };
                                                if (event.currentTarget.checked) next[Grade] = [];
                                                else delete next[Grade];
                                                setDraft(next);
                                                setError('');
                                            }} />
                                        {Grade}
                                    </label>
                                </th>
                                {data.modes.map(({ Mode }) => <td key={Mode} className="px-3 py-2.5 text-center">
                                    <input type="checkbox" className="h-4 w-4 accent-brand-primary disabled:opacity-30"
                                        aria-label={`Grade ${Grade}: ${Mode}`} disabled={!selected}
                                        checked={draft[Grade]?.includes(Mode) ?? false}
                                        onChange={event => {
                                            const modes = draft[Grade] ?? [];
                                            setDraft({ ...draft, [Grade]: event.currentTarget.checked ? [...modes, Mode] : modes.filter(mode => mode !== Mode) });
                                            setError('');
                                        }} />
                                </td>)}
                            </tr>;
                        })}
                    </tbody>
                </table>
            </div>
            {programmesNeedGrades && <p className="text-sm text-slate-600 dark:text-slate-300">
                You can save these rules now. To generate programmes for this curriculum, first assign grades to its existing programmes.
            </p>}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
                    {incomplete ? 'Choose a delivery mode for each selected grade.' : `${picked} ${picked === 1 ? 'grade' : 'grades'} selected`}
                </p>
                <button type="submit" className={action} disabled={!changed || incomplete}>
                    {programmesNeedGrades ? 'Apply rules' : 'Apply rules and generate programmes'}
                </button>
            </div>
        </form>
    );
}

export default function ProgrammeRules2027({ data, onApply }: {
    data: SetupData;
    onApply: (data: SetupData, message: string) => void;
}) {
    const [selected, setSelected] = useState('');
    const [showGradePreview, setShowGradePreview] = useState(false);
    const gradePreview = showGradePreview ? restoreProgrammeGrades(data) : undefined;
    const pending = (data.programmeRules ?? []).flatMap(rule => {
        const label = data.curricula.find(row => row.ID === rule.curriculumId)?.CurriculumName ?? rule.curriculumId;
        return rule.grades.filter(grade => !grade.modes.length).map(grade => `${label} · ${grade.grade}`);
    });

    function prefill() {
        const result = prefillProgrammeRules(data);
        onApply(result.data, result.data === data ? 'There are no unconfigured programme rules or new subject links to fill.' :
            `${result.filled} grades prefilled · ${result.needsReview} need delivery mode review · ${result.linkedProgrammes} programmes linked to subjects.`);
    }
    const current = data.curricula.find(row => row.ID === selected) ?? data.curricula[0];
    const ready = current && data.grades.length > 0 && data.modes.length > 0;
    const currentRule = data.programmeRules?.find(rule => rule.curriculumId === current?.ID);
    return (
        <section aria-label="Programme rules" className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
            <h4 className="font-semibold">Programme rules</h4>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Choose the grades and delivery modes for each curriculum. Apply your choices to generate one programme per selected grade with all its allowed modes.</p>
            {pending.length > 0 && <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                <p className="font-medium">Confirm delivery modes for these grades</p>
                <ul className="mt-1 list-disc pl-5">{pending.map(item => <li key={item}>{item}</li>)}</ul>
            </div>}
            {!ready ? <p className="mt-3 text-sm">Add curricula, grades, and delivery modes in Base Items first.</p> : <>
                <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className="grid max-w-sm gap-1 text-sm font-medium">Curriculum
                    <select className={input} value={current.ID} onChange={event => setSelected(event.target.value)}>
                        {data.curricula.map(row => <option key={row.ID} value={row.ID}>{row.CurriculumName}</option>)}
                    </select>
                </label>
                <button type="button" className={action} disabled={!data.programmes.length || data.programmes.some(row => !row.Grade)} onClick={prefill}>Prefill from programmes</button>
                <button type="button" className={action} aria-expanded={showGradePreview} aria-controls="programme-grade-matches"
                    disabled={!data.programmes.length} onClick={() => setShowGradePreview(value => !value)}>Auto-link grades and rebuild rules</button>
                </div>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Prefill uses the modes shared by all linked subjects. It keeps existing rules and subject links.</p>
                {gradePreview && <section id="programme-grade-matches" aria-label="Grade matches" className="mt-4 space-y-3 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
                    <h5 className="font-semibold">Review grade matches</h5>
                    <p>{gradePreview.matches.length} programme grades matched · {gradePreview.filled} rules ready · {gradePreview.needsReview} rules need delivery mode review</p>
                    <p className="text-slate-600 dark:text-slate-300">Rules use linked subject periods or existing class modes when period data is missing.</p>
                    {gradePreview.matches.length > 0 && <ul aria-label="Matched programmes" className="max-h-48 list-inside list-disc overflow-auto">
                        {gradePreview.matches.map(match => <li key={match.code}>{match.code} → {match.grade}</li>)}
                    </ul>}
                    {gradePreview.review.length > 0 && <div>
                        <p className="font-medium">Review these entries in Programmes</p>
                        <p className="mt-1">New rules are created once all programmes in that curriculum have a grade.</p>
                        <ul className="max-h-48 list-inside list-disc overflow-auto">
                            {gradePreview.review.map(item => <li key={item.code}>{item.code} · {item.reason}</li>)}
                        </ul>
                    </div>}
                    {gradePreview.data === data ? <p>No changes ready to apply.</p> : <button type="button" className={action} onClick={() => {
                        onApply(gradePreview.data, `${gradePreview.matches.length} programme grades linked · ${gradePreview.review.length} programmes need grade review · ${gradePreview.needsReview} rules need delivery mode review.`);
                    }}>Apply grade links and rules</button>}
                </section>}
                <div key={JSON.stringify([current.ID, currentRule?.grades])}>
                    <CurriculumRules data={data} curriculumId={current.ID} onApply={onApply} />
                </div>
            </>}
        </section>
    );
}
