import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { academicAllocationModel, AcademicAllocationChange } from '../utils/allocation2027';
import { AcademicColourLabel } from './AcademicColours';
import { ArrowLeftIcon, ArrowUpIcon, ChevronDownIcon, MagnifyingGlassIcon } from './Icons';

type Model = ReturnType<typeof academicAllocationModel>;
type Slot = Model['slots'][number];
type Staff = Slot['eligible'][number];
type TeacherRow = {
    staff: Staff;
    subjects: Set<string>;
    periods: number;
    limit: number;
};

const palette = [
    'bg-teal-50 text-teal-900 border-teal-200 dark:bg-teal-950 dark:text-teal-200 dark:border-teal-800',
    'bg-violet-50 text-violet-900 border-violet-200 dark:bg-violet-950 dark:text-violet-200 dark:border-violet-800',
    'bg-sky-50 text-sky-900 border-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:border-sky-800',
    'bg-orange-50 text-orange-900 border-orange-200 dark:bg-orange-950 dark:text-orange-200 dark:border-orange-800',
    'bg-pink-50 text-pink-900 border-pink-200 dark:bg-pink-950 dark:text-pink-200 dark:border-pink-800',
    'bg-indigo-50 text-indigo-900 border-indigo-200 dark:bg-indigo-950 dark:text-indigo-200 dark:border-indigo-800',
];

function teacherColour(code: string) {
    let hash = 0;
    for (const char of code) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return palette[hash % palette.length];
}

const heading = 'sticky top-0 z-10 border-b border-slate-200 bg-brand-navy px-3 py-3 text-left text-xs font-semibold text-white dark:border-slate-700';
const divider = 'border-b border-slate-200 dark:border-slate-700';
const muted = 'text-slate-600 dark:text-slate-300';
const panel = 'min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900';
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function total(values: Map<string, number>) {
    return [...values.values()].reduce((sum, value) => sum + value, 0);
}

function groupSlots(slots: Slot[]) {
    const groups = new Map<string, { group: Slot['group']; programme: Slot['programme']; cells: Map<string, Slot>; periods: number }>();
    const teachers = new Map<string, TeacherRow>();
    const columns = new Map<string, { name: string; department: string }>();
    for (const slot of slots) {
        const { group, programme, subject, department } = slot;
        const row = groups.get(group.Code) ?? { group, programme, cells: new Map<string, Slot>(), periods: 0 };
        // Grade-specific course codes with the same name can share a column across groups.
        const name = subject.CourseSubjectName;
        const key = JSON.stringify([department?.Code, name]);
        const column = row.cells.has(key) ? JSON.stringify([department?.Code, name, subject.CourseCode]) : key;
        columns.set(column, { name: key === column ? name : `${name} · ${subject.CourseCode}`, department: department?.Name || 'No department' });
        row.cells.set(column, slot);
        row.periods += slot.periods;
        groups.set(group.Code, row);
        for (const staff of slot.eligible) {
            let teacher = teachers.get(staff.row.Code);
            if (!teacher) {
                teacher = { staff, subjects: new Set(), periods: total(staff.byMode), limit: total(staff.limits) };
                teachers.set(staff.row.Code, teacher);
            }
            teacher.subjects.add(name);
        }
    }
    return {
        columns: [...columns].sort(([, a], [, b]) => collator.compare(a.department, b.department) || collator.compare(a.name, b.name)),
        groups: [...groups.values()].sort((a, b) => collator.compare(a.programme.Grade, b.programme.Grade) ||
            collator.compare(a.programme.Curriculum, b.programme.Curriculum) || collator.compare(a.group.Name, b.group.Name)),
        teachers: [...teachers.values()],
    };
}

function optionLabel(teacher: Staff, slot: Slot, current: boolean) {
    const { group, scheduled, periods } = slot;
    const used = teacher.byMode.get(group.Mode) ?? 0;
    const limit = teacher.limits.get(group.Mode) ?? 0;
    const learners = teacher.learners + (teacher.groupCodes.has(group.Code) ? 0 : Number(group.Learners));
    const exceeds = (scheduled && used + periods > limit) || learners > teacher.maxLearners;
    const capacity = Number.isFinite(teacher.maxLearners) ? `/${teacher.maxLearners}` : '';
    return [
        teacher.row.Name,
        scheduled && `${used}/${limit} periods`,
        `${teacher.learners}${capacity} learners`,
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

function AssignmentContent({ slot, model, readOnly, busy, save }: CellProps & { slot: Slot }) {
    const { group, subject } = slot;
    const [assignment, ...others] = model.assignments.get(slot.key) ?? [];
    const staff = assignment && model.teachers.get(assignment.Teacher);
    const eligible = [...slot.eligible].sort((a, b) => collator.compare(a.row.Name, b.row.Name));
    const valid = eligible.some(teacher => teacher.row.Code === assignment?.Teacher);
    const overloaded = staff && (staff.learners > staff.maxLearners ||
        (slot.scheduled && (staff.byMode.get(group.Mode) ?? 0) > (staff.limits.get(group.Mode) ?? 0)));
    const warning = assignment ? !valid ? 'Check eligibility' : overloaded ? 'Over capacity' : '' :
        eligible.length ? '' : 'No eligible teacher';
    const title = assignment ? staff?.row.Name ?? assignment.Teacher : 'Unassigned';
    const editable = !readOnly && (Boolean(assignment) || eligible.length > 0);
    return <>
        <div className={`relative flex min-h-9 items-center gap-1 rounded-md border px-2 py-1.5 text-sm font-medium focus-within:ring-2 focus-within:ring-sky-500
            ${assignment ? teacherColour(assignment.Teacher) : 'border-dashed border-slate-300 text-slate-600 dark:border-slate-600 dark:text-slate-300'}
            ${editable ? 'hover:border-sky-500' : ''}`}>
            <span className="min-w-0 grow break-words">{title}</span>
            {editable && <>
                <ChevronDownIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
                <select className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-wait"
                    aria-label={`Teacher for ${subject.CourseSubjectName} · ${group.Name}`}
                    title={`${title} · ${subject.CourseCode}`} disabled={busy} value={assignment?.Teacher ?? ''}
                    onChange={event => void save([{ Class: group.Code, Subject: subject.CourseCode, Teacher: event.target.value }])}>
                    <option value="">{others.length ? 'Remove current teacher' : 'Unassigned'}</option>
                    {assignment && !valid && <option value={assignment.Teacher}>{title} (current)</option>}
                    {eligible.map(teacher => <option key={teacher.row.Code} value={teacher.row.Code}>
                        {optionLabel(teacher, slot, teacher === staff)}
                    </option>)}
                </select>
            </>}
        </div>
        <p className={`mt-1 text-center text-xs tabular-nums ${muted}`}>{slot.scheduled ?
            `${slot.periods} ${slot.periods === 1 ? 'period' : 'periods'} · ${slot.periods / 2} h` : 'No scheduled periods'}</p>
        {others.length > 0 && <p className="text-xs">Also assigned to {others.map(row => model.teachers.get(row.Teacher)?.row.Name ?? row.Teacher).join(', ')}</p>}
        {warning && <p className="mt-1 text-center text-xs font-medium text-amber-800 dark:text-amber-300"
            title="Check the phase, department, teaching subjects and mode in Settings.">{warning}</p>}
    </>;
}

const sortLabels = ['Teacher', 'Periods', 'Hours', 'Learners'] as const;
type SortKey = typeof sortLabels[number];

function TeacherTable({ rows }: { rows: TeacherRow[] }) {
    const [search, setSearch] = useState('');
    const [expanded, setExpanded] = useState('');
    const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({ key: 'Teacher', ascending: true });
    const visible = rows.filter(({ staff }) => [staff.row.Name, staff.row.Code].some(value =>
        value.toLowerCase().includes(search.trim().toLowerCase()))).sort((a, b) => {
        const order = sort.key === 'Teacher' ? collator.compare(a.staff.row.Name, b.staff.row.Name) :
            sort.key === 'Learners' ? a.staff.learners - b.staff.learners : a.periods - b.periods;
        return sort.ascending ? order : -order;
    });
    return <aside aria-label="Eligible teachers and workloads" className={panel}>
        <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2">
            <h3 className="font-semibold">Eligible teachers <span className={`text-sm font-normal ${muted}`}>({rows.length})</span></h3>
            <label className="relative min-w-0 grow basis-28">
                <MagnifyingGlassIcon className="absolute left-2 top-2.5 h-4 w-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                <input type="search" aria-label="Search eligible teachers" placeholder="Search teachers" value={search}
                    className="w-full rounded-md border border-slate-300 bg-transparent py-2 pl-8 pr-2 text-sm dark:border-slate-600"
                    onChange={event => setSearch(event.target.value)} />
            </label>
        </div>
        <div className="max-h-[max(16rem,calc(100dvh-26rem))] overflow-auto" tabIndex={0}>
            <table aria-label="Eligible teachers" className="w-full min-w-[22rem] border-separate border-spacing-0 text-sm tabular-nums">
                <thead><tr>{sortLabels.map(key => <th key={key} scope="col" className={`${heading} h-[3.875rem] px-2`}
                    aria-sort={sort.key !== key ? 'none' : sort.ascending ? 'ascending' : 'descending'}>
                    <button className={`flex min-h-6 w-full items-center gap-1 hover:underline ${key === 'Teacher' ? 'pl-1' : 'justify-center'}`}
                        onClick={() => setSort({ key, ascending: sort.key === key ? !sort.ascending : key === 'Teacher' })}>
                        {key}
                        {sort.key === key && <ArrowUpIcon aria-hidden="true" className={`h-3 w-3 ${sort.ascending ? '' : 'rotate-180'}`} />}
                    </button>
                </th>)}</tr></thead>
                <tbody>
                    {visible.map(({ staff, subjects, periods, limit }) => {
                        const { Code, Name } = staff.row;
                        const open = expanded === Code;
                        const modes = [...new Set([...staff.limits.keys(), ...staff.byMode.keys()])];
                        const overloaded = modes.some(mode => (staff.byMode.get(mode) ?? 0) > (staff.limits.get(mode) ?? 0));
                        return <Fragment key={Code}>
                            <tr className="hover:bg-slate-50 dark:hover:bg-slate-800">
                                <th scope="row" className={`${divider} w-full py-2 pl-3 pr-1 text-left font-medium`}>
                                    <button type="button" aria-expanded={open} onClick={() => setExpanded(open ? '' : Code)}
                                        className="flex w-full items-center gap-2 rounded py-1 text-left">
                                        <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs ${teacherColour(Code)}`}>
                                            {Name.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}
                                        </span>
                                        <span className="min-w-0 grow [overflow-wrap:anywhere]">{Name}</span>
                                        <ChevronDownIcon aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${open ? 'rotate-180' : ''}`} />
                                    </button>
                                </th>
                                <td className={`${divider} whitespace-nowrap px-2 py-2 text-center`}>
                                    <span className="font-semibold">{periods}</span>{limit > 0 && <span className={muted}>/{limit}</span>}
                                    <div className="my-1 h-1 w-full overflow-hidden rounded bg-slate-200 dark:bg-slate-700">
                                        <div className={`h-full rounded ${overloaded ? 'bg-red-500' : periods === limit ? 'bg-amber-500' : 'bg-teal-500'}`}
                                            style={{ width: `${limit ? Math.min(100, 100 * periods / limit) : 0}%` }} />
                                    </div>
                                    <span className={`block text-xs ${overloaded ? 'text-red-700 dark:text-red-300' : muted}`}>
                                        {overloaded ? 'Over limit' : limit > 0 ? `${limit - periods} left` : 'Unscheduled'}
                                    </span>
                                </td>
                                <td className={`${divider} bg-sky-50/70 px-2 text-center font-semibold dark:bg-sky-950/50`}>{periods / 2}</td>
                                <td className={`${divider} whitespace-nowrap px-2 text-center ${staff.learners > staff.maxLearners ? 'font-semibold text-red-700 dark:text-red-300' : ''}`}>
                                    {staff.learners}{Number.isFinite(staff.maxLearners) && <span className="text-xs">/{staff.maxLearners}</span>}
                                </td>
                            </tr>
                            {open && <tr><td colSpan={4} className={`${divider} space-y-1 bg-slate-50 px-4 py-3 text-xs dark:bg-slate-800`}>
                                <p className="font-medium">{Code} · Eligible for {[...subjects].sort().join(', ')}</p>
                                {modes.map(mode => {
                                    const used = staff.byMode.get(mode) ?? 0;
                                    const limit = staff.limits.get(mode);
                                    const remaining = (limit ?? 0) - used;
                                    return <p className="flex flex-wrap items-center justify-between gap-1" key={mode}>
                                        <AcademicColourLabel kind="mode" value={mode}>{mode}</AcademicColourLabel>
                                        {limit === undefined && !used ? 'No scheduled periods' :
                                            `${used}/${limit ?? 0} periods · ${used / 2} h · ${remaining < 0 ? `${-remaining} over` : `${remaining} left`}`}
                                    </p>;
                                })}
                            </td></tr>}
                        </Fragment>;
                    })}
                </tbody>
            </table>
            {!visible.length && <p className={`p-4 text-sm ${muted}`}>{rows.length ? 'No teachers match your search.' : 'No eligible teachers for these assignments.'}</p>}
        </div>
        <p className={`px-4 py-3 text-xs ${muted}`}>Weekly totals across all groups and modes. Hours = periods ÷ 2.</p>
    </aside>;
}

export default function AllocationGrid({ slots, curriculumKeys, ...props }: CellProps & {
    slots: Slot[];
    curriculumKeys: Map<string, string>;
}) {
    const { columns, groups, teachers } = useMemo(() => groupSlots(slots), [slots]);
    const viewport = useRef<HTMLDivElement>(null);
    const [expanded, setExpanded] = useState(false);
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
        updateScroll();
        return () => observer.disconnect();
    }, [columns.length]);
    return <div className={`grid min-w-0 items-start gap-4 ${expanded ? '' : 'lg:grid-cols-[minmax(0,1fr)_clamp(24rem,32vw,31rem)]'}`}>
        <section className={panel}>
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2">
                <h3 className="font-semibold">{groups.length} {groups.length === 1 ? 'group' : 'groups'} <span className={`text-sm font-normal ${muted}`}>· {columns.length} {columns.length === 1 ? 'subject' : 'subjects'}</span></h3>
                <div className="flex items-center gap-1">
                    <button type="button" className="mr-1 hidden rounded px-2 py-1 text-sm font-medium text-brand-primary hover:underline dark:text-rose-300 lg:block"
                        onClick={() => setExpanded(value => !value)}>{expanded ? 'Show teachers alongside' : 'Expand matrix'}</button>
                    {(overflow.left || overflow.right) && [-1, 1].map(direction => <button key={direction} type="button"
                        disabled={direction === 1 ? !overflow.right : !overflow.left}
                        aria-label={direction === 1 ? 'Scroll subjects right' : 'Scroll subjects left'}
                        className="rounded-md border border-slate-300 p-2 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-600 dark:hover:bg-slate-800"
                        onClick={() => viewport.current?.scrollBy({ left: direction * 168, behavior: 'smooth' })}>
                        <ArrowLeftIcon className={`h-4 w-4 ${direction === 1 ? 'rotate-180' : ''}`} />
                    </button>)}
                </div>
            </div>
            <div ref={viewport} onScroll={updateScroll} tabIndex={0} className="max-h-[max(19rem,calc(100dvh-24rem))] overflow-auto [--group-width:8.5rem] sm:[--group-width:11rem]">
                <table aria-label="Group subject assignments" className="w-full table-fixed border-separate border-spacing-0 text-sm"
                    style={{ minWidth: `calc(var(--group-width) + ${columns.length * 168}px)` }}>
                    <thead><tr>
                        <th scope="col" className={`${heading} left-0 z-20 w-[var(--group-width)] border-r border-r-slate-600 text-sm`}>Group</th>
                        {columns.map(([key, column]) => <th key={key} scope="col" className={`${heading} border-r border-r-slate-600 [overflow-wrap:anywhere]`}>
                            <span className="block text-sm">{column.name}</span>
                            <span className="mt-0.5 block font-normal text-slate-300">{column.department}</span>
                        </th>)}
                    </tr></thead>
                    <tbody>{groups.map(({ group, programme, cells, periods }) => <tr className="hover:bg-slate-50 dark:hover:bg-slate-800" key={group.Code}>
                        <th scope="row" className={`${divider} sticky left-0 z-[1] border-r bg-slate-50 px-3 py-2 text-left font-normal dark:bg-slate-800`}>
                            <p className="font-semibold [overflow-wrap:anywhere]" title={programme.ProgramName}>{group.Name}</p>
                            <div className={`mt-1 flex flex-wrap items-center gap-1 text-xs ${muted}`}>
                                <span className="after:ml-1 after:content-['·']"><AcademicColourLabel kind="curriculum" value={curriculumKeys.get(programme.Curriculum) ?? programme.Curriculum}>{programme.Curriculum}</AcademicColourLabel></span>
                                <span><AcademicColourLabel kind="mode" value={group.Mode}>{group.Mode}</AcademicColourLabel></span>
                            </div>
                            <p className={`mt-1 text-xs tabular-nums ${muted}`}>{group.Learners} learners · {periods} periods</p>
                        </th>
                        {columns.map(([key]) => {
                            const slot = cells.get(key);
                            return slot ? <td key={key} className={`${divider} border-r p-2 align-top`}>
                                <AssignmentContent slot={slot} {...props} />
                            </td> :
                                <td key={key} className={`${divider} border-r bg-slate-100/70 text-center text-slate-400 dark:bg-slate-800/60`}>
                                    <span aria-label="Not applicable">—</span>
                                </td>;
                        })}
                    </tr>)}</tbody>
                </table>
            </div>
        </section>
        <TeacherTable rows={teachers} />
    </div>;
}
