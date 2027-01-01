import { allocationSubjects,periodLimits, programmeAllowsMode, programmeModes, configuredSetupYear, type SetupData, type SetupRow } from '../utils/academicSetup2027';

const field = 'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800';

export default function GroupFields2027({ data, row, onChange }: {
    data: SetupData;
    row: SetupRow;
    onChange: (row: SetupRow) => void;
}) {
    const programmes = data.programmes.filter(programme => programme.AcademicYear === configuredSetupYear(data) && programmeModes(data, programme)?.length !== 0);
    const programme = programmes.find(item => item.Code === row.Programme);
    const modes = programme ? data.modes.filter(({ Mode }) => programmeAllowsMode(data, programme, Mode)) : [];
    const subjectNames = new Map(data.subjects.map(subject => [subject.CourseCode, subject.CourseSubjectName]));
    const subjects = allocationSubjects(row, programme, new Map(data.subjects.map(s=>[s.CourseCode,periodLimits(s.Periods)])));

    return (
        <div className="grid gap-4 md:grid-cols-2">
            <label className="text-sm font-medium">Programme
                <select className={field} required value={programme?.Code ?? ''} onChange={event => {
                    const code = event.currentTarget.value;
                    const selected = programmes.find(item => item.Code === code);
                    const allowed = selected ? data.modes.map(({ Mode }) => Mode).filter(mode => programmeAllowsMode(data, selected, mode)) : [];
                    onChange({
                        ...row,
                        Programme: code,
                        Subjects: code === row.Programme ? row.Subjects ?? '' : '',
                        Mode: allowed.includes(row.Mode) ? row.Mode : allowed.length === 1 ? allowed[0] : '',
                    });
                }}>
                    <option value="">Select a programme</option>
                    {programmes.map(item => <option key={item.Code} value={item.Code}>{item.ProgramName} · {item.Code}</option>)}
                </select>
            </label>
            <label className="text-sm font-medium">Delivery mode
                <select className={field} required disabled={!programme} value={modes.some(({ Mode }) => Mode === row.Mode) ? row.Mode : ''}
                    onChange={event => onChange({ ...row, Mode: event.currentTarget.value })}>
                    <option value="">Select a delivery mode</option>
                    {modes.map(({ Mode }) => <option key={Mode}>{Mode}</option>)}
                </select>
            </label>
            <section aria-label="Group subjects" className="space-y-2 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-700 md:col-span-2">
                <h6 className="font-semibold">Subjects</h6>
                {subjects.length ? <ul className="flex flex-wrap gap-2">
                    {subjects.map(code => <li key={code} className="rounded bg-slate-100 px-2 py-1 dark:bg-slate-800">{subjectNames.get(code) ?? code}</li>)}
                </ul> : <p>{programme ? 'No subjects are linked for this mode.' : 'Select a programme to see its subjects.'}</p>}
            </section>
            <label className="text-sm font-medium">Group name
                <input className={field} required maxLength={2400} value={row.Name ?? ''}
                    onChange={event => onChange({ ...row, Name: event.currentTarget.value })} />
            </label>
            <label className="text-sm font-medium">Maximum learners
                <input className={field} type="number" required min="0" max="99999" step="1" value={row.Learners ?? ''}
                    onChange={event => onChange({ ...row, Learners: event.currentTarget.value })} />
            </label>
        </div>
    );
}
