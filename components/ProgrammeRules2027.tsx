import { useState, type FormEvent } from 'react';
import { AcademicColourLabel } from './AcademicColours';
import { programmeAllowsMode, synchronizeProgrammes, type ProgrammeRule, type SetupData } from '../utils/academicSetup2027';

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
    const offeredGrades = Object.entries(draft) as [string, string[]][];
    const picked = offeredGrades.length;
    const incomplete = offeredGrades.some(([, modes]) => !modes.length);
    const curriculum = data.curricula.find(row => row.ID === curriculumId);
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
        onApply(updated, added ? `${added} ${added === 1 ? 'programme generated' : 'programmes generated'}. Save 2027 setup to keep the rules.`
            : 'Programme rules updated. Save 2027 setup to keep the rules.');
    }

    return (
        <form onSubmit={apply} className="mt-4 space-y-4">
            {error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">{error}</p>}
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                <table className="min-w-full text-left text-sm" aria-label={`Grade and mode rules for ${curriculum?.CurriculumName ?? curriculumId}`}>
                    <thead className="bg-slate-50 text-xs dark:bg-slate-800">
                        <tr>
                            <th scope="col" className="px-3 py-2.5">Grade</th>
                            {data.modes.map(({ Mode }) => <th scope="col" key={Mode} className="whitespace-nowrap px-3 py-2.5 text-center">
                                <AcademicColourLabel kind="mode" value={Mode}>{Mode}</AcademicColourLabel>
                            </th>)}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.grades.map(({ Grade }) => {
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
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
                    {incomplete ? 'Choose a delivery mode for each selected grade.' : `${picked} ${picked === 1 ? 'grade' : 'grades'} selected`}
                </p>
                <button type="submit" className={action} disabled={!changed || incomplete}>Apply rules and generate programmes</button>
            </div>
        </form>
    );
}

export default function ProgrammeRules2027({ data, onApply }: {
    data: SetupData;
    onApply: (data: SetupData, message: string) => void;
}) {
    const [selected, setSelected] = useState('');
    const current = data.curricula.find(row => row.ID === selected) ?? data.curricula[0];
    const ready = current && data.grades.length > 0 && data.modes.length > 0;
    const currentRule = data.programmeRules?.find(rule => rule.curriculumId === current?.ID);
    return (
        <section aria-label="Programme rules" className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
            <h4 className="font-semibold">Programme rules</h4>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Choose the grades a curriculum offers and the delivery modes allowed for each grade.</p>
            {!ready ? <p className="mt-3 text-sm">Add curricula, grades, and delivery modes in Base Items first.</p> : <>
                <label className="mt-4 grid max-w-sm gap-1 text-sm font-medium">Curriculum
                    <select className={input} value={current.ID} onChange={event => setSelected(event.target.value)}>
                        {data.curricula.map(row => <option key={row.ID} value={row.ID}>{row.CurriculumName}</option>)}
                    </select>
                </label>
                <div key={JSON.stringify([current.ID, currentRule?.grades])}>
                    <CurriculumRules data={data} curriculumId={current.ID} onApply={onApply} />
                </div>
            </>}
        </section>
    );
}
