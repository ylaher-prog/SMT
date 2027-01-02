import {planSubjectRemovals} from '../utils/subjectRecordLinks';
import SubjectRemoval, {RemovalPreview} from './SubjectRemoval';
import { electiveColours } from '../utils/electiveColours';
import SubjectTypes from './SubjectTypes';
import GroupMerges from './GroupMerges';
import { ElectiveGroups } from './ElectiveGroups';
import { WorkspaceFilters } from './WorkspaceFocus';
import { curriculumColourKey, updateCurriculum } from '../utils/curriculumCodes';
import DepartmentSubjectPicker from './DepartmentSubjectPicker';
import { academicAllocationsChanged, academicSetupChanged, defaultSetupId, localSetupKey, readLocalSetup, type SetupMetadata } from '../utils/setupCatalogue';
import { csvError, CsvImportError, type CsvIssue } from '../utils/csvIssues';
import { trackSetupCsv } from '../utils/setupCsvSource';
import SetupCsvPreview from './SetupCsvPreview';
import { readCsv } from '../utils/readCsv';
import SubjectPeriodsFields, { type SubjectPeriodInput } from './SubjectPeriodsFields';
import GroupFields2027 from './GroupFields2027';
import MultiSelectFilter from './MultiSelectFilter';
import SettingsDeleteDialog, { DeletionImpact, DeleteDialogActions } from './SettingsDeleteDialog';
import { setupEntryRemoval } from '../utils/setupRemovalImpact';
import { updateProgramme } from '../utils/programmeCodes';
import { useSaveFeedback } from './SaveFeedback';
import ProgrammeRules2027 from './ProgrammeRules2027';
import { AcademicColourLabel } from './AcademicColours';
import AcademicColourPicker from './AcademicColourPicker';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
    subjectTypeOptions, baseItemRemovalBlockers, canHeadPhase, clearGradesAndLinks, clearSubjectsAndLinks, checkSetup, defaultTeacherLearnerLimit, employmentStatuses, gradeReferences, phaseCurricula, phaseHeadTeachers, teachingOptions, setupSavePayload, removeCurriculum, removeGrade, initialSetup2027, normalizeAcademicSetup, setup2027Path, setupCollections, setupSteps, configuredSetupYear, splitValues, periodLimits, programmeModes, synchronizeProgrammes, teacherAge, teacherLearnerRanges, validReportingLine, validTeacherEmail,
    type BaseItemCollection, type CollectionName, type Setup2027, type SetupData, type SetupRow,
} from '../utils/academicSetup2027';
import { linkSetupRecords, subjectMatchesProgramme, updateSetupLinks } from '../utils/allocation2027';
import { importSetupTableCsv, nativeImportLabel, writeSetupTableCsv } from '../utils/setupTableCsv2027';
import { hierarchyRoot, reportingPositionLabels, updateHierarchyPosition } from '../utils/hierarchy2027';
import { setupViewColumns } from './setupTableColumns2027';
import SettingsActions from './SettingsActions';
import SettingsDialog from './SettingsDialog';
import { CheckIcon, TrashIcon } from './Icons';

const button = 'rounded-md border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800';
const primary = 'rounded-md bg-brand-navy px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-brand-primary';
const fieldStyle = 'mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800';

function PhaseHeadSelect({ teachers, value, onChange }: { teachers: SetupRow[]; value: string; onChange: (code: string) => void }) {
    return <select className={fieldStyle} disabled={!teachers.length}
        value={teachers.some(teacher => teacher.Code === value) ? value : ''} onChange={event => onChange(event.target.value)}>
        <option value="">{teachers.length ? 'Select a Phase Head' : 'No eligible Phase Head teachers'}</option>
        {teachers.map(teacher => <option key={teacher.Code} value={teacher.Code}>{teacher.Name} · {teacher.Code}</option>)}
    </select>;
}

const collectionLabels: Record<BaseItemCollection, string> = {
    years: 'Academic years', curricula: 'Curricula', grades: 'Grades', modes: 'Delivery modes',
};
const recordLabels: Record<CollectionName, string> = {
    years: 'academic year', curricula: 'curriculum', grades: 'grade', modes: 'delivery mode',
    programmes: 'programme', subjects: 'subject', departments: 'subject department',
    groups: 'group', positions: 'position', phases: 'phase', teachers: 'teacher', allocations: 'allocation',
};
const isBaseItem = (name: CollectionName): name is BaseItemCollection => Object.hasOwn(collectionLabels, name);
const teacherFormSections = [
    { title: 'Teacher details', fields: ['Name', 'Email', 'Code', 'Gender', 'DateOfBirth'] },
    { title: 'Employment', fields: ['Position', 'Status', 'HeadDepartments', 'JoinDate'] },
    { title: 'Teaching assignments', fields: ['Phases', 'Departments', 'TeachingSubjects'] },
    { title: 'Workload', fields: ['MaxLearners'] },
] as const;

const pageSize = 12;
const baseItemColumns = new Intl.Collator(undefined, { numeric: true });
const compactButton = 'inline-flex items-center rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800';
const menuButton = 'rounded-md px-3 py-2 text-left text-sm hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800';
const tableInput = 'w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-900';

type SaveResult = { ok: true } | { ok: false; message: string };
type EntryRemoval = SaveResult & { confirmation?: string };
type SetupEditor = { index: number; row: SetupRow; departmentHead?: string };
type RemovableCollection = Exclude<CollectionName, 'programmes' | 'allocations'>;

function setupBulkBlockers(data: SetupData, collection: RemovableCollection) {
    if (isBaseItem(collection)) return baseItemRemovalBlockers(data, collection);
    if (collection === 'positions' || collection === 'phases') {
        const count = data.teachers.filter(row => collection === 'positions' ? row.Position : splitValues(row.Phases).length).length;
        if (count) return [`Teachers with linked ${collection} (${count})`];
    }
    return [];
}

async function readSavedSetup(response: Response): Promise<Setup2027> {
    if (response.redirected || response.status === 401) throw new Error('Sign in again to open Academic Setup.');
    const result = await response.json().catch(() => undefined);
    if (!response.ok) throw new Error(result?.error ||
        (response.status === 413 ? 'This setup is too large to save.' : 'Academic Setup is unavailable. Try again.'));
    if (!result) throw new Error('SMT could not read the save response. Refresh the page to check whether the change went through.');
    return normalizeAcademicSetup(result);
}

function SetupTable({ saveUnlinks, popup, teacherRequest, name, data, busy, onChange, onSavePosition, onSaveProgramme, onSaveCurriculum, onImport, validateImport, onRemoveEntry, onRemoveAll, downloadCsv, actions }: {
    popup?: {code:string; close:()=>void; submit:(teachers:SetupRow[])=>Promise<SaveResult>};
    teacherRequest?: {code?:string; consumed:()=>void};
    name: CollectionName;
    data: SetupData;
    busy: boolean;
    onChange: (rows: SetupRow[], head?: { department: string; teacher: string; previousCode?: string }) => void;
    onSaveCurriculum: (row: SetupRow, previous?: SetupRow) => Promise<SaveResult>;
    onSavePosition: (row: SetupRow, previousCode?: string) => Promise<SaveResult>;
    onSaveProgramme: (row: SetupRow, previousCode?: string) => Promise<SaveResult>;
    onImport: (csv: string) => Promise<string[] | undefined>;
    validateImport: (rows: string[][]) => { summary?: string; issues?: CsvIssue[] };
    saveUnlinks?: (next:SetupData)=>Promise<SaveResult>;
    onRemoveEntry: (collection: CollectionName, row: SetupRow, replacement?: string) => Promise<EntryRemoval>;
    onRemoveAll: (collection: RemovableCollection, clearGradeLinks: boolean) => Promise<SaveResult>;
    downloadCsv: (name: string, csv: string) => void;
    actions?: ReactNode;
}) {
    const columns = Object.entries(setupCollections[name].fields);
    const electiveStyles=useMemo(()=>electiveColours(data),[data.subjects,data.electiveGroups]);
    const [confirmRemoveAll, setConfirmRemoveAll] = useState(false);
    const [removalResult, setRemovalResult] = useState<SaveResult>();
    const [query, setQuery] = useState('');
    const [recentGrades, setRecentGrades] = useState<ReadonlySet<string>>(new Set());
    const periodField = name === 'subjects' ? 'Periods' : name === 'teachers' ? 'MaxPeriods' : undefined;
    const [weeklyPeriods, setWeeklyPeriods] = useState<SubjectPeriodInput[]>([]);
    const [page, setPage] = useState(0);
    const [replacementGrade, setReplacementGrade] = useState('');
    const [entryRemoval, setEntryRemoval] = useState<EntryRemoval>();
    const [entryToRemove, setEntryToRemove] = useState<SetupRow>();
    const [removing, setRemoving] = useState(false);
    const [editor, setEditor] = useState<SetupEditor>();
    const viewColumns = useMemo(() => setupViewColumns(name, data), [name, data]);
    const removalImpact = entryToRemove && setupEntryRemoval(data, name, entryToRemove, replacementGrade || undefined);
    const replacingGrade = name === 'grades' && entryToRemove && gradeReferences(data, entryToRemove.Grade).length > 0;
    const gradeBlockers = confirmRemoveAll && name === 'grades' ? baseItemRemovalBlockers(data, 'grades') : [];
    const clearGradeLinks = gradeBlockers.length > 0;
    const deletesRecords = name === 'subjects' || name === 'groups' || name === 'teachers';
    const canRemoveAll = name !== 'programmes' && name !== 'allocations';
    const removeAllLabel = 'Remove all';
    const recordLabel = recordLabels[name];
    const title = isBaseItem(name) ? collectionLabels[name] : setupSteps.find(step => step.collections.includes(name))?.title ?? name;
    const bulkBlockers = confirmRemoveAll && canRemoveAll ? setupBulkBlockers(data, name) : [];
    const bulkBlocked = bulkBlockers.length > 0 && !clearGradeLinks;
    const [filters, setFilters] = useState<Record<string, string>>({});
    const [showFilters, setShowFilters] = useState(false);
    const [sort, setSort] = useState<{ key: string; direction: 'ascending' | 'descending' }>();
    const filterColumns = viewColumns.filter(column => column.filter);
    const options = useMemo(() => Object.fromEntries(filterColumns.map(column => [column.key, [...new Set(
        data[name].flatMap(row => column.list ? splitValues(column.value(row)) : [column.value(row)]).filter(Boolean),
    )].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))])), [data, name, viewColumns]);
    const term = query.trim().toLowerCase();
    const rows = data[name].map((row, index) => ({ row, index })).filter(({ row }) =>
        (!term || viewColumns.some(column => column.value(row).toLowerCase().includes(term))) &&
        filterColumns.every(column => {
            const filter = filters[column.key];
            if (!filter) return true;
            const value = column.value(row);
            return column.list ? splitValues(value).includes(filter) : value === filter;
        }));
    const firstColumn = viewColumns[0];
    const activeSort = sort ?? (isBaseItem(name) && !recentGrades.size
        ? { key: firstColumn.key, direction: 'ascending' as const } : undefined);
    const sortColumn = viewColumns.find(column => column.key === activeSort?.key);
    if (activeSort && sortColumn) rows.sort((a, b) => {
        const left = sortColumn.value(a.row);
        const right = sortColumn.value(b.row);
        const result = sortColumn.numeric ? Number(left) - Number(right) : baseItemColumns.compare(left, right);
        return activeSort.direction === 'ascending' ? result : -result;
    });
    if (!sortColumn && name === 'grades' && recentGrades.size) {
        rows.sort((left, right) => Number(recentGrades.has(right.row.Grade)) - Number(recentGrades.has(left.row.Grade)));
    }
    const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
    const currentPage = Math.min(page, pageCount - 1);
    const pageRows=rows.slice(currentPage*pageSize,(currentPage+1)*pageSize);
    const [picked,setPicked]=useState(new Set<SetupRow>());
    const [batch,setBatch]=useState<{source:SetupData;plan:ReturnType<typeof planSubjectRemovals>;label:string;count:number}>();
    const [batchError,setBatchError]=useState('');
    const selectable=name==='subjects' && !!saveUnlinks;
    const chosen=selectable?data.subjects.filter(s=>picked.has(s)):[];
    const hidden=chosen.length-rows.filter(({row})=>picked.has(row)).length;
    const checked=pageRows.filter(({row})=>picked.has(row)).length;
    function toggleSubjects(items:SetupRow[],include:boolean) {
        const next=new Set(picked);
        for(const row of items) include?next.add(row):next.delete(row);
        setPicked(next);
        setBatchError('');
        setEntryRemoval(undefined);
    }
    function selectFilteredSubjects() {
        // Snapshot exactly the current results, excluding selections hidden by filters.
        setPicked(new Set(rows.map(({row})=>row)));
        setBatchError('');
        setEntryRemoval(undefined);
    }
    function reviewSelection() {
        try {
            const count=chosen.length;
            const label=count===1?chosen[0].CourseSubjectName+' ('+chosen[0].CourseCode+')':count+' subjects';
            setBatch({source:data,plan:planSubjectRemovals(data,chosen),count,label});
        } catch(e) {setBatchError(e instanceof Error?e.message:'Check the selected subjects.');}
    }
    const filtering = Boolean(term) || Object.values(filters).some(Boolean);
    const activeFilters = Object.values(filters).filter(Boolean).length;
    const importControl = useRef<HTMLInputElement>(null);
    const importRequest = useRef(0);
    const [preview, setPreview] = useState<{ filename: string; csv: string; rows: string[][]; lineNumbers: number[]; issues: CsvIssue[] }>();
    const previewValidation = useMemo(() => {
        if (!preview) return;
        const firstMalformedRow = preview.issues.find(issue => issue.row !== undefined)?.row;
        const rows = preview.rows.slice(0, firstMalformedRow);
        if (!rows.length && preview.issues.length) return { issues: preview.issues };
        try {
            const validation = validateImport(rows);
            return preview.issues.length ? { issues: [...preview.issues, ...(validation.issues ?? [])] } : validation;
        } catch (cause) {
            return { issues: [...preview.issues, csvError(cause)] };
        }
    }, [preview, validateImport]);
    const editing = Boolean(editor);
    const editedGrade = name === 'grades' && editor && editor.index >= 0 ? data.grades[editor.index]?.Grade : undefined;
    const gradeLinks = editedGrade ? gradeReferences(data, editedGrade) : [];
    const phaseNeedsSelections = name === 'phases' && editor && (!editor.row.Curricula || !editor.row.Programmes);
    const subjectProgrammes = name === 'subjects' && editor ? data.programmes.filter(programme =>
        splitValues(programme.SubjectCodes).includes(editor.row.CourseCode?.trim()) || subjectMatchesProgramme(data, editor.row, programme)) : [];

    const primaryField = setupCollections[name].primary;
    const automated = name === 'programmes' && Boolean(data.programmeRules?.length);
    const managed = automated && editor && programmeModes(data, editor.row) !== undefined;
    const curriculumIds = useMemo(() => new Map(data.curricula.map(row => [row.CurriculumName, curriculumColourKey(row)])), [data.curricula]);
    const positionLabels = useMemo(() => reportingPositionLabels(data.positions), [data.positions]);
    const departmentHeadPositions = useMemo(() => new Set(data.positions
        .filter(position => position.CanHeadDepartment === 'Yes').map(position => position.Code)), [data.positions]);
    const eligibleDepartmentHeads = name === 'departments'
        ? data.teachers.filter(teacher => departmentHeadPositions.has(teacher.Position)) : [];
    const phaseHeads = useMemo(() => phaseHeadTeachers(data), [data.positions, data.teachers]);
    const positionParents = useMemo(() => new Map(data.positions.map(row => [row.Code, row.Manager])), [data.positions]);
    const references: Record<string, [CollectionName, string]> = {
        AcademicYear: ['years', 'Year'], Curriculum: ['curricula', 'CurriculumName'], Grade: ['grades', 'Grade'],
        Programme: ['programmes', 'Code'], Mode: ['modes', 'Mode'], Position: ['positions', 'Code'],
        Manager: ['positions', 'Code'],
    };
    const listReferences: Record<string, [CollectionName, string, string]> = {
        Departments: ['departments', 'Code', 'Name'],
        TeachingSubjects: ['subjects', 'CourseCode', 'CourseSubjectName'],
        SubjectCodes: ['subjects', 'CourseCode', 'CourseSubjectName'],
        Subjects: ['subjects', 'CourseCode', 'CourseSubjectName'],
        Curricula: ['curricula', 'CurriculumName', 'CurriculumName'],
        Grades: ['grades', 'Grade', 'Grade'],
        Programmes: ['programmes', 'Code', 'ProgramName'], Phases: ['phases', 'Code', 'Name'],
    };
    async function saveRow(event: FormEvent) {
        event.preventDefault();
        if (!editor) return;
        const row = Object.fromEntries(columns.map(([key]) => [key, (editor.row[key] ?? '').trim()]));
        if (name === 'teachers' && row.Email && !validTeacherEmail(row.Email)) {
            setEntryRemoval({ ok: false, message: 'Enter a valid email address.' });
            return;
        }
        if (name === 'teachers' && row.DateOfBirth && teacherAge(row.DateOfBirth) === undefined) {
            setEntryRemoval({ ok: false, message: 'Enter a valid date of birth on or before today.' });
            return;
        }
        if (name === 'groups' && editor.index < 0) row.Code = crypto.randomUUID();
        if (name === 'curricula') {
            setEntryRemoval(undefined);
            const result = await onSaveCurriculum(row, data.curricula[editor.index]);
            if (result.ok) setEditor(undefined);
            else setEntryRemoval(result);
            return;
        }
        if (name === 'positions') {
            setEntryRemoval(undefined);
            const result = await onSavePosition(row, data.positions[editor.index]?.Code);
            if (result.ok) setEditor(undefined);
            else setEntryRemoval(result);
            return;
        }
        if (periodField) row[periodField] = weeklyPeriods.map(entry => `${entry.mode}:${entry.periods}`).join(';');
        if (name === 'teachers' && (row.Phases || data.teachers[editor.index]?.Phases)) row.Programmes = '';
        if (name === 'teachers' && !departmentHeadPositions.has(row.Position)) {
            row.HeadDepartments = '';
        }
        if (name === 'phases') {
            if (phaseNeedsSelections) return;
            const codes = new Set(splitValues(row.Programmes));
            row.Grades = [...new Set(data.programmes.filter(programme => codes.has(programme.Code)).map(programme => programme.Grade).filter(Boolean))].join(';');
        }
        if (name === 'programmes') {
            const subjects = new Map(data.subjects.map(subject => [subject.CourseCode, subject.CourseSubjectName]));
            row.SubjectNames = splitValues(row.SubjectCodes).map(code => subjects.get(code) ?? code).join(';');
            setEntryRemoval(undefined);
            const result = await onSaveProgramme(row, data.programmes[editor.index]?.Code);
            if (result.ok) setEditor(undefined);
            else setEntryRemoval(result);
            return;
        }
        if (popup) {
            const result = await popup.submit(data.teachers.map((item,i)=>i===editor.index ? row : item));
            if (result.ok) popup.close();
            else setEntryRemoval(result);
            return;
        }
        onChange(editor.index < 0 ? [...data[name], row] : data[name].map(
            (item, index) => index === editor.index ? row : item,
        ), name === 'departments' ? { department: row.Code, teacher: editor.departmentHead ?? '', previousCode: data.departments[editor.index]?.Code } : undefined);
        setEditor(undefined);
    }

    function openEditor(index: number, row: SetupRow) {
        if (periodField) setWeeklyPeriods([...periodLimits(row[periodField])].map(([mode, periods]) => ({ mode, periods: String(periods) })));
        setReplacementGrade('');
        setEntryRemoval(undefined);
        const fields = name === 'positions' ? { ...row, CanHeadPhase: index >= 0 && canHeadPhase(row) ? 'Yes' : '' } :
            name === 'phases' ? { ...row, Curricula: phaseCurricula(row, data.programmes).join(';') } : row;
        setEditor({ index, row: fields,
            departmentHead: eligibleDepartmentHeads.find(teacher => splitValues(teacher.HeadDepartments).includes(row.Code))?.Code });
    }

    useEffect(()=>{
        if (!popup) return;
        const index = data.teachers.findIndex(row=>row.Code===popup.code);
        if (index>=0) openEditor(index,data.teachers[index]);
    },[popup?.code]);

    useEffect(()=>{
        if (name!=='teachers' || !teacherRequest || busy) return;
        const index = data.teachers.findIndex(row=>row.Code===teacherRequest.code);
        if (index>=0) openEditor(index,data.teachers[index]);
        teacherRequest.consumed();
    },[teacherRequest,name,busy]);

    async function openImportPreview(upload: File) {
        const request = ++importRequest.current;
        setRemovalResult(undefined);
        try {
            if (upload.size > 192 * 1024) throw new Error('Choose a CSV smaller than 192 KB.');
            const csv = await upload.text();
            const lineNumbers: number[] = [];
            const issues: CsvImportError[] = [];
            const rows = readCsv(csv, ',', true, lineNumbers, issues);
            if (request === importRequest.current) setPreview({ filename: upload.name, csv, rows, lineNumbers, issues });
        } catch (cause) {
            if (request === importRequest.current) setPreview({ filename: upload.name, csv: '', rows: [], lineNumbers: [],
                issues: [csvError(cause)] });
        }
    }

    async function confirmImport() {
        if (!preview || !previewValidation || previewValidation.issues?.length) return;
        setPreview(undefined);
        const addedGrades = await onImport(preview.csv);
        if (!addedGrades) return;
        setQuery('');
        setFilters({});
        setSort(undefined);
        setPage(0);
        setRecentGrades(new Set(addedGrades));
    }

    function renderEditorField(editor: SetupEditor, key: string, label: string) {
        const listReference = listReferences[key];
        const reference = key !== primaryField && references[key];
        const value = editor.row[key] ?? '';
        const fixed = Boolean(managed && ['AcademicYear', 'Curriculum', 'Grade'].includes(key)) ||
            (key === 'Grade' && gradeLinks.length > 0);
        const update = (next: string) => {
            const row = { ...editor.row, [key]: next };
            if (name === 'phases' && key === 'Curricula') {
                const selected = new Set(splitValues(next));
                const codes = new Set(splitValues(row.Programmes));
                row.Programmes = data.programmes.filter(programme => codes.has(programme.Code) && selected.has(programme.Curriculum))
                    .map(programme => programme.Code).join(';');
            }
            if (name === 'teachers' && next !== value) {
                if (key === 'Position' && !departmentHeadPositions.has(next)) row.HeadDepartments = '';
                const headChanged = row.Phases && row.HeadDepartments !== editor.row.HeadDepartments;
                if (key === 'Phases' || key === 'Departments' || headChanged) {
                    const {departments, subjects} = teachingOptions(data,row);
                    if (key === 'Phases') row.Departments = splitValues(row.Departments)
                        .filter(code => departments.some(d => d.Code === code)).join(';');
                    row.TeachingSubjects = splitValues(row.TeachingSubjects).filter(code => subjects.has(code)).join(';');
                }
            }
            setEditor({ ...editor, row });
        };
        if (name === 'subjects' && key === 'Type') {
            return <label key={key} className="text-sm font-medium">{label}
                <select className={fieldStyle} value={value.trim()} onChange={event => update(event.target.value)}>
                    <option value="">Select subject type</option>
                    {subjectTypeOptions(data).map(type =>
                        <option key={type} value={type}>{type}</option>)}
                </select>
            </label>;
        }
        if (name === 'phases' && key === 'Lead') return <div key={key}>
            <label className="text-sm font-medium">Phase Head
                <PhaseHeadSelect teachers={phaseHeads} value={value} onChange={update} />
            </label>
            {!phaseHeads.length && <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Enable Can head phases for a position in Hierarchy, then assign that position to a teacher.
            </p>}
        </div>;
        const source = reference && data[reference[0]];
        const options = key === 'Manager' && source
            ? source.filter(row => validReportingLine(positionParents, data.positions[editor.index]?.Code ?? '', row.Code))
            : source || [];
        const optionLabel = (row: SetupRow, code: string) => {
            if (key === 'Manager') return positionLabels.get(code) ?? code;
            const display = row.Name ?? row.ProgramName ?? row.CourseSubjectName ?? row[listReference?.[2] ?? ''];
            return display && display !== code ? `${code} · ${display}` : code;
        };
        if (name === 'positions' && (key === 'CanHeadDepartment' || key === 'CanHeadPhase')) return <label key={key} className="flex items-center gap-2 self-end py-2 text-sm font-medium">
            <input type="checkbox" checked={value === 'Yes'} onChange={event => update(event.target.checked ? 'Yes' : '')} />
            {label}
        </label>;
        if (name === 'teachers' && key === 'HeadDepartments') {
            if (!departmentHeadPositions.has(editor.row.Position)) return null;
            const assigned = new Set(data.teachers.filter((_, index) => index !== editor.index)
                .flatMap(teacher => splitValues(teacher.HeadDepartments)));
            const departments = data.departments.filter(department => !assigned.has(department.Code));
            const emptyLabel = data.departments.length ? 'All departments already have a head' : 'Create a subject department first';
            return <div key={key}><MultiSelectFilter label={label} field disabled={!departments.length} emptyLabel={!departments.length ? emptyLabel : undefined}
                options={departments.map(department => ({ id: department.Code, name: optionLabel(department, department.Code) }))}
                selected={splitValues(value)} onChange={values => update(values.join(';'))} /></div>;
        }
        if (name === 'teachers' && key === 'MaxLearners') return <div key={key}>
            <label className="text-sm font-medium">{label}
                <select className={fieldStyle} value={value} aria-describedby="teacher-learner-limit"
                    onChange={event => update(event.target.value)}>
                    <option value="">Use default ({defaultTeacherLearnerLimit})</option>
                    {value && !teacherLearnerRanges.has(value) && <option value={value}>{value} (existing limit)</option>}
                    {[...teacherLearnerRanges.keys()].map(range => <option key={range} value={range}>{range}</option>)}
                </select>
            </label>
            <p id="teacher-learner-limit" className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Auto-Allocate uses the upper end of the range. 500+ has no learner limit.
            </p>
        </div>;
        if (name === 'teachers' && key === 'Status') return <label key={key} className="text-sm font-medium">{label}
            <select className={fieldStyle} value={value} onChange={event => update(event.target.value)}>
                <option value="">Select employment status</option>
                {value && !employmentStatuses.includes(value) && <option value={value}>{value}</option>}
                {employmentStatuses.map(status => <option key={status} value={status}>{status}</option>)}
            </select>
        </label>;
        if (name === 'teachers' && key === 'Gender') return <label key={key} className="text-sm font-medium">{label}
            <select className={fieldStyle} value={value === 'Male' || value === 'Female' ? value : ''} onChange={event => update(event.target.value)}>
                <option value="">Select gender</option><option>Male</option><option>Female</option>
            </select>
        </label>;
        if (name === 'teachers' && key === 'Email') return <label key={key} className="text-sm font-medium">{label}
            <input type="email" className={fieldStyle} value={value} maxLength={254} onChange={event => update(event.target.value)} />
        </label>;
        if (name === 'teachers' && (key === 'JoinDate' || key === 'DateOfBirth')) return <div key={key}>
            <label className="text-sm font-medium">{label}
                <input type="date" className={fieldStyle} value={value} aria-describedby={`teacher-${key}-format`}
                    onChange={event => update(event.target.value)} />
            </label>
            <p id={`teacher-${key}-format`} className="mt-1 text-xs text-slate-600 dark:text-slate-300">Optional · YYYY-MM-DD</p>
            {key === 'DateOfBirth' && <p aria-live="polite" className="mt-1 text-sm font-medium">Age {teacherAge(value) ?? '—'}</p>}
        </div>;
        if (name === 'teachers' && key === 'Departments') {
            const {departments} = teachingOptions(data,editor.row);
            return <div key={key}><MultiSelectFilter label={label} field disabled={!departments.length}
                emptyLabel={!editor.row.Phases ? 'Select phases first' : !departments.length ? 'No linked departments' : undefined}
                options={departments.map(row=>({id:row.Code,name:optionLabel(row,row.Code)}))}
                selected={splitValues(value)} onChange={values=>update(values.join(';'))} /></div>;
        }
        if (name === 'teachers' && key === 'TeachingSubjects') {
            const phases = editor.row.Phases ?? '';
            const {subjects:allowed} = teachingOptions(data,editor.row);
            const options = data.subjects.filter(row => allowed.has(row.CourseCode));
            return <div key={key}><MultiSelectFilter label={label} field disabled={!options.length}
                emptyLabel={!phases ? 'Select phases first' : !options.length ? 'Select a linked department first' : undefined}
                options={options.map(row => ({ id: row.CourseCode, name: optionLabel(row, row.CourseCode) }))}
                selected={splitValues(value)} onChange={values => update(values.join(';'))} /></div>;
        }
        if (name === 'departments' && key === 'Subjects') {
            const assigned = new Set(data.departments.filter((_, index) => index !== editor.index).flatMap(department => splitValues(department.Subjects)));
            return <div key={key} className="space-y-3 md:col-span-2">
                <label className="block max-w-md text-sm font-medium">Department head
                    <select className={fieldStyle} value={editor.departmentHead ?? ''} disabled={!eligibleDepartmentHeads.length}
                        onChange={event => setEditor({ ...editor, departmentHead: event.target.value })}>
                        <option value="">{eligibleDepartmentHeads.length ? 'Unassigned' : 'No eligible teachers'}</option>
                        {eligibleDepartmentHeads.map(teacher => <option key={teacher.Code} value={teacher.Code}>
                            {teacher.Name} · {teacher.Code}
                        </option>)}
                    </select>
                </label>
                <DepartmentSubjectPicker subjects={data.subjects.filter(subject => !assigned.has(subject.CourseCode))}
                    selected={splitValues(value)} onChange={values => update(values.join(';'))} />
            </div>;
        }
        if (listReference) {
            const [collection, keyField] = listReference;
            const curricula = new Set(splitValues(editor.row.Curricula));
            const scoped = name === 'phases' && key === 'Programmes';
            const candidates = scoped ? data.programmes.filter(programme => programme.AcademicYear === configuredSetupYear(data) &&
                programmeModes(data, programme)?.length !== 0 && curricula.has(programme.Curriculum)) : data[collection];
            return <div key={key}><MultiSelectFilter label={label} field disabled={(scoped && !curricula.size) || (key === 'Departments' && !candidates.length)}
                emptyLabel={scoped && !curricula.size ? 'Select curricula first' :
                    key === 'Departments' && !candidates.length ? 'Create a subject department first' : undefined}
                colourKind={key === 'Curricula' ? 'curriculum' : key === 'Phases' ? 'phase' : undefined}
                options={candidates.map(row => ({ id: row[keyField], name: optionLabel(row, row[keyField]), colourValue: row.ID }))}
                selected={splitValues(value)} onChange={values => update(values.join(';'))} /></div>;
        }
        return <label key={key} className="text-sm font-medium">{key === 'Manager' ? 'Reports to' : name === 'curricula' && key === 'ID' ? 'Curriculum code' : label}
            {fixed ? <input className={fieldStyle} readOnly value={value} /> : reference ? <select className={fieldStyle} value={value} onChange={event => update(event.target.value)}>
                <option value="">{key === 'Manager' ? hierarchyRoot : `Select ${label.toLowerCase()}`}</option>
                {value && !options.some(row => row[reference[1]] === value) && <option value={value}>{value}</option>}
                {options.map((row, index) => <option key={index} value={row[reference[1]]}>{optionLabel(row, row[reference[1]])}</option>)}
            </select> : <input className={fieldStyle} value={value} maxLength={2400}
                required={key === primaryField || key === 'CurriculumName' || (name === 'positions' && key === 'Name')} onChange={event => update(event.target.value)} />}
        </label>;
    }

    const weeklyPeriodFields = periodField && <SubjectPeriodsFields modes={data.modes.map(row => row.Mode)}
        entries={weeklyPeriods} onChange={setWeeklyPeriods} teacherLimits={name === 'teachers'} />;

    function closeEditor() {
        if (popup) return popup.close();
        setEditor(undefined);
        setEntryRemoval(undefined);
    }

    function requestRemoval(row: SetupRow) {
        setReplacementGrade('');
        setEntryRemoval(undefined);
        setEntryToRemove(row);
    }

    const editorForm = editor && (
        <form onSubmit={saveRow}>
            {name === 'groups' && <GroupFields2027 data={data} row={editor.row} onChange={row => setEditor({ ...editor, row })} />}
            {name === 'teachers' && <div className="space-y-5">
                {teacherFormSections.map(({ title, fields }) => <fieldset key={title} className="min-w-0 border-t border-slate-200 pt-3 dark:border-slate-700">
                    <legend className="pr-2 text-sm font-semibold">{title}</legend>
                    <div className="grid gap-3 md:grid-cols-2">
                        {fields.map(key => renderEditorField(editor, key, setupCollections.teachers.fields[key]))}
                    </div>
                    {title === 'Employment' && editor.row.Position && !departmentHeadPositions.has(editor.row.Position) &&
                        <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">To make this position eligible to head a department, enable Can head subject departments in Hierarchy.</p>}
                    {title === 'Workload' && <div className="mt-3">{weeklyPeriodFields}</div>}
                </fieldset>)}
            </div>}
            {name !== 'teachers' && name !== 'groups' && <div className={`grid gap-3 ${isBaseItem(name) ? '' : 'md:grid-cols-2'}`}>
                {columns.filter(([key]) => key !== 'SubjectNames' && key !== 'SourceCode' &&
                    (name !== 'phases' || key !== 'Grades') &&
                    (name !== 'subjects' || !['TeamName', 'TeamLeader', 'Periods'].includes(key)))
                    .map(([key, label]) => renderEditorField(editor, key, label))}
            </div>}
            {name === 'subjects' && <div className="mt-4">{weeklyPeriodFields}</div>}
            {name === 'subjects' && <div className="mt-4">
                <section aria-label="Programme links" className="space-y-2 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-700">
                    <h6 className="font-semibold">Programme links on save</h6>
                    {subjectProgrammes.length ? <ul className="flex max-h-32 flex-wrap gap-2 overflow-auto">
                        {subjectProgrammes.map(programme => <li key={programme.Code} className="rounded bg-slate-100 px-2 py-1 dark:bg-slate-800">
                            {programme.ProgramName || programme.Code}
                        </li>)}
                    </ul> : <p>{editor.row.Curricula && editor.row.Grades
                        ? 'No generated programme matches these selections.'
                        : 'Select a curriculum and grade to see matching programmes.'}</p>}
                </section>
            </div>}
            {gradeLinks.length > 0 && <div className="mt-4 space-y-2">
                <p className="text-sm">This grade is used in {gradeLinks.join(', ')}. Choose a replacement to move the links and remove the old grade.</p>
            </div>}
            {entryRemoval?.ok === false && <div className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                <p role="alert">{entryRemoval.message}</p>
            </div>}
            <div className="mt-4 flex flex-wrap gap-2">
                <button className={primary} type="submit" disabled={gradeLinks.length > 0 || Boolean(phaseNeedsSelections)}>{`Save ${recordLabel}`}</button>
                <button className={button} type="button" onClick={closeEditor}>Cancel</button>
                {!popup && editor.index >= 0 && !managed && <button className={button} type="button" aria-haspopup="dialog"
                    onClick={() => requestRemoval(data[name][editor.index])}>{gradeLinks.length ? 'Replace and remove grade' : `Remove ${recordLabel}`}</button>}
            </div>
        </form>
    );

    if (popup) return <SettingsDialog title="Edit teacher" busy={busy} onClose={closeEditor}>
        <fieldset disabled={busy}>{editorForm ?? 'Teacher unavailable.'}</fieldset>
    </SettingsDialog>;

    return (
        <section aria-label={title} className="min-w-0 rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                {isBaseItem(name)
                    ? <h4 className="font-semibold">{title}</h4>
                    : <p className="text-sm text-slate-600 dark:text-slate-300">{data[name].length} {data[name].length === 1 ? 'entry' : 'entries'}</p>}
                <div className="flex flex-wrap gap-2">
                    <input ref={importControl} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1}
                        aria-label={nativeImportLabel(name) ?? `Import ${title} CSV`}
                        onChange={event => {
                            const upload = event.currentTarget.files?.[0];
                            event.currentTarget.value = '';
                            if (upload) void openImportPreview(upload);
                        }} />
                    <SettingsActions label="CSV">
                        <button type="button" className={menuButton} onClick={() => importControl.current?.click()}>Import CSV</button>
                        <button type="button" className={menuButton} disabled={!rows.length} onClick={() => downloadCsv(`${name}-${data.academicYear ? configuredSetupYear(data).replace(/[^a-z0-9-]+/gi, '-').toLowerCase() : '2027'}.csv`, writeSetupTableCsv(name, rows.map(item => item.row), data))}>
                            {filtering ? 'Export filtered CSV' : 'Export CSV'}
                        </button>
                        <button type="button" className={menuButton} onClick={() => downloadCsv(`${name}-template.csv`, writeSetupTableCsv(name, []))}>Template</button>
                    </SettingsActions>
                    {!automated && <button type="button" className={primary} onClick={() => {
                        setRemovalResult(undefined);
                        openEditor(-1, {});
                    }} aria-haspopup="dialog">{`Add ${recordLabel}`}</button>}
                    {canRemoveAll && <button type="button" className={`${compactButton} text-red-700 dark:text-red-300`}
                        disabled={!data[name].length || editing} onClick={() => {
                            setRemovalResult(undefined);
                            setConfirmRemoveAll(true);
                        }}>{removeAllLabel}</button>}
                </div>
            </div>
            {preview && <SetupCsvPreview filename={preview.filename} rows={preview.rows} lineNumbers={preview.lineNumbers} {...previewValidation}
                onClose={() => setPreview(undefined)} onConfirm={() => void confirmImport()} />}
            {name === 'grades' && data.programmes.some(row => !row.Grade) && <p className="border-b border-slate-200 px-4 py-3 text-sm dark:border-slate-700">
                {data.grades.length ? 'Assign the corrected grades to existing entries in Programmes.' :
                    'Import the corrected grades here, then assign them in Programmes.'}
            </p>}
            {removalResult && <p role={removalResult.ok ? 'status' : 'alert'} className={`border-b border-slate-200 px-4 py-3 text-sm dark:border-slate-700 ${removalResult.ok ? '' : 'text-red-800 dark:text-red-200'}`}>
                {removalResult.ok === true ? `${title} cleared.` : removalResult.message}
            </p>}
            {confirmRemoveAll && canRemoveAll && <SettingsDeleteDialog onClose={() => { setConfirmRemoveAll(false); setRemovalResult(undefined); }} busy={busy || removing}
                error={removalResult?.ok === false ? removalResult.message : undefined}
                title={`Remove all ${title.toLowerCase()}?`}
                removed={[clearGradeLinks
                    ? `Remove all ${data.grades.length} grades and clear grade links in ${gradeBlockers.join(', ')}? Programmes, subjects, classes and allocations are kept. Import the corrected grades, then assign the grade links again.`
                    : name === 'subjects'
                    ? `Delete every subject (${data.subjects.length}), including any hidden by filters? This clears subject links from programmes, class groups and teachers, and deletes all subject allocations (${data.allocations.length}). The programme, class group and teacher records are kept.`
                    : name === 'groups'
                    ? `Delete every group (${data.groups.length}), including any hidden by filters? This also deletes their allocations (${data.allocations.length}). You can then import new groups using the Groups template.`
                    : name === 'teachers'
                    ? `Delete every teacher (${data.teachers.length}), including any hidden by filters? This deletes their allocations (${data.allocations.length}) and clears Phase Head assignments (${data.phases.filter(phase => phase.Lead).length}). The phases and groups are kept.`
                    : `Remove all ${data[name].length} records in this table, including rows hidden by filters?`]}
                linked={name === 'subjects' ? [
                    `Programme subject links (${data.programmes.filter(row => row.SubjectCodes).length} programmes) · cleared`,
                    `Group subject links (${data.groups.filter(row => row.Subjects).length} groups) · cleared`,
                    `Teacher subject links (${data.teachers.filter(row => row.TeachingSubjects || row.LeadSubjects).length} teachers) · cleared`,
                    `Department subject links (${data.departments.filter(row => row.Subjects).length} departments) · cleared`,
                    `Allocations (${data.allocations.length}) · deleted`,
                ] : name === 'groups' ? [
                    `Programme links (${data.groups.filter(row => row.Programme).length} groups) · removed with the groups`,
                    `Allocations (${data.allocations.length}) · deleted`,
                ] : name === 'teachers' ? [
                    `Department memberships and head assignments (${data.teachers.filter(row => row.Departments || row.HeadDepartments).length} teachers) · removed with the teachers`,
                    `Phase Head assignments (${data.phases.filter(row => row.Lead).length}) · cleared`,
                    `Allocations (${data.allocations.length}) · deleted`,
                ]
                    : name === 'departments' ? [
                        `Teacher department memberships (${data.teachers.filter(row => row.Departments).length}) · cleared`,
                        `Department head assignments (${data.teachers.filter(row => row.HeadDepartments).length}) · cleared`,
                        `Department subject links (${data.departments.filter(row => row.Subjects).length}) · removed with the departments`,
                    ] : name === 'phases' ? [
                        ...bulkBlockers,
                        `Phase Head assignments (${data.phases.filter(row => row.Lead).length}) · removed with the phases`,
                        `Programme links (${data.phases.filter(row => row.Programmes).length} phases) · removed with the phases`,
                    ] : name === 'positions' ? [
                        ...bulkBlockers,
                        `Reporting lines (${data.positions.filter(row => row.Manager).length}) · removed with the positions`,
                    ] : bulkBlockers}
                blocked={bulkBlocked
                    ? 'Update the listed links before removing these records.' : undefined}
                confirmLabel={clearGradeLinks ? 'Clear grade links and remove all' : deletesRecords ? `Remove all ${name}` : 'Confirm remove all'} onConfirm={async () => {
                    setRemoving(true);
                    const result = await onRemoveAll(name, clearGradeLinks);
                    setRemoving(false);
                    setRemovalResult(result);
                    if (result.ok) {
                        setConfirmRemoveAll(false);
                        setQuery('');
                        setFilters({});
                        setPage(0);
                        setRecentGrades(new Set());
                    }
                }} />}
            <WorkspaceFilters label="Search and filters" count={activeFilters + (term ? 1 : 0)}>
            <div className="flex flex-wrap items-end gap-2 border-y border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/60">
                <label className="min-w-40 grow basis-44 text-xs font-medium">Search
                    <input type="search" placeholder={`Search ${title.toLowerCase()}`} className={`mt-1 ${tableInput}`}
                        value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} />
                </label>
                {filterColumns.length > 0 && <button type="button" className={button} aria-expanded={showFilters}
                    onClick={() => setShowFilters(value => !value)}>Filters{activeFilters > 0 && ` (${activeFilters})`}</button>}
                {filtering && <button type="button" className={compactButton}
                    onClick={() => { setFilters({}); setQuery(''); setPage(0); }}>Clear filters</button>}
            </div>
            {showFilters && <div aria-label="Table filters" className="flex flex-wrap items-end gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-700">
                {filterColumns.map(column => (
                    <label key={column.key} className="min-w-28 grow basis-28 text-xs font-medium">
                        {column.label}
                        <select className={`mt-1 ${tableInput}`} value={filters[column.key] ?? ''}
                            onChange={event => { setFilters({ ...filters, [column.key]: event.target.value }); setPage(0); }}>
                            <option value="">All</option>
                            {options[column.key]?.map(value => <option key={value}>{value}</option>)}
                        </select>
                    </label>
                ))}
            </div>}
            </WorkspaceFilters>
            {actions && <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-700">{actions}</div>}
            {(editor || entryToRemove) && <SettingsDialog compact={isBaseItem(name) || Boolean(removalImpact)} busy={busy || removing}
                title={removalImpact ? `Remove ${removalImpact.label}?` : `${editor?.index === -1 ? 'New' : 'Edit'} ${recordLabel}`}
                onClose={entryToRemove ? () => setEntryToRemove(undefined) : closeEditor}>
                {entryToRemove && name==='subjects' && saveUnlinks ?
                    <SubjectRemoval data={data} subject={data.subjects.find(s=>s.CourseCode===entryToRemove.CourseCode)??entryToRemove} busy={busy} save={saveUnlinks}
                        close={()=>setEntryToRemove(undefined)} done={confirmation=>{
                            setEntryRemoval({ok:true,confirmation});
                            setEntryToRemove(undefined);
                            setEditor(undefined);
                        }}/> : entryToRemove && removalImpact ? <>
                    <DeletionImpact {...removalImpact} error={entryRemoval?.ok === false ? entryRemoval.message : undefined} />
                    {replacingGrade && <label className="mt-4 block text-sm font-medium">Replacement grade
                        <select className={fieldStyle} value={replacementGrade} onChange={event => {
                            setReplacementGrade(event.target.value);
                            setEntryRemoval(undefined);
                        }}>
                            <option value="">Choose a replacement grade</option>
                            {data.grades.filter(row => row.Grade !== entryToRemove.Grade).map(row => <option key={row.Grade}>{row.Grade}</option>)}
                        </select>
                    </label>}
                    <DeleteDialogActions busy={busy || removing} blocked={Boolean(removalImpact.blocked)}
                        confirmLabel={name === 'curricula' ? 'Remove curriculum' : replacingGrade ? 'Confirm replacement and removal' : 'Confirm removal'}
                        onClose={() => setEntryToRemove(undefined)} onConfirm={async () => {
                            setRemoving(true);
                            const result = await onRemoveEntry(name, entryToRemove, replacementGrade || undefined);
                            setRemoving(false);
                            setEntryRemoval(result);
                            if (result.ok) {
                                setEntryToRemove(undefined);
                                setEditor(undefined);
                            }
                        }} />
                </> : editorForm}
            </SettingsDialog>}
            {selectable && <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2 text-sm dark:border-slate-700">
                <button type="button" className="font-medium text-teal-800 underline underline-offset-2 disabled:opacity-50 dark:text-teal-300"
                    disabled={busy || !rows.length || (!hidden && chosen.length===rows.length)} onClick={selectFilteredSubjects}>
                    Select all filtered subjects ({rows.length})
                </button>
                {hidden>0 && <span className="text-xs">Replaces selections outside filters</span>}
                <span role="status" aria-live="polite" className="font-semibold">{chosen.length} selected{hidden>0 && ' · '+hidden+' outside filters'}</span>
                {chosen.length>0 && <>
                    <button type="button" className="underline" disabled={busy} onClick={()=>toggleSubjects(chosen,false)}>Clear selection</button>
                    <button type="button" className="ml-auto rounded-md bg-red-700 px-3 py-2 font-semibold text-white" disabled={busy}
                        onClick={reviewSelection}>Auto-unlink and remove selected ({chosen.length})</button>
                </>}
                {batchError && <p role="alert" className="w-full text-red-700 dark:text-red-300">{batchError}</p>}
            </div>}
            {batch && selectable && saveUnlinks && <SettingsDialog title="Review subject removal" busy={busy} onClose={()=>setBatch(undefined)}>
                <RemovalPreview {...batch} data={data} busy={busy} save={saveUnlinks} close={()=>setBatch(undefined)}
                    done={confirmation=>{setPicked(new Set());setBatch(undefined);setEntryRemoval({ok:true,confirmation});}}/>
            </SettingsDialog>}
            {entryRemoval?.ok && entryRemoval.confirmation && <p role="status" className="border-b border-slate-200 px-4 py-3 text-sm dark:border-slate-700">{entryRemoval.confirmation}</p>}
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`${title} table`}>
                <table className="w-full text-left text-[0.925rem]">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        <tr>
                            {selectable && <th scope="col" className="w-10 pl-4">
                                <input type="checkbox" aria-label="Select subjects on this page" disabled={busy||!pageRows.length}
                                    checked={checked>0 && checked===pageRows.length}
                                    ref={input=>{if(input) input.indeterminate=checked>0 && checked<pageRows.length;}}
                                    onChange={e=>toggleSubjects(pageRows.map(r=>r.row),e.target.checked)}/>
                            </th>}
                            {viewColumns.map((column, index) => {
                                const direction = activeSort?.key === column.key ? activeSort.direction : undefined;
                                return <th key={column.key} scope="col" className="whitespace-nowrap px-4 py-3"
                                    aria-sort={direction}>
                                    <button type="button" className="inline-flex items-center gap-1.5 rounded text-left font-semibold hover:underline focus-visible:outline focus-visible:outline-2"
                                        title={`Sort ${column.label.toLowerCase()} ${direction === 'ascending' ? 'descending' : 'ascending'}`}
                                        onClick={() => {
                                            setSort({ key: column.key, direction: direction === 'ascending' ? 'descending' : 'ascending' });
                                            setPage(0);
                                        }}>
                                        {column.label}
                                        {(direction || (isBaseItem(name) && index === 0)) &&
                                            <span aria-hidden="true" className={direction ? 'text-brand-primary dark:text-rose-300' : 'text-slate-500'}>
                                                {direction === 'ascending' ? '↑' : direction === 'descending' ? '↓' : '↕'}
                                            </span>}
                                    </button>
                                </th>;
                            })}
                            <th scope="col" className="sticky right-0 whitespace-nowrap border-l border-slate-200 bg-slate-50 px-4 py-3 text-right font-semibold dark:border-slate-700 dark:bg-slate-800">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {pageRows.map(({ row, index }) => (
                            <tr key={index} style={name==='subjects'?electiveStyles.get(row.CourseCode)?.style:undefined} className="group align-top hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                                {selectable && <td className="pl-4 py-3.5">
                                    <input type="checkbox" aria-label={'Select '+row.CourseSubjectName+' · '+row.CourseCode}
                                        checked={picked.has(row)} disabled={busy} onChange={e=>toggleSubjects([row],e.target.checked)}/>
                                </td>}
                                {viewColumns.map((column, columnIndex) => {
                                    const value = column.value(row);
                                    const contents = column.list ? splitValues(value).join(', ') : value;
                                    const periods = (column.key === 'Periods' || column.key === 'MaxPeriods') ? [...periodLimits(value)] : [];
                                    return <td key={column.key} className={`max-w-64 px-4 py-3.5 ${column.numeric ? 'tabular-nums' : ''} ${columnIndex < 2 ? 'font-medium' : 'text-slate-700 dark:text-slate-300'}`}>
                                        {periods.length ? <span className="inline-flex flex-wrap gap-1 tabular-nums">
                                            {periods.map(([mode, count]) => <span key={mode} className="whitespace-nowrap">
                                                <AcademicColourLabel kind="mode" value={mode}>{`${mode}: ${count}`}</AcademicColourLabel>
                                            </span>)}
                                        </span> : name === 'phases' && column.key === 'Name' && contents
                                            ? <AcademicColourLabel kind="phase" value={row.Code}>{contents}</AcademicColourLabel>
                                            : column.key === 'Phases' && contents
                                            ? <span className="inline-flex flex-wrap gap-1">{splitValues(value).map(code =>
                                                <span key={code}><AcademicColourLabel kind="phase" value={code}>{code}</AcademicColourLabel></span>)}</span>
                                            : contents && (column.key === 'Curriculum' || column.key === 'CurriculumName' ||
                                            column.key === 'Curricula' || column.key === 'Mode' || (column.key === 'AllowedModes' && column.list))
                                            ? <span className="inline-flex flex-wrap gap-1">{(column.list ? splitValues(value) : [value]).map(label =>
                                                <span key={label}><AcademicColourLabel kind={column.key === 'Mode' || column.key === 'AllowedModes' ? 'mode' : 'curriculum'}
                                                    value={column.key === 'Mode' || column.key === 'AllowedModes' ? label : curriculumIds.get(label) ?? label}>{label}</AcademicColourLabel></span>)}</span>
                                            : contents || '—'}
                                    </td>;
                                })}
                                <td className="sticky right-0 whitespace-nowrap border-l border-slate-100 bg-white px-4 py-3 text-right group-hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:group-hover:bg-slate-800">
                                    {name === 'curricula' && <AcademicColourPicker kind="curriculum" value={curriculumColourKey(row)} label={row.CurriculumName} />}
                                    {name === 'modes' && <AcademicColourPicker kind="mode" value={row.Mode} label={row.Mode} />}
                                    {name === 'phases' && <AcademicColourPicker kind="phase" value={row.Code} label={row.Name} />}
                                    <button type="button" className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-brand-primary hover:bg-slate-100 dark:border-slate-600 dark:text-rose-300 dark:hover:bg-slate-800"
                                        aria-label={`Edit ${row[primaryField]}`} aria-haspopup="dialog"
                                        onClick={() => openEditor(index, row)}>Edit</button>
                                    {(!automated || programmeModes(data, row) === undefined) && <button type="button"
                                        className="ml-1 inline-flex rounded-md p-2 align-middle text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950"
                                        aria-label={`Delete ${row[primaryField]}`} title="Delete" aria-haspopup="dialog" onClick={() => requestRemoval(row)}>
                                        <TrashIcon className="h-4 w-4" aria-hidden="true" />
                                    </button>}
                                </td>
                            </tr>
                        ))}
                        {!rows.length && <tr><td colSpan={viewColumns.length + (selectable?2:1)} className="px-4 py-10 text-center text-sm text-slate-600 dark:text-slate-300">
                            {filtering ? 'No entries match these filters.' : `Import a CSV or use Add ${recordLabel}.`}
                        </td></tr>}
                    </tbody>
                </table>
            </div>
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2.5 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">
                <span role="status">{rows.length ? `${currentPage * pageSize + 1}–${Math.min(rows.length, (currentPage + 1) * pageSize)} of ${rows.length}` : '0'} entries</span>
                {pageCount > 1 && <div className="flex gap-2">
                    <button type="button" className={compactButton} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
                    <button type="button" className={compactButton} disabled={currentPage + 1 === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
                </div>}
            </footer>
        </section>
    );
}

export default function AcademicSetup2027({ popup, teacherRequest, metadata, onPendingChange }: { popup?: {code:string;close:()=>void}; teacherRequest?: {code?:string; setupId:string; consumed:()=>void}; metadata: SetupMetadata; onPendingChange: (pending: boolean) => void }) {
    const announceSave = useSaveFeedback();
    const hosted = import.meta.env.PROD;
    const storageKey = localSetupKey(metadata.id);
    const url = `${setup2027Path}?id=${encodeURIComponent(metadata.id)}`;
    const setupLabel = metadata.id === defaultSetupId ? '2027 academic setup' : metadata.name;
    const stepsLabel = metadata.id === defaultSetupId ? '2027 setup steps' : 'Academic setup steps';
    const saving = useRef(false);
    const [saved, setSaved] = useState<Setup2027>();
    const [refreshVersion, setRefreshVersion] = useState(0);
    const [data, setData] = useState(initialSetup2027.data);
    const [requestedStep, setRequestedStep] = useState(0);
    const [subtab,setSubtab] = useState('');
    const [baseTable, setBaseTable] = useState<CollectionName | 'programmeRules' | 'subjectTypes'>('years');
    const [busy, setBusy] = useState(hosted);
    const [saveError, setSaveError] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [stepNotice, setStepNotice] = useState('');
    const [auditFilter, setAuditFilter] = useState('');
    const heading = useRef<HTMLHeadingElement>(null);
    const guide = useRef<HTMLDialogElement>(null);
    const changed = Boolean(saved && data !== saved.data);
    useEffect(() => {
        onPendingChange(Boolean(saved && (changed || busy)));
    }, [changed, busy, saved, onPendingChange]);
    const validation = useMemo(() => checkSetup(data, true), [data]);
    const issuesByStep = setupSteps.map(item => item.collections.flatMap(name => validation[name]));
    const firstIncomplete = issuesByStep.findIndex(issues => issues.length > 0);
    const lastStep = setupSteps.length - 1;
    const lastUnlocked = firstIncomplete === -1 ? lastStep : firstIncomplete;
    const stepIndex = Math.min(requestedStep, lastUnlocked);
    const allReady = firstIncomplete === -1;
    const completed = Boolean(saved?.completedAt) && allReady && !changed;
    const step = setupSteps[stepIndex];
    const auditRows = saved?.audit.filter(entry => !auditFilter || entry.action === auditFilter) ?? [];
    const stepIssues = issuesByStep[stepIndex];
    const summary = stepIndex === lastStep;

    async function openSetup(signal: AbortSignal) {
        setBusy(true);
        setError('');
        setNotice('');
        setSaveError('');
        try {
            let record = initialSetup2027;
            if (hosted) {
                record = await readSavedSetup(await fetch(url, { signal, cache: 'no-store' }));
            } else {
                try {
                    record = readLocalSetup(metadata);
                } catch { /* Use the sample setup when local storage is unavailable. */ }
            }
            if (signal.aborted) return;
            setSaved(record);
            setData(record.data);
        } catch (cause) {
            if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'The setup could not be opened.');
        } finally {
            if (!signal.aborted) setBusy(false);
        }
    }

    useEffect(() => {
        const controller = new AbortController();
        void openSetup(controller.signal);
        return () => controller.abort();
    }, [refreshVersion]);

    useEffect(() => {
        function refresh(event: Event) {
            if ((event as CustomEvent<string>).detail === metadata.id && !changed && !busy) {
                setRefreshVersion(version => version + 1);
            }
        }
        window.addEventListener(academicAllocationsChanged, refresh);
        return () => window.removeEventListener(academicAllocationsChanged, refresh);
    }, [metadata.id, changed, busy]);

    useEffect(() => {
        if (requestedStep > lastUnlocked) setRequestedStep(lastUnlocked);
    }, [requestedStep, lastUnlocked]);

    const handledRequest = useRef<typeof teacherRequest>(undefined);
    useEffect(() => {
        if (saved && teacherRequest && teacherRequest !== handledRequest.current) {
            handledRequest.current = teacherRequest;
            setRequestedStep(Math.min(lastUnlocked, setupSteps.findIndex(item => item.collections.includes('teachers'))));
        }
    }, [teacherRequest, saved, lastUnlocked]);

    function selectStep(index: number) {
        if (index < 0 || index > lastUnlocked) return;
        setRequestedStep(index);
        setStepNotice('');
        requestAnimationFrame(() => heading.current?.focus());
    }

    useEffect(() => {
        if (!changed || busy || saveError) return;
        const timer = window.setTimeout(() => void save(), 240);
        return () => window.clearTimeout(timer);
    }, [data, changed, busy, saveError]);

    useEffect(() => {
        if (!changed && !(busy && saved)) return;
        const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [changed, busy, saved]);

    async function save(complete = false, nextData = data, expectedDraft = nextData, showError = true, preserveLinks = false): Promise<SaveResult> {
        const failure = (message: string): SaveResult => {
            if (showError) setSaveError(message);
            announceSave('Academic Setup', 'error', message);
            return { ok: false, message };
        };
        if (!saved) return failure('Open the saved setup before applying changes.');
        if (busy || saving.current) return failure('Another save is in progress. Try again when it finishes.');
        if (complete && !allReady) return failure('Complete the remaining setup checks first.');
        // Keep teacher-only edits eligible for a small patch on older setups.
        if (nextData.subjects !== saved.data.subjects && nextData.subjectTypes === saved.data.subjectTypes) {
            const existing = subjectTypeOptions(saved.data);
            nextData = { ...nextData, subjectTypes: existing };
        }
        if (nextData.subjectTypes !== saved.data.subjectTypes) {
            nextData = { ...nextData, subjectTypes: subjectTypeOptions(nextData) };
        }
        // An explicitly emptied programme must stay empty after an unlink.
        if (!preserveLinks) nextData = updateSetupLinks(synchronizeProgrammes(nextData), saved.data);
        const issue = Object.values(checkSetup(nextData, complete)).flat()[0];
        if (issue) return failure(issue);
        saving.current = true;
        announceSave('Academic Setup', 'saving', 'Saving Academic Setup.');
        setBusy(true);
        setSaveError('');
        setNotice('');
        try {
            let record: Setup2027;
            if (hosted) {
                record = await readSavedSetup(await fetch(url, {
                    method: 'PUT', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(setupSavePayload(saved, nextData, complete)),
                }));
            } else {
                const at = new Date().toISOString();
                record = { data: nextData, version: saved.version + 1, completedAt: complete ? at : null,
                    audit: [{ version: saved.version + 1, at, action: complete ? 'Completed' : 'Saved' }, ...saved.audit] };
            }
            if (!hosted) localStorage.setItem(storageKey, JSON.stringify(record));
            setSaved(record);
            if (popup) window.dispatchEvent(new CustomEvent(academicAllocationsChanged,{detail:metadata.id}));
            window.dispatchEvent(new Event(academicSetupChanged));
            setData(previous => previous === expectedDraft ? record.data : previous);
            const haveProgrammeRules = record.data.programmeRules?.some(rule => rule.grades.some(grade => grade.modes.length));
            if (!preserveLinks && haveProgrammeRules && !complete && stepIndex < lastStep) {
                const before = checkSetup(saved.data, true);
                const after = checkSetup(record.data, true);
                const passed = (index: number) => setupSteps[index].collections.every(name => !after[name].length);
                const appliedRules = stepIndex === 0 && baseTable === 'programmeRules';
                const completedStep = step.collections.some(name => before[name].length) && passed(stepIndex);
                const target = stepIndex + 1;
                if ((appliedRules || completedStep) && setupSteps.slice(0, target).every((_, index) => passed(index))) {
                    setRequestedStep(previous => previous === requestedStep ? target : previous);
                    requestAnimationFrame(() => heading.current?.focus());
                }
            }
            const message = complete ? `${setupLabel} completed.` : `${metadata.id === defaultSetupId ? '2027 setup' : metadata.name} saved as version ${record.version}.`;
            setNotice(message);
            announceSave('Academic Setup', 'saved', complete ? 'Academic Setup is complete.' : 'Academic Setup saved.');
            return { ok: true };
        } catch (cause) {
            return failure(cause instanceof Error && !(cause instanceof TypeError) ? cause.message :
                'The grade or setup change could not be saved. Check your connection and try again.');
        } finally {
            saving.current = false;
            setBusy(false);
        }
    }

    async function removeEntry(collection: CollectionName, row: SetupRow, replacement?: string): Promise<EntryRemoval> {
        setError('');
        setSaveError('');
        setStepNotice('');
        try {
            if (!data[collection].includes(row)) throw new Error('This entry changed. Reopen it before removing it.');
            const impact = setupEntryRemoval(data, collection, row, replacement);
            if (impact.blocked) throw new Error(impact.blocked);
            let next: SetupData;
            if (collection === 'grades') next = removeGrade(data, row.Grade, replacement);
            else if (collection === 'curricula') next = removeCurriculum(data, row.ID);
            else {
                next = { ...data, [collection]: data[collection].filter(item => item !== row) };
                if (collection === 'departments') {
                    next.teachers = data.teachers.map(teacher => ({
                        ...teacher,
                        HeadDepartments: splitValues(teacher.HeadDepartments).filter(code => code !== row.Code).join(';'),
                        Departments: splitValues(teacher.Departments).filter(code => code !== row.Code).join(';'),
                    }));
                }
                if (collection === 'subjects') {
                    next.departments = data.departments.map(department => ({
                        ...department, Subjects: splitValues(department.Subjects).filter(code => code !== row.CourseCode).join(';'),
                    }));
                }
            }
            const result = await save(false, next, data, false);
            if (!result.ok) return result;
            const confirmation = replacement && collection === 'grades'
                ? `${impact.label} removed. Links moved to ${replacement}.` : `${impact.label} removed and saved.`;
            announceSave('Academic Setup', 'saved', confirmation);
            return { ok: true, confirmation };
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'The entry could not be removed.';
            announceSave('Academic Setup', 'error', message);
            return { ok: false, message };
        }
    }

    async function saveCurriculum(row: SetupRow, previous?: SetupRow): Promise<SaveResult> {
        try {
            return await save(false, updateCurriculum(data, row, previous), data, false);
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'The curriculum could not be saved.';
            announceSave('Academic Setup', 'error', message);
            return { ok: false, message };
        }
    }

    async function savePosition(row: SetupRow, previousCode?: string): Promise<SaveResult> {
        setError('');
        setSaveError('');
        setStepNotice('');
        try {
            return await save(false, updateHierarchyPosition(data, row, previousCode), data, false);
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'The position could not be saved.';
            announceSave('Academic Setup', 'error', message);
            return { ok: false, message };
        }
    }

    async function saveProgramme(row: SetupRow, previousCode?: string): Promise<SaveResult> {
        try {
            const result = await save(false, updateProgramme(data, row, previousCode), data, false);
            if (result.ok && previousCode && previousCode !== row.Code) {
                announceSave('Academic Setup', 'saved', `Programme code updated to ${row.Code}. Group, phase and teacher links were kept.`);
            }
            return result;
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'The programme could not be saved.';
            announceSave('Academic Setup', 'error', message);
            return { ok: false, message };
        }
    }

    async function removeAllRows(collection: RemovableCollection, clearGradeLinks: boolean): Promise<SaveResult> {
        setError('');
        setSaveError('');
        setStepNotice('');
        const blockers = setupBulkBlockers(data, collection);
        if (blockers.length && !(collection === 'grades' && clearGradeLinks)) {
            const message = `Some ${collection} are still linked to ${blockers.join(', ')}. Update or remove those links first.`;
            announceSave('Academic Setup', 'error', message);
            return { ok: false, message };
        }
        const next = collection === 'subjects' ? clearSubjectsAndLinks(data)
            : collection === 'groups' ? { ...data, groups: [], groupMerges: [], allocations: [] }
            : collection === 'teachers' ? {
                ...data, teachers: [], allocations: [],
                phases: data.phases.map(phase => phase.Lead ? { ...phase, Lead: '' } : phase),
            }
            : collection === 'departments' ? { ...data, departments: [],
                teachers: data.teachers.map(teacher => ({ ...teacher, Departments: '', HeadDepartments: '' })),
            }
            : collection === 'grades' && clearGradeLinks ? clearGradesAndLinks(data)
            : { ...data, [collection]: [] };
        const result = await save(false, next, data, false);
        if (result.ok) announceSave('Academic Setup', 'saved', `Removed ${data[collection].length} ${collection} and saved the setup.`);
        return result;
    }

    function prepareImport(name: CollectionName, rows: string[][]) {
        const source = trackSetupCsv(name);
        const parsingIssues: CsvIssue[] = [];
        const result = importSetupTableCsv(name, rows, data, parsingIssues, source.track);
        if (!result.count && !parsingIssues.length) throw new Error(name === 'groups'
            ? 'This file has no groups for this setup. Check the Groups template.'
            : 'The CSV has no entries that match this academic setup.');
        const next = updateSetupLinks(synchronizeProgrammes(result.data), saved?.data ?? data);
        const located = new Map<string, CsvIssue[]>();
        const validation = checkSetup(next, false, (collection, record, fields, message, values) => {
            if (collection !== name) return;
            const issue = source.locate(record, fields, message, values);
            if (issue) located.set(message, [...(located.get(message) ?? []), issue]);
        });
        const issues = [...parsingIssues, ...[...new Set(Object.values(validation).flat())]
            .flatMap(message => located.get(message) ?? [{ message } as CsvIssue])];
        const unique = new Map(issues.map(issue => [JSON.stringify([issue.row, issue.columns, issue.message, issue.values]), issue]));
        return { result, issues: [...unique.values()] };
    }

    function validateImport(name: CollectionName, rows: string[][]) {
        const { result: { count, skipped }, issues } = prepareImport(name, rows);
        if (issues.length) return { issues };
        return { summary: `${count} ${count === 1 ? 'record' : 'records'} ready to import.${skipped ? ` ${skipped} ${skipped === 1 ? 'row will' : 'rows will'} be skipped.` : ''}` };
    }

    async function importStep(name: CollectionName, csv: string) {
        setError('');
        setStepNotice('');
        try {
            const { result, issues } = prepareImport(name, readCsv(csv));
            if (issues.length) throw new Error(issues[0].message);
            if (name === 'grades') {
                const existing = new Set(data.grades.map(row => row.Grade));
                const added = result.data.grades.filter(row => !existing.has(row.Grade)).map(row => row.Grade);
                const present = result.count - added.length;
                if (added.length && !(await save(false, result.data, data)).ok) return;
                const message = `${added.length} ${added.length === 1 ? 'grade' : 'grades'} added${present ? ` · ${present} already present` : ''}.`;
                setStepNotice(message);
                announceSave('Academic Setup', 'saved', `CSV import complete. ${message}`);
                return added;
            }
            if (!(await save(false, result.data, data)).ok) return;
            const message = `${result.count} imported${result.skipped ? ` · ${result.skipped} rows skipped` : ''}.`;
            setStepNotice(message);
            announceSave('Academic Setup', 'saved', `CSV import complete. ${message}`);
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'The CSV could not be imported.';
            setError(message);
            announceSave('Academic Setup', 'error', message);
        }
    }

    function autoLinkRecords(name: 'programmes' | 'phases') {
        const result = linkSetupRecords(name, data);
        setError('');
        setNotice('');
        if (result.linked) setData({ ...data, [name]: result.rows });
        setStepNotice(`${result.linked} updated · ${result.unresolved} need a link selected.`);
    }

    const phaseHeads = useMemo(() => phaseHeadTeachers(data), [data.positions, data.teachers]);

    function setPhaseHead(code: string, lead: string) {
        setError('');
        setSaveError('');
        setNotice('');
        setStepNotice('');
        setData(previous => ({ ...previous, phases: previous.phases.map(phase => phase.Code === code ? { ...phase, Lead: lead } : phase) }));
    }

    function downloadCsv(name: string, content: string) {
        const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    if (popup) {
        if (!saved) return <SettingsDialog title="Opening teacher" onClose={popup.close}>{error || 'Loading…'}</SettingsDialog>;
        return <SetupTable name="teachers" data={data} busy={busy}
            popup={{...popup,submit:teachers=>save(completed,{...data,teachers},data,false)}}
            onSavePosition={savePosition} onSaveProgramme={saveProgramme} onSaveCurriculum={saveCurriculum}
            onRemoveEntry={removeEntry} onRemoveAll={removeAllRows} onImport={csv=>importStep('teachers',csv)}
            validateImport={rows=>validateImport('teachers',rows)} downloadCsv={downloadCsv} onChange={()=>{}} />;
    }

    return (
        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <header className="academic-stage-surface flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-5 dark:border-slate-700">
                <div>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-300" role="status">
                        {busy ? (saved ? 'Saving setup…' : 'Opening setup…') : changed ? (saveError ? 'Changes need attention' : 'Saving changes…') : notice || (completed ? 'Setup complete' : saved?.version ? `Saved version ${saved.version}` : (saved ? hosted ? 'No changes have been saved in this setup.' : 'No changes have been saved in this browser.' : 'Saved setup unavailable'))}
                    </p>
                    {Boolean(saved?.version) && <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                        {hosted ? 'Shared setup' : 'This browser'} · {saved?.data.grades.length} grades · {saved?.data.programmes.length} programmes
                    </p>}
                </div>
                <div className="flex flex-wrap gap-2">
                    <button className={button} type="button" aria-haspopup="dialog" onClick={() => guide.current?.showModal()}>Setup guide</button>
                    {saveError && <button className={primary} type="button" disabled={busy || !changed} onClick={() => void save()}>Retry save</button>}
                    {saveError && changed && saved && <button className={button} type="button" disabled={busy} onClick={() => {
                        if (!window.confirm('Discard all unsaved changes in this academic setup and return to its last saved version?')) return;
                        setData(saved.data);
                        setSaveError('');
                        setError('');
                        setStepNotice('');
                        setNotice(`Returned to saved version ${saved.version}.`);
                        announceSave('Academic Setup', 'saved', 'Unsaved changes discarded. The last saved setup is open.');
                    }}>Discard unsaved changes</button>}
                </div>
            </header>
            <dialog ref={guide} aria-labelledby="academic-setup-guide" className="max-h-[85vh] w-[calc(100%-2rem)] max-w-xl rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/50 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                <header className="sticky top-0 flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4 dark:border-slate-700 dark:bg-slate-900">
                    <div>
                        <h3 id="academic-setup-guide" className="text-lg font-semibold">Complete Academic Setup</h3>
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">After generating programmes, SMT opens each next step as you complete its checks. SMT saves matching programme links as you work.</p>
                    </div>
                    <form method="dialog"><button className={button} type="submit">Close guide</button></form>
                </header>
                <ol className="divide-y divide-slate-200 px-5 dark:divide-slate-700">
                    {setupSteps.map((item, index) => (
                        <li key={item.title} className="py-3">
                            <p className="text-sm font-semibold">{index + 1}. {item.title}{index === stepIndex && ' · Current step'}</p>
                            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{item.guide}</p>
                        </li>
                    ))}
                </ol>
                <footer className="border-t border-slate-200 px-5 py-4 text-sm dark:border-slate-700">
                    Applied changes save automatically. Use <strong>Complete Setup</strong> after all checks pass.
                </footer>
            </dialog>
            {saveError && <p className="border-b border-red-200 bg-red-50 px-5 py-3 text-sm text-red-800" role="alert">{saveError}</p>}
            {error && <p className="border-b border-red-200 bg-red-50 px-5 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200" role="alert">{error}</p>}
            <div className="grid md:grid-cols-[13.5rem_minmax(0,1fr)]">
                <nav aria-label={stepsLabel} className="rounded-b-xl border-b border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/40 md:rounded-r-none md:border-b-0 md:border-r">
                    <p className="px-2 pt-2 text-base font-semibold">Setup checklist</p>
                    <p className="px-2 pb-2 text-sm text-slate-600 dark:text-slate-300">{lastUnlocked} of {lastStep} steps complete</p>
                    <progress className="mx-2 mb-3 block h-1.5 w-[calc(100%-1rem)] accent-emerald-600"
                        aria-label="Academic setup progress" value={lastUnlocked} max={lastStep} />
                    <label className="block px-2 text-sm font-medium md:hidden">Setup step
                        <select className={fieldStyle} value={stepIndex} onChange={event => selectStep(Number(event.target.value))}>
                            {setupSteps.map((item, index) => <option key={item.title} value={index} disabled={index > lastUnlocked}>{index + 1}. {item.title}{index > lastUnlocked ? ' (locked)' : ''}</option>)}
                        </select>
                    </label>
                    <ol className="hidden space-y-0.5 md:block">
                        {setupSteps.map((item, index) => (
                            <li key={item.title}>
                                <button type="button" aria-current={index === stepIndex ? 'step' : undefined} disabled={index > lastUnlocked} onClick={() => selectStep(index)}
                                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-2.5 text-left text-sm disabled:cursor-not-allowed disabled:opacity-50 ${index === stepIndex
                                        ? 'bg-brand-primary font-semibold text-white'
                                        : 'hover:bg-slate-100 dark:hover:bg-slate-700'}`}>
                                    <span aria-hidden="true" className="grid h-5 w-5 shrink-0 place-items-center">
                                        {index < lastUnlocked ? <CheckIcon className={`h-4 w-4 ${index === stepIndex ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}`} /> : <span className="h-2 w-2 rounded-full border border-current" />}
                                    </span>
                                    <span>{item.title}</span>
                                    {index > lastUnlocked && <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">Locked</span>}
                                </button>
                            </li>
                        ))}
                    </ol>
                </nav>
                <section className="min-w-0 space-y-4 p-4 sm:p-5">
                    <div>
                        <h3 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight">{step.title}</h3>
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{step.description}</p>
                    </div>
                    {saved && <fieldset disabled={busy} className="min-w-0 space-y-4">
                        {stepIssues.length > 0 && <details className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                            <summary className="cursor-pointer font-medium">Complete {stepIssues.length} {stepIssues.length === 1 ? 'item' : 'items'} to unlock the next step</summary>
                            <ul className="mt-2 list-disc pl-4">{stepIssues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>
                        </details>}
                        {stepNotice && <p role="status" className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800">{stepNotice}</p>}
                        {step.collections.length > 1 && <nav aria-label="Base Items tables" className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-700">
                            {step.collections.filter(isBaseItem).map(name => <button type="button" key={name} aria-pressed={baseTable === name}
                                className={`border-b-2 px-3 py-2 text-sm font-medium ${baseTable === name
                                    ? 'border-brand-primary text-brand-primary dark:text-rose-300' : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800'}`}
                                onClick={() => { setBaseTable(name); setStepNotice(''); }}>{collectionLabels[name]}</button>)}
                            <button type="button" aria-pressed={baseTable === 'subjectTypes'}
                                className={`border-b-2 px-3 py-2 text-sm font-medium ${baseTable === 'subjectTypes'
                                    ? 'border-brand-primary text-brand-primary dark:text-rose-300' : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800'}`}
                                onClick={() => { setBaseTable('subjectTypes'); setStepNotice(''); }}>Subject Types</button>
                            <button type="button" aria-pressed={baseTable === 'programmeRules'}
                                className={`border-b-2 px-3 py-2 text-sm font-medium ${baseTable === 'programmeRules'
                                    ? 'border-brand-primary text-brand-primary dark:text-rose-300' : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800'}`}
                                onClick={() => { setBaseTable('programmeRules'); setStepNotice(''); }}>Programme Rules</button>
                        </nav>}
                        {stepIndex === 0 && baseTable === 'subjectTypes' && <SubjectTypes data={data} busy={busy}
                            save={next => save(completed, next, data)} />}
                        {stepIndex === 0 && baseTable === 'programmeRules' && <ProgrammeRules2027 data={data}
                            onApply={(next, message) => { setSaveError(''); setData(next); setStepNotice(message); setError(''); setNotice(''); }} />}
                        {step.collections.filter(name => step.collections.length === 1 || name === baseTable).map(name => <div key={name} className="min-w-0">
                                {(name === 'subjects' || name === 'groups') && <nav aria-label={name+' setup'} className="mb-4 flex gap-2 border-b dark:border-slate-700">
                                    {(name==='groups'?['Groups','Merged Groups']:['Subjects','Elective Groups']).map((label,i)=><button type="button" key={label}
                                        aria-pressed={(subtab===name)===Boolean(i)} onClick={()=>setSubtab(i?name:'')}
                                        className={'border-b-2 px-3 py-2 text-sm font-semibold '+((subtab===name)===Boolean(i)
                                            ? 'border-brand-primary text-brand-primary dark:text-rose-300' : 'border-transparent')}>
                                        {label}
                                    </button>)}
                                </nav>}
                                {name==='groups' && subtab===name ?
                                    <GroupMerges data={data} busy={busy}
                                        saveAllocations={allocations=>save(completed,{...data,allocations},data,false,true)} download={downloadCsv} save={groupMerges=>save(completed,{...data,groupMerges},data)} /> :
                                name === 'subjects' && subtab===name ?
                                    <ElectiveGroups data={data} busy={busy} download={downloadCsv}
                                        save={next=>save(completed,next,data)} /> :
                                <SetupTable saveUnlinks={next=>save(false,next,data,false,true)} teacherRequest={saved ? teacherRequest : undefined} name={name} data={data} busy={busy} onSavePosition={savePosition} onSaveProgramme={saveProgramme} onSaveCurriculum={saveCurriculum} onRemoveEntry={removeEntry} onRemoveAll={removeAllRows} onImport={csv => importStep(name, csv)} validateImport={rows => validateImport(name, rows)} downloadCsv={downloadCsv}
                                    actions={name === 'programmes' || name === 'phases' || name === 'teachers' ? (
                                        <div className="space-y-3">
                                            <div className="flex flex-wrap items-center gap-2">
                                                {name === 'programmes' && <button type="button" className={compactButton} onClick={() => {
                                                    setBaseTable('programmeRules');
                                                    selectStep(0);
                                                }}>Programme Rules</button>}
                                                {name !== 'teachers' && <button type="button" className={compactButton}
                                                    disabled={!data[name].length || (name === 'programmes' ? !data.subjects.length : !data.programmes.length)}
                                                    onClick={() => autoLinkRecords(name)}>{name === 'programmes' ? 'Auto-Link Subjects' : 'Auto-Link Programmes'}</button>}
                                            </div>
                                            {name === 'teachers' && data.phases.length > 0 && (
                                                phaseHeads.length ? <fieldset className="grid gap-2 sm:grid-cols-2">
                                                    <legend className="pb-1 text-sm font-semibold">Phase Heads</legend>
                                                    {data.phases.map(phase => <label key={phase.Code} className="text-sm font-medium">
                                                        <AcademicColourLabel kind="phase" value={phase.Code}>{phase.Name}</AcademicColourLabel>
                                                        <PhaseHeadSelect teachers={phaseHeads} value={phase.Lead} onChange={code => setPhaseHead(phase.Code, code)} />
                                                    </label>)}
                                                </fieldset> : <p className="text-sm text-slate-600 dark:text-slate-300">
                                                    Enable Can head phases for a position in Hierarchy, then assign that position to a teacher.
                                                </p>
                                            )}
                                        </div>
                                    ) : undefined}
                                    onChange={(rows, head) => {
                                        setSaveError('');
                                        setData(previous => {
                                            const next = { ...previous, [name]: rows };
                                            if (name === 'departments') {
                                                const codes = new Set(rows.map(row => row.Code));
                                                const eligiblePositions = new Set(previous.positions.filter(position => position.CanHeadDepartment === 'Yes').map(position => position.Code));
                                                next.teachers = previous.teachers.map(teacher => {
                                                    const departments = new Set(splitValues(teacher.HeadDepartments).filter(code => codes.has(code)));
                                                    if (head && codes.has(head.department)) {
                                                        if (head.teacher === teacher.Code && eligiblePositions.has(teacher.Position)) departments.add(head.department);
                                                        else departments.delete(head.department);
                                                    }
                                                    const assignment = [...departments].join(';');
                                                    const memberships = [...new Set(splitValues(teacher.Departments)
                                                        .map(code => head?.previousCode === code ? head.department : code)
                                                        .filter(code => codes.has(code)))].join(';');
                                                    if (assignment === (teacher.HeadDepartments ?? '') && memberships === (teacher.Departments ?? '')) return teacher;
                                                    return { ...teacher, HeadDepartments: assignment, Departments: memberships };
                                                });
                                            }
                                            if (name === 'subjects') {
                                                const codes = new Set(rows.map(row => row.CourseCode));
                                                next.departments = previous.departments.map(department => ({
                                                    ...department, Subjects: splitValues(department.Subjects).filter(code => codes.has(code)).join(';'),
                                                }));
                                            }
                                            return next;
                                        });
                                        setNotice('');
                                        setError('');
                                    }} />}
                            </div>)}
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
                            <section aria-label="Save history" className="overflow-hidden rounded-md border border-slate-200 dark:border-slate-700">
                                <div className="flex flex-wrap items-end justify-between gap-3 px-4 py-3">
                                    <h4 className="font-semibold">Save history</h4>
                                    <div className="flex items-end gap-2">
                                        <label className="text-xs font-medium">Action
                                            <select className={`mt-1 ${tableInput}`} value={auditFilter} onChange={event => setAuditFilter(event.target.value)}>
                                                <option value="">All actions</option>
                                                <option value="Saved">Saved</option>
                                                <option value="Completed">Completed</option>
                                            </select>
                                        </label>
                                        <button type="button" className={compactButton} onClick={() => downloadCsv('setup-audit-2027.csv',
                                            ['Version,Action,Date', ...auditRows.map(entry => `${entry.version},${entry.action},${entry.at}`)].join('\r\n'))}>Export CSV</button>
                                    </div>
                                </div>
                                <table className="w-full border-t border-slate-200 text-left text-sm dark:border-slate-700">
                                    <thead className="bg-slate-50 text-xs dark:bg-slate-800">
                                        <tr><th scope="col" className="px-3 py-2">Version</th><th scope="col">Action</th><th scope="col">Date</th></tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {auditRows.map(entry => <tr key={entry.version}>
                                            <td className="px-3 py-2">{entry.version}</td><td>{entry.action}</td><td>{new Date(entry.at).toLocaleString()}</td>
                                        </tr>)}
                                        {!auditRows.length && <tr><td colSpan={3} className="p-4 text-center text-slate-600 dark:text-slate-300">No save history to show.</td></tr>}
                                    </tbody>
                                </table>
                            </section>
                        </>}
                        {!summary && <div className="flex justify-end">
                            <button type="button" className={button} disabled={stepIndex + 1 > lastUnlocked} onClick={() => selectStep(stepIndex + 1)}>Next · {setupSteps[stepIndex + 1].title}</button>
                        </div>}
                    </fieldset>}
                </section>
            </div>
        </div>
    );
}
