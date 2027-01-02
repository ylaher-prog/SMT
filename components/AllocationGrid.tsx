import { allocationKey } from '../utils/allocation2027';
import { type CSSProperties, Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { academicAllocationModel, AcademicAllocationChange } from '../utils/allocation2027';
import { AcademicColourLabel } from './AcademicColours';
import AssignmentPicker from './AssignmentPicker';
import { ArrowLeftIcon, ArrowUpIcon, MagnifyingGlassIcon } from './Icons';

type Model = ReturnType<typeof academicAllocationModel>;
type Slot = Model['slots'][number];
type Staff = Slot['eligible'][number];
type TeacherRow = {
    staff: Staff;
    subjects: Set<string>;
    periods: number;
    limit: number;
};

// Allocate colours before filtering. A teacher keeps the same colour across
// subjects, grades and departments, regardless of the order of selection.
function rosterColours(model: Model) {
    const codes = new Set(model.teachers.keys());
    for (const rows of model.assignments.values()) for (const row of rows) codes.add(row.Teacher);
    return new Map([...codes].sort().map((code,i) => {
        const hue = (191 + i * 137.508) % 360;
        const colour = `hsl(${hue.toFixed(3)} ${[78,65,86][i%3]}% ${[43,52,38,48][i%4]}%)`;
        return [code,colour] as const;
    }));
}

function swatch(colour?:string) {
    return <span aria-hidden="true" className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full ring-1 ring-black/10 dark:ring-white/30"
        style={{backgroundColor:colour}}/>;
}

const heading = 'border-b border-slate-200 bg-brand-navy px-2 py-2 text-left text-xs font-semibold text-white dark:border-slate-700';
const divider = 'border-b border-slate-200 dark:border-slate-700';
const muted = 'text-slate-600 dark:text-slate-300';
const panel = 'min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900';
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function total(values: Map<string, number>) {
    return [...values.values()].reduce((sum, value) => sum + value, 0);
}

function groupSlots(slots: Slot[], model: Model) {
    const modes = [...new Set(slots.filter(slot => slot.scheduled).map(slot => slot.group.Mode))].sort(collator.compare);
    const modeTotal = (values: Map<string, number>) => modes.reduce((sum, mode) => sum + (values.get(mode) ?? 0), 0);
    const groups = new Map<string, { group: Slot['group']; programme: Slot['programme']; learnerCount?: number; cells: Map<string, Slot>; periods: number }>();
    const departments = new Map<string, { name: string; teachers: Map<string, TeacherRow> }>();
    const counted=new Set<string>();
    const clusters=new Map<string,string>();
    const sharedPeriods=new Map<string,number>();
    const teacherCodes = new Set<string>();
    const listed = new Set<Slot['eligible']>();
    const columns = new Map<string, { name: string; department: string; elective: string }>();
    for (const slot of slots) {
        const { group, programme, subject, department } = slot;
        // Keep one allocation key, including when filters leave only shared subjects.
        for(const id of slot.members ?? [group.Code]) {
            const shared=slot.elective && JSON.stringify([id,slot.elective.name]);
            const countPeriod=!shared || !counted.has(shared);
            if(shared) counted.add(shared);
            const original=model.groups.get(id);
            if(!original) continue;
            const row=groups.get(id) ?? {group:original,programme,learnerCount:model.learnerCounts.get(id),cells:new Map<string,Slot>(),periods:0};
            const name=subject.CourseSubjectName;
            const elective=slot.elective?.name ?? '';
            const key=JSON.stringify([elective,department?.Code,name]);
            const column=row.cells.has(key)?JSON.stringify([elective,department?.Code,name,subject.CourseCode]):key;
            columns.set(column,{elective,name:key===column?name:name+' · '+subject.CourseCode,department:department?.Name || 'No department'});
            row.cells.set(column,slot);
            if(slot.members) {
                if(!clusters.has(id)) clusters.set(id,group.Name);
                if(countPeriod) sharedPeriods.set(id,(sharedPeriods.get(id)??0)+slot.periods);
            } else if(countPeriod) row.periods+=slot.periods;
            groups.set(id,row);
        }
        // The model reuses a subject's eligible list across matching groups.
        if (listed.has(slot.eligible)) continue;
        listed.add(slot.eligible);
        const code = department?.Code ?? '__unassigned__';
        const section = departments.get(code) ?? { name: department?.Name || 'No department', teachers: new Map<string, TeacherRow>() };
        departments.set(code, section);
        const { teachers } = section;
        for (const staff of slot.eligible) {
            teacherCodes.add(staff.row.Code);
            let teacher = teachers.get(staff.row.Code);
            if (!teacher) {
                teacher = { staff, subjects: new Set(), periods: modeTotal(staff.byMode), limit: modeTotal(staff.limits) };
                teachers.set(staff.row.Code, teacher);
            }
            teacher.subjects.add(subject.CourseSubjectName);
        }
    }
    return {
        modes, sharedPeriods,
        columns: [...columns].sort(([, a], [, b]) =>
            collator.compare(a.elective,b.elective) || a.elective.localeCompare(b.elective) ||
            collator.compare(a.department, b.department) || collator.compare(a.name, b.name)),
        groups: [...groups.values()].sort((a, b) => collator.compare(a.programme.Grade, b.programme.Grade) ||
            collator.compare(a.programme.Curriculum, b.programme.Curriculum) ||
            collator.compare(clusters.get(a.group.Code)??'',clusters.get(b.group.Code)??'') || collator.compare(a.group.Name, b.group.Name)),
        departments: [...departments].sort(([, a], [, b]) => collator.compare(a.name, b.name)),
        teacherCount: teacherCodes.size,
    };
}

function workloadDetail(teacher: Staff, slot: Slot, current: boolean) {
    const { group, scheduled, periods } = slot;
    const used = teacher.byMode.get(group.Mode) ?? 0;
    const limit = teacher.limits.get(group.Mode) ?? 0;
    const sizes=slot.parts??new Map([[group.Code,slot.learnerCount??0]]);
    const learners=[...sizes].reduce((n,[code,value])=>n+Math.max(0,value-(teacher.groupLoads.get(code)??0)),teacher.learners);
    const exceeds = (scheduled && used + periods > limit) || learners > teacher.maxLearners;
    const capacity = Number.isFinite(teacher.maxLearners) ? `/${teacher.maxLearners}` : '';
    return [
        scheduled && `${used}/${limit} periods`,
        teacher.unknownLearners ? 'Learner workload pending' : `${teacher.learners}${capacity} learners`,
        slot.learnerCount === undefined && 'Group count pending',
        `${total(teacher.byMode) / 2} h total`,
        !current && exceeds && 'over limit if assigned',
    ].filter(Boolean).join(' · ');
}

type CellProps = {
    model: Model;
    readOnly: boolean;
    busy: boolean;
    save: (changes: AcademicAllocationChange[]) => Promise<void>;
};

function AssignmentContent({ slot, model, readOnly, busy, save, colours }: CellProps & { slot: Slot; colours: Map<string,string> }) {
    const { group, subject } = slot;
    const [assignment, ...others] = model.assignments.get(slot.key) ?? [];
    const staff = assignment && model.teachers.get(assignment.Teacher);
    const parallel = slot.scheduled && (slot.block?.keys ?? slot.elective?.parallel.map(code=>allocationKey(group.Code,code)));
    const occupied = parallel && new Set(parallel.filter(key=>key!==slot.key).flatMap(key =>
        (model.assignments.get(key) ?? []).map(row=>row.Teacher)));
    const eligible = occupied ? slot.eligible.filter(t=>!occupied.has(t.row.Code)) : slot.eligible;
    const valid = eligible.some(teacher => teacher.row.Code === assignment?.Teacher);
    const overloaded = staff && (staff.learners > staff.maxLearners ||
        (slot.scheduled && (staff.byMode.get(group.Mode) ?? 0) > (staff.limits.get(group.Mode) ?? 0)));
    const warning = !slot.offered ? 'Not offered · remove assignment' : assignment ? !valid ? 'Check eligibility' : overloaded ? 'Over capacity' : '' :
        eligible.length ? '' : 'No eligible teacher';
    const title = assignment ? staff?.row.Name ?? assignment.Teacher : 'Unassigned';
    const colour = assignment ? 'allocation-teacher' : 'border-dashed border-slate-300 text-slate-600 dark:border-slate-600 dark:text-slate-300';
    const editable = !readOnly && (Boolean(assignment) || eligible.length > 0);
    return <>
        <div style={assignment ? {'--teacher-colour':colours.get(assignment.Teacher)} as CSSProperties : undefined}>
        {editable ? <AssignmentPicker
            label={`Teacher for ${subject.CourseSubjectName} · ${group.Name}`}
            value={assignment?.Teacher ?? ''} title={title} disabled={busy} colour={colour}
            options={() => [
                { code: '', name: others.length ? 'Remove current teacher' : 'Unassigned', detail: '' },
                ...(assignment && !valid ? [{ code: assignment.Teacher, name: title, detail: 'Current · Check eligibility' }] : []),
                ...[...eligible].sort((a, b) => collator.compare(a.row.Name, b.row.Name)).map(teacher => ({
                    code: teacher.row.Code, name: teacher.row.Name, detail: workloadDetail(teacher, slot, teacher === staff),
                })),
            ]}
            onChange={Teacher => void save([{ Class: group.Code, Subject: subject.CourseCode, Teacher }])}
        /> : <div className={`min-h-8 break-words rounded-md border px-1.5 py-1.5 text-[13px] leading-4 font-medium ${colour}`}>{title}</div>}
        </div>
        <p className={`mt-1 text-center text-xs tabular-nums ${muted}`}>{slot.scheduled ?
            `${slot.periods} ${slot.periods === 1 ? 'period' : 'periods'} · ${slot.periods / 2} h` : 'No scheduled periods'}</p>
        {slot.elective && (slot.elective.percent!==undefined || slot.learnerCount!==undefined) && <p className="mt-1 text-center text-xs font-medium text-indigo-800 dark:text-indigo-200">
            {[slot.elective.percent!==undefined && `${slot.elective.percent}%`,
              slot.learnerCount!==undefined && `${slot.learnerCount} learners`].filter(Boolean).join(' · ')}
        </p>}
        {others.length > 0 && <p className="text-xs">Also assigned to {others.map(row => <span className="block" key={row.Teacher}>{swatch(colours.get(row.Teacher))}{model.teachers.get(row.Teacher)?.row.Name ?? row.Teacher}</span>)}</p>}
        {warning && <p className="mt-1 text-center text-xs font-medium text-amber-800 dark:text-amber-300"
            title="Check the phase, department, teaching subjects and mode in Settings.">{warning}</p>}
    </>;
}

function useTableScroll(label: string, width: number, columnCount: number) {
    const viewport = useRef<HTMLDivElement>(null);
    const [overflow, setOverflow] = useState({ left: false, right: false });
    function updateScroll() {
        const element = viewport.current;
        if (!element) return;
        const left = element.scrollLeft > 1;
        const right = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
        setOverflow(previous => previous.left === left && previous.right === right ? previous : { left, right });
    }
    useLayoutEffect(() => {
        const element = viewport.current;
        if (!element) return;
        const observer = new ResizeObserver(updateScroll);
        observer.observe(element);
        if (element.firstElementChild) observer.observe(element.firstElementChild);
        updateScroll();
        return () => observer.disconnect();
    }, [columnCount]);
    const controls = (overflow.left || overflow.right) && [-1, 1].map(direction => <button key={direction} type="button"
        disabled={direction === 1 ? !overflow.right : !overflow.left}
        aria-label={direction === 1 ? `Scroll ${label} right` : `Scroll ${label} left`}
        className="rounded-md border border-slate-300 p-2 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:hover:bg-slate-800"
        onClick={() => viewport.current?.scrollBy({ left: direction * width, behavior: 'smooth' })}>
        <ArrowLeftIcon className={`h-4 w-4 ${direction === 1 ? 'rotate-180' : ''}`} />
    </button>);
    return { viewport, updateScroll, controls };
}

type Sort = { label: string; mode?: string; ascending: boolean };
const metric = `${divider} whitespace-nowrap px-2 py-2 text-center`;
const overLimit = 'font-semibold text-red-700 dark:text-red-300';

function PeriodBar({ label, used, limit, overloaded = used > limit }: {
    label:string; used:number; limit:number; overloaded?:boolean;
}) {
    const percent = limit > 0 ? Math.min(100, 100 * used / limit) : used > 0 ? 100 : 0;
    const colour = overloaded ? 'bg-red-500' : percent === 100 ? 'bg-amber-500' : 'bg-teal-500';
    const detail = overloaded ? 'Over limit' : limit ? `${limit - used} left` : 'Unscheduled';
    return <div className="my-1 h-1 w-full overflow-hidden rounded bg-slate-200 dark:bg-slate-700"
        role="progressbar" aria-label={label} aria-valuenow={Math.round(percent)}
        aria-valuetext={`${used} of ${limit} periods · ${detail}`} title={detail}>
        <div className={`h-full rounded ${colour}`} style={{width:`${percent}%`}} />
    </div>;
}

function TeacherTable({ departments, count, modes, editTeacher, colours }: {
    colours: Map<string,string>;
    editTeacher?: (code:string)=>void;
    departments: ReturnType<typeof groupSlots>['departments'];
    count: number;
    modes: string[];
}) {
    const totals = modes.length > 1;
    const [search, setSearch] = useState('');
    const [selectedSort, setSort] = useState<Sort>({ label: 'Teacher', ascending: true });
    const sort: Sort = (selectedSort.mode ? !modes.includes(selectedSort.mode) : !totals && selectedSort.label.startsWith('Total'))
        ? { label: 'Teacher', ascending: true } : selectedSort;
    const { viewport, updateScroll, controls } = useTableScroll('workloads', 144, modes.length);
    // Keep the current department below the mode headings, including when long labels wrap.
    useLayoutEffect(() => {
        const container = viewport.current;
        const headings = container?.querySelector('thead');
        if (!container || !headings) return;
        const observer = new ResizeObserver(() => {
            container.style.setProperty('--head-height', `${headings.offsetHeight}px`);
        });
        observer.observe(headings);
        return () => observer.disconnect();
    }, [viewport]);
    const query = search.trim().toLowerCase();
    const visible = departments.map(([code, { name, teachers }]) => {
        const rows = [...teachers.values()].filter(({ staff }) => [staff.row.Name, staff.row.Code].some(value =>
            value.toLowerCase().includes(query))).sort((a, b) => {
            const order = sort.label === 'Teacher' ? collator.compare(a.staff.row.Name, b.staff.row.Name) :
                sort.label === 'Learners' ? a.staff.learners - b.staff.learners :
                sort.mode ? (a.staff.byMode.get(sort.mode) ?? 0) - (b.staff.byMode.get(sort.mode) ?? 0) : a.periods - b.periods;
            return sort.ascending ? order : -order;
        });
        return { code, name, rows };
    }).filter(section => section.rows.length);

    function header(label: string, mode?: string) {
        const selected = sort.label === label && sort.mode === mode;
        const name = mode ? `${mode} ${label.toLowerCase()}` : label;
        const teacher = label === 'Teacher';
        return <th scope="col" rowSpan={mode || !modes.length ? 1 : 2}
            className={`px-1 py-1 ${teacher ? 'sticky left-0 z-10 min-w-[7rem] bg-brand-navy pl-3 sm:min-w-[9rem]' : ''}
                ${mode && label === 'Hours' ? '' : 'border-l border-slate-600'}`}
            aria-sort={!selected ? 'none' : sort.ascending ? 'ascending' : 'descending'}>
            <button type="button" aria-label={name} className={`flex min-h-6 w-full items-center gap-1 hover:underline ${teacher ? '' : 'justify-center'}`}
                onClick={() => setSort({ label, mode, ascending: selected ? !sort.ascending : teacher })}>
                {label}
                {selected && <ArrowUpIcon aria-hidden="true" className={`h-3 w-3 shrink-0 ${sort.ascending ? '' : 'rotate-180'}`} />}
            </button>
        </th>;
    }

    return <aside aria-label="Eligible teachers and workloads" className={panel}>
        <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-3 py-2">
            <h3 className="font-semibold">Eligible teachers <span className={`text-sm font-normal ${muted}`}>({count})</span></h3>
            <label className="relative min-w-0 grow basis-28">
                <MagnifyingGlassIcon className="absolute left-2 top-2.5 h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <input type="search" aria-label="Search eligible teachers" placeholder="Search teachers" value={search}
                    className="w-full rounded-md border border-slate-300 bg-transparent py-2 pl-8 pr-2 text-sm dark:border-slate-600"
                    onChange={event => setSearch(event.target.value)} />
            </label>
            <div className="flex gap-1">{controls}</div>
        </div>
        <div ref={viewport} onScroll={updateScroll} className="max-h-[var(--workspace-table-height,max(16rem,calc(100dvh-26rem)))] overflow-auto" tabIndex={0}>
            <table aria-label="Eligible teachers" className="w-full border-separate border-spacing-0 text-sm tabular-nums">
                <thead className="sticky top-0 z-10 bg-brand-navy text-xs text-white">
                    <tr>
                        {header('Teacher')}
                        {modes.map(mode => <th key={mode} scope="colgroup" colSpan={2} className="border-b border-l border-slate-600 px-1 py-1.5">
                            <AcademicColourLabel kind="mode" value={mode}>{mode}</AcademicColourLabel>
                        </th>)}
                        {totals && <>{header('Total periods')}{header('Total hours')}</>}{header('Learners')}
                    </tr>
                    {!!modes.length && <tr>{modes.map(mode => <Fragment key={mode}>{header('Periods', mode)}{header('Hours', mode)}</Fragment>)}</tr>}
                </thead>
                {visible.map(section => <tbody key={section.code}>
                    <tr><th scope="rowgroup" colSpan={2 + modes.length * 2 + (totals ? 2 : 0)} className={`${divider} sticky top-[var(--head-height)] z-[2] bg-slate-100 py-1.5 text-left text-xs dark:bg-slate-800`}>
                        <span className="sticky left-3 inline-block max-w-[15rem]">{section.name} · {section.rows.length}</span>
                    </th></tr>
                    {section.rows.map(({ staff, subjects, periods, limit }) => {
                        const { Code, Name } = staff.row;
                        const overloaded = modes.some(mode => (staff.byMode.get(mode) ?? 0) > (staff.limits.get(mode) ?? 0));
                        return <tr key={Code} className="group hover:bg-slate-50 dark:hover:bg-slate-800">
                            <th scope="row" title={`Eligible for ${[...subjects].sort().join(', ')}`} className={`${divider} sticky left-0 z-[1] bg-white px-3 py-2 text-left font-medium group-hover:bg-slate-50 dark:bg-slate-900 dark:group-hover:bg-slate-800`}>
                                {editTeacher ? <a href={`#edit-teacher-${encodeURIComponent(Code)}`} title="Edit teacher"
                                    onClick={event=>{event.preventDefault();editTeacher(Code);}}
                                    className="block max-w-[12rem] text-left text-teal-800 underline decoration-teal-500/50 underline-offset-2 hover:decoration-current dark:text-teal-200 [overflow-wrap:anywhere]">{swatch(colours.get(Code))}{Name}</a>
                                    : <span className="block max-w-[12rem] [overflow-wrap:anywhere]">{swatch(colours.get(Code))}{Name}</span>}
                                <span className={`block max-w-[9rem] truncate text-xs font-normal ${muted}`}>{Code}</span>
                            </th>
                            {totals && modes.map(mode => {
                                const used = staff.byMode.get(mode);
                                const cap = staff.limits.get(mode);
                                const applies = used !== undefined || cap !== undefined;
                                return <Fragment key={mode}>
                                    <td className={`${metric} border-l ${(used ?? 0) > (cap ?? 0) ? overLimit : ''}`}>
                                        {applies ? used ?? 0 : '—'}{cap !== undefined && <span className={`text-xs ${muted}`}>/{cap}</span>}
                                        {applies && <PeriodBar label={mode+' periods'} used={used ?? 0} limit={cap ?? 0} />}
                                    </td>
                                    <td className={`${metric} ${muted}`}>{applies ? (used ?? 0) / 2 : '—'}</td>
                                </Fragment>;
                            })}
                            {!!modes.length && <>
                            <td className={`${metric} border-l`}>
                                <span className="font-semibold">{periods}</span>{limit > 0 && <span className={muted}>/{limit}</span>}
                                <PeriodBar label="Total periods" used={periods} limit={limit} overloaded={overloaded} />
                                <span className={`block text-xs ${overloaded ? overLimit : muted}`}>
                                    {overloaded ? 'Over limit' : limit > 0 ? `${limit - periods} left` : 'Unscheduled'}
                                </span>
                            </td>
                            <td className={`${metric} bg-sky-50/70 font-semibold dark:bg-sky-950/50`}>{periods / 2}</td></>}
                            <td className={`${metric} ${staff.learners > staff.maxLearners ? overLimit : ''}`}>
                                {staff.unknownLearners ? `${staff.learners ? `${staff.learners} known · ` : ''}Pending` : staff.learners}
                                {Number.isFinite(staff.maxLearners) && !staff.unknownLearners && <span className="text-xs">/{staff.maxLearners}</span>}
                            </td>
                        </tr>;
                    })}
                </tbody>)}
            </table>
            {!visible.length && <p className={`p-4 text-sm ${muted}`}>{count ? 'No teachers match your search.' : 'No eligible teachers for these assignments.'}</p>}
        </div>
        <p className={`px-4 py-3 text-xs ${muted}`}>{modes.length ? 'Weekly load · Shown modes across all groups · 2 periods = 1 h' : 'Learners across all groups'}</p>
    </aside>;
}

export default function AllocationGrid({ slots, curriculumKeys, editTeacher, ...props }: CellProps & {
    slots: Slot[];
    curriculumKeys: Map<string, string>;
    editTeacher?: (code:string)=>void;
}) {
    const { columns, groups, departments, teacherCount, modes, sharedPeriods } = useMemo(() => groupSlots(slots,props.model), [slots,props.model]);
    const renderedMerges=new Set<string>();
    const [expanded, setExpanded] = useState(false);
    const colours = useMemo(()=>rosterColours(props.model),[props.model]);
    const gradeStyles = useMemo(()=>{
        const grades = [...new Set(props.model.slots.map(s=>s.programme.Grade))].sort(collator.compare);
        return new Map(grades.map((grade,i)=>[grade,{'--grade-hue':(207+i*137)%360} as CSSProperties]));
    },[props.model]);
    // Layer the tint over grade and hover backgrounds, behind teacher controls.
    const electiveColours = useMemo(()=>{
        const names = [...new Set(props.model.slots.flatMap(s=>s.elective?[s.elective.name]:[]))].sort(collator.compare);
        return new Map(names.map((name,i)=>{
            // Golden-angle spacing keeps neighbouring groups visually distinct.
            const hue = (174 + i * 137.507764) % 360;
            const tint = `hsl(${hue} 75% 50% / 9%)`;
            return [name,{
                heading: `hsl(${hue} 60% 24%)`,
                backgroundImage: `linear-gradient(${tint}, ${tint})`,
            }];
        }));
    },[props.model]);
    const bands = new Map<string,number>();
    for (const [, {elective}] of columns) bands.set(elective,(bands.get(elective) ?? 0)+1);
    const grouped = bands.size > 1 || !bands.has('');
    const subjectWidth = 122;
    const subjectsWidth = columns.length * subjectWidth;
    const groupWidth = `max(min(24rem, 48cqw), 100cqw - ${subjectsWidth}px)`;
    const gradeCounts = useMemo(() => {
        const counts = new Map<string,number>();
        for (const {programme} of groups) counts.set(programme.Grade,(counts.get(programme.Grade) ?? 0)+1);
        return counts;
    }, [groups]);
    const { viewport, updateScroll, controls } = useTableScroll('subjects', subjectWidth, columns.length);
    return <div className={`grid min-w-0 items-start gap-4 ${expanded ? '' : 'lg:grid-cols-[minmax(0,1fr)_clamp(26rem,44vw,54rem)]'}`}>
        <section className={panel}>
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2">
                <h3 className="font-semibold">{groups.length} {groups.length === 1 ? 'group' : 'groups'} <span className={`text-sm font-normal ${muted}`}>· {columns.length} {columns.length === 1 ? 'subject' : 'subjects'}</span></h3>
                <div className="flex items-center gap-1">
                    <button type="button" className="mr-1 hidden rounded px-2 py-1 text-sm font-medium text-brand-primary hover:underline dark:text-rose-300 lg:block"
                        onClick={() => setExpanded(value => !value)}>{expanded ? 'Show teachers alongside' : 'Expand matrix'}</button>
                    {controls}
                </div>
            </div>
            <div ref={viewport} onScroll={updateScroll} tabIndex={0} className="max-h-[var(--workspace-table-height,max(19rem,calc(100dvh-24rem)))] overflow-auto [container-type:inline-size]">
                <table aria-label="Group subject assignments" className="table-fixed border-separate border-spacing-0 text-sm"
                    style={{ width: `calc(${groupWidth} + ${subjectsWidth}px)` }}>
                    <colgroup><col style={{width:groupWidth}} /></colgroup>
                    {[...bands].map(([name,size])=><colgroup key={name} span={size} />)}
                    <thead className="sticky top-0 z-10">
                    {grouped && <tr>
                        <th scope="col" rowSpan={2} className={`${heading} sticky left-0 z-20 border-r border-r-slate-600 pl-3 text-sm`}>Group</th>
                        {[...bands].map(([name,size])=><th key={name} scope="colgroup" colSpan={size}
                            style={{backgroundColor:electiveColours.get(name)?.heading}}
                            className="border-b border-r border-slate-600 bg-slate-700 px-2 py-1 text-center text-xs font-semibold text-white">
                            <span className="block truncate" title={name || 'Core'}>{name || 'Core'}</span>
                        </th>)}
                    </tr>}
                    <tr>
                        {!grouped && <th scope="col" className={`${heading} sticky left-0 z-20 border-r border-r-slate-600 pl-3 text-sm`}>Group</th>}
                        {columns.map(([key, column]) => <th key={key} scope="col" style={{backgroundImage:electiveColours.get(column.elective)?.backgroundImage}} className={`${heading} border-r border-r-slate-600 !px-1.5 [overflow-wrap:anywhere]`}>
                            <span className="block text-xs leading-4">{column.name}</span>
                            <span title={column.department} className="mt-0.5 block truncate font-normal text-slate-300">{column.department}</span>
                        </th>)}
                    </tr></thead>
                    <tbody>{groups.map(({ group, programme, cells, periods, learnerCount }, i) => <Fragment key={group.Code}>
                        {gradeCounts.size>1 && groups[i-1]?.programme.Grade!==programme.Grade && <tr className="allocation-grade-divider" style={gradeStyles.get(programme.Grade)}>
                            <td colSpan={columns.length+1} className="border-y py-1 text-xs text-slate-900 dark:text-white">
                                <span className="sticky left-3 inline-flex items-center gap-2">
                                    <strong>Grade {programme.Grade}</strong>
                                    <span>{gradeCounts.get(programme.Grade)} {gradeCounts.get(programme.Grade)===1?'group':'groups'}</span>
                                </span>
                            </td>
                        </tr>}
                        <tr className={gradeCounts.size>1 ? 'allocation-grade' : 'hover:bg-slate-50 dark:hover:bg-slate-800'}
                            style={gradeCounts.size>1 ? gradeStyles.get(programme.Grade) : undefined}>
                        <th scope="row" className={`${divider} sticky left-0 z-[1] border-r bg-slate-50 px-3 py-2 shadow-[3px_0_5px_-3px_rgba(0,0,0,0.3)] text-left font-normal dark:bg-slate-800`}>
                            <p className="font-bold leading-tight [overflow-wrap:anywhere]" title={programme.ProgramName}>{group.Name}</p>
                            <div className={`mt-1 flex flex-wrap items-center gap-1 text-xs ${muted}`}>
                                <span className="min-w-0 max-w-full"><AcademicColourLabel kind="curriculum" value={curriculumKeys.get(programme.Curriculum) ?? programme.Curriculum}>{programme.Curriculum}</AcademicColourLabel></span>
                                <span aria-hidden="true">·</span>
                                <span className="min-w-0 max-w-full"><AcademicColourLabel kind="mode" value={group.Mode}>{group.Mode}</AcademicColourLabel></span>
                            </div>
                            <p className={`mt-1 text-xs tabular-nums ${muted}`}>{learnerCount === undefined ? 'Learner count pending' : `${learnerCount} projected`} · {group.Learners} max · {periods+(sharedPeriods.get(group.Code)??0)} periods{sharedPeriods.has(group.Code) && ` (${sharedPeriods.get(group.Code)} merged)`}</p>
                        </th>
                        {columns.map(([key, column]) => {
                            const backgroundImage=electiveColours.get(column.elective)?.backgroundImage;
                            const slot = cells.get(key);
                            // A different merge can interrupt this one. Never span an unrelated class.
                            if(slot?.members && groups[i-1]?.cells.get(key)===slot) return null;
                            let span=1;
                            if(slot?.members) while(groups[i+span]?.cells.get(key)===slot) span++;
                            const first=!slot?.members || !renderedMerges.has(slot.key);
                            if(slot?.members) renderedMerges.add(slot.key);
                            return slot ? <td id={first?slot.key:undefined} rowSpan={span} style={{scrollMarginInlineStart:groupWidth,backgroundImage}} tabIndex={-1} key={key}
                                className={`${divider} border-r px-1.5 py-2 ${slot.members ? (backgroundImage?'align-middle':'align-middle bg-teal-50 dark:bg-teal-950') : 'align-top'} focus-within:ring-2 focus-within:ring-inset focus-within:ring-teal-500`}>
                                {slot.members && <p className="mb-1 text-center text-xs font-semibold text-teal-800 dark:text-teal-200"
                                    title={slot.members.map(id=>props.model.groups.get(id)?.Name).join(' + ')}>{slot.group.Name} · {slot.members.length} groups</p>}
                                <AssignmentContent colours={colours} slot={slot} {...props} />
                            </td> :
                                <td key={key} style={{backgroundImage}} className={`${divider} border-r bg-slate-100/70 text-center text-slate-400 dark:bg-slate-800/60`}>
                                    <span aria-label="Not applicable">—</span>
                                </td>;
                        })}
                    </tr></Fragment>)}</tbody>
                </table>
            </div>
        </section>
        <TeacherTable colours={colours} editTeacher={editTeacher} departments={departments} count={teacherCount} modes={modes} />
    </div>;
}
