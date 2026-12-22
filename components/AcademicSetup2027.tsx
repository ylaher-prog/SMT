import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
    checkSetup, classSubjects, initialSetup2027, setup2027Path, setupCollections, setupSteps, setupYear, splitValues,
    type CollectionName, type Setup2027, type SetupData, type SetupRow,
} from '../utils/academicSetup2027';
import { allocateProgrammes, linkClassGroups } from '../utils/allocation2027';
import { importAiStudioSetup } from '../utils/aiStudioSetup2027';
import { readMasterData, writeMasterData } from '../utils/masterData2027';

const button = 'rounded-md border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800';
const primary = 'rounded-md bg-brand-navy px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-brand-primary';
const fieldStyle = 'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800';

const collectionLabels: Partial<Record<CollectionName, string>> = {
    years: 'Academic years', curricula: 'Curricula', grades: 'Grades', modes: 'Delivery modes',
};
const pageSize = 12;
const importSteps = { groups: 'Class Groups', positions: 'Hierarchy', teachers: 'Teachers', allocations: 'Allocations' } as const;
type ImportStep = keyof typeof importSteps;

function isImportStep(name: CollectionName): name is ImportStep {
    return Object.hasOwn(importSteps, name);
}

async function readSavedSetup(response: Response): Promise<Setup2027> {
    if (response.redirected || response.status === 401) throw new Error('Sign in again to open the 2027 setup.');
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'The 2027 setup is unavailable.');
    return result;
}

function SetupTable({ name, data, onChange, onLinkSubject }: {
    name: CollectionName;
    data: SetupData;
    onChange: (rows: SetupRow[]) => void;
    onLinkSubject: (subject: SetupRow, programmeCodes: string[]) => void;
}) {
    const columns = Object.entries(setupCollections[name].fields);
    const [query, setQuery] = useState('');
    const [subjectProgrammes, setSubjectProgrammes] = useState<string[]>([]);
    const [page, setPage] = useState(0);
    const [editor, setEditor] = useState<{ index: number; row: SetupRow }>();
    const rows = data[name].map((row, index) => ({ row, index })).filter(({ row }) =>
        Object.values(row).some(value => value.toLowerCase().includes(query.trim().toLowerCase())));
    const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
    const currentPage = Math.min(page, pageCount - 1);
    const primaryField = setupCollections[name].primary;
    const references: Record<string, [CollectionName, string]> = {
        AcademicYear: ['years', 'Year'], Curriculum: ['curricula', 'CurriculumName'], Grade: ['grades', 'Grade'],
        Programme: ['programmes', 'Code'], Mode: ['modes', 'Mode'], Position: ['positions', 'Code'],
        Manager: ['positions', 'Code'], Lead: ['teachers', 'Code'], Class: ['groups', 'Code'],
        Subject: ['subjects', 'CourseCode'], Teacher: ['teachers', 'Code'],
    };
    const listReferences: Record<string, [CollectionName, string, string]> = {
        SubjectCodes: ['subjects', 'CourseCode', 'CourseSubjectName'],
        Subjects: ['subjects', 'CourseCode', 'CourseSubjectName'],
        Curricula: ['curricula', 'CurriculumName', 'CurriculumName'],
        Grades: ['grades', 'Grade', 'Grade'], PreferredGrades: ['grades', 'Grade', 'Grade'],
        Programmes: ['programmes', 'Code', 'ProgramName'], Phases: ['phases', 'Code', 'Name'],
    };
    function saveRow(event: FormEvent) {
        event.preventDefault();
        if (!editor) return;
        const row = Object.fromEntries(columns.map(([key]) => [key, (editor.row[key] ?? '').trim()]));
        if (name === 'programmes') {
            const subjects = new Map(data.subjects.map(subject => [subject.CourseCode, subject.CourseSubjectName]));
            row.SubjectNames = splitValues(row.SubjectCodes).map(code => subjects.get(code) ?? code).join(';');
        }
        onChange(editor.index < 0 ? [...data[name], row] : data[name].map(
            (item, index) => index === editor.index ? row : item,
        ));
        if (name === 'subjects') onLinkSubject(row, subjectProgrammes);
        setEditor(undefined);
    }

    function openEditor(index: number, row: SetupRow) {
        setSubjectProgrammes(data.programmes.filter(programme => splitValues(programme.SubjectCodes).includes(row.CourseCode))
            .map(programme => programme.Code));
        setEditor({ index, row });
    }

    return (
        <section className="min-w-0 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <h4 className="font-semibold">{collectionLabels[name] ?? setupSteps.find(step => step.collections.includes(name))?.title} <span className="ml-1 text-sm font-normal text-slate-500 dark:text-slate-400">({data[name].length})</span></h4>
                <button type="button" className={button} onClick={() => openEditor(-1, {})}>Add entry</button>
                {data[name].length > pageSize && <input type="search" aria-label="Filter entries" placeholder="Filter entries"
                    className={fieldStyle} value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} />}
            </div>
            {editor && (
                <form onSubmit={saveRow} className="border-y border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/60">
                    <div className="grid gap-3 md:grid-cols-2">
                        {columns.filter(([key]) => key !== 'SubjectNames').map(([key, label]) => {
                            const listReference = listReferences[key];
                            const reference = (key !== primaryField || name === 'allocations') && references[key];
                            const value = editor.row[key] ?? '';
                            const update = (next: string) => setEditor({ ...editor, row: { ...editor.row, [key]: next } });
                            const options = reference ? data[reference[0]].filter(row => {
                                if (key === 'Programme') return row.AcademicYear === setupYear;
                                if (key === 'Teacher') {
                                    const owner = data.groups.find(group => group.Code === editor.row.Class);
                                    return splitValues(row.Programmes).includes(owner?.Programme ?? '');
                                }
                                if (key !== 'Subject') return true;
                                const group = data.groups.find(group => group.Code === editor.row.Class);
                                const programme = data.programmes.find(programme => programme.Code === group?.Programme);
                                return classSubjects(group, programme).includes(row.CourseCode);
                            }) : [];
                            const optionLabel = (row: SetupRow, code: string) => {
                                const display = row.Name ?? row.ProgramName ?? row.CourseSubjectName;
                                return display && display !== code ? `${code} · ${display}` : code;
                            };
                            return <label key={key} className="text-sm font-medium">{label}
                                {listReference ? <select multiple size={5} className={fieldStyle} value={splitValues(value)}
                                    onChange={event => update(Array.from(event.currentTarget.selectedOptions as HTMLCollectionOf<HTMLOptionElement>, option => option.value).join(';'))}>
                                    {data[listReference[0]].map(row => <option key={row[listReference[1]]} value={row[listReference[1]]}>
                                        {optionLabel(row, row[listReference[1]])}
                                    </option>)}
                                </select> : reference ? <select className={fieldStyle} value={value} onChange={event => update(event.target.value)}>
                                    <option value="">Select {label.toLowerCase()}</option>
                                    {value && !options.some(row => row[reference[1]] === value) && <option value={value}>{value}</option>}
                                    {options.map((row, index) => <option key={index} value={row[reference[1]]}>{optionLabel(row, row[reference[1]])}</option>)}
                                </select> : <input className={fieldStyle} value={value} maxLength={2400}
                                    required={key === primaryField} onChange={event => update(event.target.value)} />}
                                {listReference && <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Select one or more entries.</span>}
                            </label>;
                        })}
                        {name === 'subjects' && <label className="text-sm font-medium">Linked programmes
                            <select multiple size={5} className={fieldStyle} value={subjectProgrammes}
                                onChange={event => setSubjectProgrammes(Array.from(event.currentTarget.selectedOptions as HTMLCollectionOf<HTMLOptionElement>, option => option.value))}>
                                {data.programmes.map(programme => <option key={programme.Code} value={programme.Code}>
                                    {programme.Code} · {programme.ProgramName}
                                </option>)}
                            </select>
                            <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Classes using these programmes inherit the subject unless they have a custom subject list.</span>
                        </label>}
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                        <button className={primary} type="submit">Apply entry</button>
                        <button className={button} type="button" onClick={() => setEditor(undefined)}>Cancel</button>
                        {editor.index >= 0 && <button className={button} type="button" onClick={() => {
                            onChange(data[name].filter((_, index) => index !== editor.index));
                            setEditor(undefined);
                        }}>Remove entry</button>}
                    </div>
                </form>
            )}
            {rows.length ? <ul className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
                {rows.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(({ row, index }) => (
                    <li key={index} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                        <div className="min-w-0 break-words">
                            <p className="font-medium">{row[columns[1]?.[0]] || row[primaryField]}</p>
                            {name === 'groups' && <p className="text-xs text-slate-600 dark:text-slate-300">
                                {row.Mode} · {row.Learners} learners · {classSubjects(row, data.programmes.find(programme => programme.Code === row.Programme)).length} subjects
                            </p>}
                            {name === 'teachers' && <p className="text-xs text-slate-600 dark:text-slate-300">{splitValues(row.Programmes).length} linked programmes</p>}
                            {columns.length > 1 && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                                {[row[primaryField], row.AcademicYear, row.Grade, row.Programme, row.Position, row.Teacher].filter(Boolean).join(' · ')}
                            </p>}
                        </div>
                        <button type="button" className="shrink-0 rounded px-2 py-1 text-sm font-medium text-brand-primary hover:bg-slate-100 dark:text-rose-300 dark:hover:bg-slate-800"
                            aria-label={`Edit ${row[primaryField]} ${name === 'allocations' ? row.Subject : ''}`.trim()}
                            onClick={() => openEditor(index, row)}>Edit</button>
                    </li>
                ))}
            </ul> : <p className="px-4 pb-4 text-sm text-slate-600 dark:text-slate-300">{query ? 'No matching entries.' : 'No entries yet.'}</p>}
            {pageCount > 1 && <div className="flex items-center justify-between gap-2 border-t border-slate-200 p-3 dark:border-slate-700">
                <button type="button" className={button} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
                <span className="text-sm">Page {currentPage + 1} of {pageCount}</span>
                <button type="button" className={button} disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
            </div>}
        </section>
    );
}

export default function AcademicSetup2027() {
    const hosted = import.meta.env.PROD;
    const [saved, setSaved] = useState<Setup2027>();
    const [data, setData] = useState(initialSetup2027.data);
    const [stepIndex, setStepIndex] = useState(0);
    const [busy, setBusy] = useState(hosted);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [showMaster, setShowMaster] = useState(false);
    const [programmeScope, setProgrammeScope] = useState('');
    const [stepNotice, setStepNotice] = useState('');
    const [pendingImport, setPendingImport] = useState<ReturnType<typeof readMasterData> & { csv: string }>();
    const file = useRef<HTMLInputElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const changed = Boolean(saved && data !== saved.data);
    const validation = useMemo(() => checkSetup(data, true), [data]);
    const totalReady = setupSteps.slice(0, -1).filter(step => step.collections.every(name => !validation[name].length)).length;
    const allReady = totalReady === setupSteps.length - 1;
    const completed = Boolean(saved?.completedAt) && !changed;
    const step = setupSteps[stepIndex];
    const stepIssues = step.collections.flatMap(name => validation[name]);
    const summary = stepIndex === setupSteps.length - 1;

    async function openLatest(signal?: AbortSignal) {
        if (changed && !window.confirm('Open the saved setup and discard your draft changes?')) return;
        setBusy(true);
        setError('');
        setNotice('');
        setPendingImport(undefined);
        try {
            const record = hosted ? await readSavedSetup(await fetch(setup2027Path, { signal, cache: 'no-store' })) : initialSetup2027;
            if (signal?.aborted) return;
            setSaved(record);
            setData(record.data);
        } catch (cause) {
            if (!signal?.aborted) setError(cause instanceof Error ? cause.message : 'The setup could not be opened.');
        } finally {
            if (!signal?.aborted) setBusy(false);
        }
    }

    useEffect(() => {
        const controller = new AbortController();
        void openLatest(controller.signal);
        return () => controller.abort();
    }, []);

    function selectStep(index: number) {
        setStepIndex(index);
        setStepNotice('');
        requestAnimationFrame(() => heading.current?.focus());
    }

    async function save(complete = false, nextData = data) {
        if (!saved || busy || (complete && !allReady)) return;
        const issue = Object.values(checkSetup(nextData, complete)).flat()[0];
        if (issue) { setError(issue); return; }
        setBusy(true);
        setError('');
        setNotice('');
        try {
            let record: Setup2027;
            if (hosted) {
                record = await readSavedSetup(await fetch(setup2027Path, {
                    method: 'PUT', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ version: saved.version, data: nextData, complete }),
                }));
            } else {
                const at = new Date().toISOString();
                record = { data: nextData, version: saved.version + 1, completedAt: complete ? at : null,
                    audit: [{ version: saved.version + 1, at, action: complete ? 'Completed' : 'Saved' }, ...saved.audit] };
            }
            setSaved(record);
            setData(record.data);
            setNotice(complete ? '2027 academic setup completed.' : `2027 setup saved as version ${record.version}.`);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'The setup could not be saved.');
        } finally {
            setBusy(false);
        }
    }

    async function previewImport(upload?: File) {
        setError('');
        setPendingImport(undefined);
        if (!upload || upload.size > 192 * 1024) {
            if (upload) setError('Choose a master data CSV smaller than 192 KB.');
            return;
        }
        try {
            const csv = await upload.text();
            const parsed = readMasterData(csv, data);
            const issue = Object.values(checkSetup(parsed.data, false)).flat()[0];
            if (issue) throw new Error(issue);
            setPendingImport({ ...parsed, csv });
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'The CSV could not be opened.');
        }
    }

    async function importStep(name: ImportStep, upload?: File) {
        if (!upload) return;
        setError('');
        setStepNotice('');
        if (upload.size > 192 * 1024) { setError('Choose a CSV smaller than 192 KB.'); return; }
        try {
            const result = importAiStudioSetup(name, await upload.text(), data);
            if (!result.count) throw new Error(name === 'groups'
                ? 'This file has no 2027 class groups. Export Class Groups with 2027 selected in AI Studio.'
                : 'The CSV has no entries that match the current 2027 setup.');
            const issue = Object.values(checkSetup(result.data, false)).flat()[0];
            if (issue) throw new Error(issue);
            setData(result.data);
            setNotice('');
            setStepNotice(`${result.count} imported${result.skipped ? ` · ${result.skipped} rows skipped` : ''}. Save 2027 setup to keep the changes.`);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'The CSV could not be imported.');
        }
    }

    function autoLink() {
        const result = linkClassGroups(data);
        setError('');
        setNotice('');
        if (result.linked) setData({ ...data, groups: result.groups });
        setStepNotice(`${result.linked} class groups updated · ${result.unresolved} need a programme selected.`);
    }

    function autoAllocate() {
        const result = allocateProgrammes(data, programmeScope);
        setError('');
        setNotice('');
        if (result.additions.length) setData({ ...data, allocations: [...data.allocations, ...result.additions] });
        setStepNotice(`${result.additions.length} open slots filled · ${result.unlinked} need linked teachers · ${result.overCapacity} exceed capacity · ${result.missingPeriods} need weekly periods.`);
    }

    function downloadCsv(name: string, content: string) {
        const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return (
        <div className="max-w-7xl overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-5 dark:border-slate-700">
                <div>
                    <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{setupYear}</p>
                    <h2 className="mt-1 text-xl font-semibold">Academic Setup</h2>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300" role="status">
                        {notice || (busy ? 'Opening 2027 setup…' : changed ? 'Unsaved changes' : completed ? 'Setup complete' : saved?.version ? `Saved version ${saved.version}` : 'No saved setup yet')}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button className={button} type="button" disabled={busy || !saved} aria-expanded={showMaster}
                        onClick={() => { setShowMaster(!showMaster); setPendingImport(undefined); }}>2027 Master Data</button>
                    <button className={button} type="button" disabled={busy} onClick={() => void openLatest()}>Open saved setup</button>
                    <button className={primary} type="button" disabled={busy || !changed} onClick={() => void save()}>Save 2027 setup</button>
                </div>
            </header>
            {error && <p className="border-b border-red-200 bg-red-50 px-5 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200" role="alert">{error}</p>}
            {showMaster && <section className="space-y-3 border-b border-slate-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-800/60">
                <h3 className="font-semibold">Import or export base items</h3>
                <p className="text-sm">Import the AI Studio archive to add or update years, curricula, grades, modes, programmes, and subjects.</p>
                <div className="flex flex-wrap items-end gap-3">
                    <label className="text-sm font-medium">Master Data CSV
                        <input ref={file} type="file" accept=".csv,text/csv" className="mt-1 block max-w-full text-sm"
                            disabled={busy} onChange={event => void previewImport(event.target.files?.[0])} />
                    </label>
                    <button type="button" className={button} onClick={() => downloadCsv('smt-2027-master-data.csv', writeMasterData(data))}>Export CSV</button>
                </div>
                {pendingImport && <div className="flex flex-wrap items-center gap-2 text-sm">
                    <p>{pendingImport.data.programmes.length} programmes · {pendingImport.data.subjects.length} subjects
                        {pendingImport.duplicates > 0 && ` · ${pendingImport.duplicates} duplicate rows merged`}</p>
                    <button className={primary} type="button" disabled={busy} onClick={() => {
                        try {
                            const { data: imported } = readMasterData(pendingImport.csv, data);
                            setData(imported);
                            void save(false, imported);
                            setPendingImport(undefined);
                            if (file.current) file.current.value = '';
                        } catch (cause) {
                            setError(cause instanceof Error ? cause.message : 'The CSV could not be applied.');
                        }
                    }}>Import and save</button>
                </div>}
            </section>}
            <div className="grid md:grid-cols-[14rem_minmax(0,1fr)]">
                <nav aria-label="2027 setup steps" className="border-b border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/40 md:border-b-0 md:border-r">
                    <p className="px-2 py-2 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">{totalReady} of {setupSteps.length - 1} sections ready</p>
                    <label className="block px-2 text-sm font-medium md:hidden">Setup step
                        <select className={fieldStyle} value={stepIndex} onChange={event => selectStep(Number(event.target.value))}>
                            {setupSteps.map((item, index) => <option key={item.title} value={index}>{index + 1}. {item.title}</option>)}
                        </select>
                    </label>
                    <ol className="hidden space-y-0.5 md:block">
                        {setupSteps.map((item, index) => (
                            <li key={item.title}>
                                <button type="button" aria-current={index === stepIndex ? 'step' : undefined} onClick={() => selectStep(index)}
                                    className={`flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm ${index === stepIndex
                                        ? 'bg-white font-semibold text-brand-navy shadow-sm ring-1 ring-slate-200 dark:bg-slate-700 dark:text-white dark:ring-slate-600'
                                        : 'hover:bg-slate-100 dark:hover:bg-slate-700'}`}>
                                    <span className="w-5 shrink-0 text-xs tabular-nums text-slate-500 dark:text-slate-300">{index + 1}</span>
                                    <span>{item.title}</span>
                                </button>
                            </li>
                        ))}
                    </ol>
                </nav>
                <section className="min-w-0 space-y-4 p-4 sm:p-5">
                    <div>
                        <h3 ref={heading} tabIndex={-1} className="text-lg font-semibold">{step.title}</h3>
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{step.description}</p>
                    </div>
                    {saved && <fieldset disabled={busy} className="min-w-0 space-y-4">
                        {stepIssues.length > 0 && <details className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                            <summary className="cursor-pointer font-medium">{stepIssues.length} {stepIssues.length === 1 ? 'item needs' : 'items need'} attention</summary>
                            <ul className="mt-2 list-disc pl-4">{stepIssues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>
                        </details>}
                        {step.collections.filter(isImportStep).map(name => (
                            <div key={name} className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                                <label className="text-sm font-medium">Import AI Studio {importSteps[name]} CSV
                                    <input type="file" accept=".csv,text/csv" className="mt-1 block max-w-full text-sm"
                                        onChange={event => {
                                            const upload = event.currentTarget.files?.[0];
                                            event.currentTarget.value = '';
                                            void importStep(name, upload);
                                        }} />
                                </label>
                                {name === 'groups' && <>
                                    <button type="button" className={button} disabled={!data.groups.length || !data.programmes.length}
                                        onClick={autoLink}>Auto-Link Programmes</button>
                                    <button type="button" className={button} onClick={() => {
                                        const header = 'name,program,mode,learnerCapacity,subjects,academicYear,addToTimetable';
                                        const rows = data.groups.map(row => [
                                            row.Name, row.Programme, row.Mode, row.Learners, row.Subjects || '', setupYear, 'true',
                                        ].map(value => `"${value.replace(/"/g, '""')}"`).join(','));
                                        downloadCsv('class_groups_2027.csv', [header, ...rows].join('\n'));
                                    }}>{data.groups.length ? 'Export Class Groups' : 'Download CSV template'}</button>
                                </>}
                                {name === 'allocations' && <>
                                    <label className="text-sm font-medium">Programme to allocate
                                        <select className={fieldStyle} value={programmeScope} onChange={event => setProgrammeScope(event.target.value)}>
                                            <option value="">All 2027 programmes</option>
                                            {data.programmes.filter(row => row.AcademicYear === setupYear).map(row => <option key={row.Code} value={row.Code}>{row.Code}</option>)}
                                        </select>
                                    </label>
                                    <button type="button" className={primary} disabled={!data.groups.length || !data.teachers.length} onClick={autoAllocate}>Auto-Allocate</button>
                                    {!data.groups.length || !data.teachers.length ? <p className="w-full text-sm text-slate-600 dark:text-slate-300">Add class groups in step 4 and link teachers to programmes in step 6.</p> : null}
                                </>}
                            </div>
                        ))}
                        {stepNotice && <p role="status" className="text-sm text-slate-700 dark:text-slate-300">{stepNotice}</p>}
                        <div className={step.collections.length > 1 ? 'grid gap-3 lg:grid-cols-2' : ''}>
                            {step.collections.map(name => <div key={name} className="min-w-0">
                                <SetupTable name={name} data={data}
                                    onLinkSubject={(subject, codes) => setData(previous => ({
                                        ...previous,
                                        programmes: previous.programmes.map(programme => {
                                            const linked = new Set(splitValues(programme.SubjectCodes));
                                            if (codes.includes(programme.Code)) linked.add(subject.CourseCode);
                                            else linked.delete(subject.CourseCode);
                                            const names = new Map(previous.subjects.map(row => [row.CourseCode, row.CourseSubjectName]));
                                            return {
                                                ...programme,
                                                SubjectCodes: [...linked].join(';'),
                                                SubjectNames: [...linked].map(code => names.get(code) ?? code).join(';'),
                                            };
                                        }),
                                    }))}
                                    onChange={rows => { setData(previous => ({ ...previous, [name]: rows })); setNotice(''); setError(''); }} />
                            </div>)}
                        </div>
                        {summary && <>
                            <ul className="divide-y divide-slate-200 rounded-md border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
                                {setupSteps.slice(0, -1).map((item, index) => {
                                    const count = item.collections.reduce((total, name) => total + validation[name].length, 0);
                                    return <li key={item.title} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                                        <button type="button" className="font-medium text-brand-primary hover:underline dark:text-rose-300" onClick={() => selectStep(index)}>{item.title}</button>
                                        <span>{count ? `${count} to review` : 'Ready'}</span>
                                    </li>;
                                })}
                            </ul>
                            <button type="button" className={primary} disabled={!allReady || completed} onClick={() => void save(true)}>Complete Setup</button>
                            {saved.audit.length > 0 && <section className="border-t border-slate-200 pt-4 dark:border-slate-700">
                                <h4 className="text-sm font-semibold">Save history</h4>
                                <ul className="mt-2 space-y-1 text-sm text-slate-600 dark:text-slate-300">
                                    {saved.audit.map(entry => <li key={entry.version}>{entry.action} version {entry.version} · {new Date(entry.at).toLocaleString()}</li>)}
                                </ul>
                            </section>}
                        </>}
                        {!summary && <div className="flex justify-end">
                            <button type="button" className={button} onClick={() => selectStep(stepIndex + 1)}>Next · {setupSteps[stepIndex + 1].title}</button>
                        </div>}
                    </fieldset>}
                </section>
            </div>
        </div>
    );
}
