import { electiveColours } from '../utils/electiveColours';
import OutstandingItems from './OutstandingItems';
import {encode,startOf,endOf,overlaps,unavailableAt} from '../utils/phaseRules';
import {useMemo,useRef,useState} from 'react';
import {suggestAllFixes, suggestFix, type LessonMove, days, lessonsFor, timeLabel, slotLabel, type PhaseSchedule} from '../utils/phaseTimetable';
import {teachingGroups,type SetupData} from '../utils/academicSetup2027';

const button = 'rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600';
export default function PhaseTimetable({data,schedule,editable,busy,ready,change,revision}:{
    revision?:number;
    data:SetupData; schedule:PhaseSchedule; editable:boolean; busy:boolean; ready:boolean;
    change:(action:string,lesson?:number,slot?:number,fix?:LessonMove[])=>void;
}) {
    const [filter,setFilter]=useState('');
    const [selected,select]=useState(-1);
    const {times,blocked,generated,rules,pinned}=schedule;
    const weekdays=[...rules.days].sort();
    const names=weekdays.map(d=>days[d]);
    const electiveStyles=useMemo(()=>electiveColours(data),[data.subjects,data.electiveGroups]);
    const lessons=lessonsFor(data,rules);
    const groups=new Map(teachingGroups(data).map(g=>[g.Code,g.Name]));
    const staff=new Map(data.teachers.map(t=>[t.Code,t.Name]));
    const subjects=new Map(data.subjects.map(s=>[s.CourseCode,s.CourseSubjectName]));
    const missing=lessons.flatMap((_,i)=>times[i]===-1?[i]:[]);
    const dialog=useRef<HTMLDialogElement>(null);
    const [preview,setPreview]=useState<{moves:LessonMove[]; version:string}>();
    const previewVersion=()=>JSON.stringify([revision,schedule,lessons.map(l=>[l.group,l.subject,l.occurrence,l.teachers])]);
    const stale=preview && (!editable || !ready || preview.version!==previewVersion());
    const resolved=new Set(preview?.moves.filter(([,from])=>from<0).map(([i])=>i));
    const manual=missing.filter(i=>!resolved.has(i));
    const members=(i:number)=>lessons[i].members??[lessons[i].group];
    const sharedClass=(i:number,j:number)=>members(i).some(code=>members(j).includes(code));
    const visible=(i:number)=>!filter || filter==='g'+lessons[i].group || lessons[i].parts?.some(p=>p.group && 'g'+p.group===filter) || members(i).some(c=>'g'+c===filter) || lessons[i].teachers.some(t=>'t'+t===filter);
    const cells=new Map<number,number[]>();
    times.forEach((t,i)=>{
        if(t<0 || !visible(i)) return;
        const list=cells.get(t) ?? [];
        list.push(i);
        cells.set(t,list);
    });
    const rows=[...new Set(lessons.flatMap((l,i)=>visible(i)?l.choices.map(t=>encode(0,startOf(t),endOf(t))):[]))].sort((a,b)=>startOf(a)-startOf(b)||endOf(a)-endOf(b));
    const index=lessons[selected] && visible(selected)?selected:missing.find(visible) ?? -1;
    const current=lessons[index];
    // Stay within the active filter first and wrap around skipped lessons.
    const remaining=missing.filter(i=>i!==index);
    const nextGap=remaining.find(i=>i>index && visible(i)) ?? remaining.find(visible)
        ?? remaining.find(i=>i>index) ?? remaining[0];
    const fix=editable && ready && current && times[index]<0 ? suggestFix(lessons,schedule,index) : [];
    function subjectLabel(l:typeof lessons[number]) {
        return l.parts?.map(p=>[subjects.get(p.subject),p.group && groups.get(p.group)].filter(Boolean).join(' · ')).join(' / ') ?? subjects.get(l.subject);
    }
    function label(i:number) {
        const l=lessons[i];
        return [l.parts?.[0]?.group?'':groups.get(l.group),subjectLabel(l),l.teachers.map(t=>staff.get(t)).join(', ')].filter(Boolean).join(' · ');
    }
    const editor = useRef<HTMLDivElement>(null);
    const [origin,setOrigin] = useState<{key:string; time:number} | null>(null);
    function lessonKey(i:number) {
        const {group,subject,occurrence,teachers}=lessons[i];
        return JSON.stringify([group,subject,occurrence,teachers]);
    }
    function locate(i:number, fromTime?:number) {
        setOrigin(fromTime===undefined ? null : {key:lessonKey(index),time:fromTime});
        if (!visible(i)) setFilter('');
        select(i);
        requestAnimationFrame(() => {
            editor.current?.scrollIntoView({block:'center'});
            (editor.current?.querySelector('select') ?? editor.current)?.focus({preventScroll:true});
        });
    }
    function collision(t:number,target:number) {
        return times.findIndex((slot,i)=>i!==target && slot>=0 && overlaps(slot,t) &&
            (sharedClass(i,target) || lessons[i].teachers.some(code=>lessons[target].teachers.includes(code))));
    }
    function conflict(t:number,target=index): {reason:string; other?:number} | undefined {
        const unavailable=unavailableAt(rules,lessons[target].teachers,t);
        if(unavailable) return {reason:staff.get(unavailable)+' unavailable'};
        if(blocked.some(([code,used])=>lessons[target].teachers.includes(code) && used.includes(t))) return {reason:'Teacher busy in another phase'};
        const other=collision(t,target);
        return other<0 ? undefined : {other,reason:(sharedClass(other,target)?'Group':'Teacher')+' busy · '+label(other)};
    }
    const source = origin ? missing.find(i=>lessonKey(i)===origin.key) : undefined;
    const canReturn = origin && source!==undefined && source!==index && lessons[source].choices.includes(origin.time);
    function card(i:number) {
        const l=lessons[i];
        const colour=l.parts && electiveStyles.get(l.parts[0]?.subject);
        return <button key={i} style={colour?{borderColor:colour.accent,backgroundImage:colour.backgroundImage,backgroundColor:i===index?colour.heading:undefined}:undefined} type="button" aria-pressed={i===index} disabled={busy}
            className={'mb-1 block w-full rounded-lg border-l-4 p-2 text-left text-xs '+(i===index?'border-teal-300 bg-teal-800 text-white':colour?'bg-white text-slate-900 dark:bg-slate-900 dark:text-white':'border-teal-500 bg-teal-50 text-teal-950 dark:bg-teal-950 dark:text-teal-100')}
            onClick={()=>locate(i)}>
            <strong className="block">{subjectLabel(l)}{!l.parts?.[0]?.group && ' · '+groups.get(l.group)}</strong>
            {l.parts ? l.parts.map(p=>p.teachers.map(t=>staff.get(t)).join(', ')).join(' / ') : l.teachers.map(t=>staff.get(t)).join(', ')} · #{l.occurrence}{pinned.includes(i) && ' · Fixed'}
        </button>;
    }
    return <section className="space-y-3 rounded-xl border bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Weekly timetable</h2>
            <span className="text-sm tabular-nums">{lessons.length-missing.length} of {lessons.length} periods scheduled</span>
        </div>
        <p className="text-sm"> {names.map(d=>d.slice(0,3)).join(' · ')} · {rules.periods.length} period rules · {rules.breaks.length} breaks · {rules.unavailable.length} unavailable times
            {generated && ' · '+pinned.length+(pinned.length===1?' fixed lesson':' fixed lessons')}</p>
        {!!rules.breaks.length && <details className="text-sm">
            <summary className="cursor-pointer font-semibold">Break times</summary>
            {rules.breaks.map((b,i)=><p key={i}>{b.start}–{b.end} · {b.days.filter(d=>weekdays.includes(d)).map(d=>days[d].slice(0,3)).join(', ') || 'No active days'}</p>)}
        </details>}
        {editable && <div className="flex flex-wrap gap-2">
            <button className={button+' bg-teal-800 text-white'} disabled={busy || !ready || !lessons.length}
                onClick={()=>{if(!generated || window.confirm('Replace all manual placements for this phase?')){setOrigin(null);select(-1);change('generate');}}}>
                {generated?'Regenerate timetable':'Generate timetable'}
            </button>
            {generated && <button className={button} disabled={busy||!ready} onClick={()=>change('optimise')}>Optimise timetable</button>}
            {generated && !!missing.length && <button className={button+' bg-teal-800 text-white'} disabled={busy || !ready}
                onClick={()=>{
                    setPreview({moves:suggestAllFixes(lessons,schedule),version:previewVersion()});
                    dialog.current?.showModal();
                }}>Fix all clashes</button>}
        </div>}
        <dialog ref={dialog} aria-label="Review clash fixes" onClose={()=>setPreview(undefined)}
            className="m-auto w-[min(94vw,38rem)] rounded-xl p-5 text-sm shadow-xl backdrop:bg-slate-950/50 dark:bg-slate-900 dark:text-white">
            <h3 className="text-lg font-bold">Review clash fixes · Whole phase</h3>
            {stale ? <p role="alert">The timetable changed. Open a new preview.</p> : preview && <>
                <p className="my-2 font-medium">{resolved.size} to fix · {preview.moves.length-resolved.size} other lessons moved · {manual.length} for manual review</p>
                <div className="max-h-[50vh] overflow-auto">
                    {preview.moves.map(([i,from,to])=><div key={i} className="border-t py-2 dark:border-slate-700">
                        <strong>{label(i)} · #{lessons[i].occurrence}</strong>
                        <p>{from<0?'Unscheduled':slotLabel(from)} → {slotLabel(to)}</p>
                    </div>)}
                    {!!manual.length && <details className="border-t py-2" open={!resolved.size}>
                        <summary className="cursor-pointer font-semibold">Manual review ({manual.length})</summary>
                        {manual.map(i=><button key={i} className="block py-1 text-left underline" onClick={()=>{
                            dialog.current?.close();
                            locate(i);
                        }}>{label(i)} · #{lessons[i].occurrence} →</button>)}
                    </details>}
                </div>
            </>}
            <div className="mt-4 flex justify-end gap-2">
                <button className={button} onClick={()=>dialog.current?.close()}>Cancel</button>
                {preview && !stale && !!resolved.size && <button className={button+' bg-teal-800 text-white'} disabled={busy}
                    onClick={()=>{
                        dialog.current?.close();
                        setOrigin(null);
                        select(-1);
                        setFilter('');
                        change('fixAll',undefined,undefined,preview.moves);
                    }}>Apply safe fixes</button>}
            </div>
        </dialog>
        {!ready && <p className="text-sm">Resolve allocation issues in the matrix before scheduling.</p>}
        {generated && <>
            <p className="text-xs">Optimising can move automatic placements to resolve clashes and spread lessons across days. Moving a lesson fixes it in place. Choose Unscheduled to release it.</p>
            <select aria-label="Timetable view" className={button+' max-w-full dark:bg-slate-900'} value={filter} onChange={e=>{setFilter(e.target.value);setOrigin(null);select(-1);}}>
                <option value="">Whole phase</option>
                <optgroup label="Groups">{[...groups].map(([id,name])=><option key={id} value={'g'+id}>{name}</option>)}</optgroup>
                <optgroup label="Teachers">{[...staff].map(([id,name])=><option key={id} value={'t'+id}>{name}</option>)}</optgroup>
            </select>
            <OutstandingItems disabled={busy} jump={key=>locate(Number(key))}
                items={missing.map(i=>({key:String(i),label:label(i)+' · #'+lessons[i].occurrence}))}/>
            {current ? <div ref={editor} tabIndex={-1} className="rounded-lg border p-3 text-sm focus-within:ring-2 focus-within:ring-teal-500">
                {canReturn && origin && source!==undefined && <button type="button" disabled={busy}
                    className="mb-2 block text-left text-xs font-semibold text-teal-800 hover:underline dark:text-teal-200"
                    onClick={()=>locate(source)}>
                    ← Back to {label(source)} · #{lessons[source].occurrence} · {slotLabel(origin.time)} {conflict(origin.time,source) ? 'still blocked' : 'now free'}
                </button>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>{label(index)} · #{current.occurrence}</strong>
                    {nextGap!==undefined && !canReturn && <button type="button" disabled={busy}
                        className="rounded px-2 py-1 text-xs font-semibold text-teal-800 hover:underline dark:text-teal-200"
                        title={label(nextGap)+' · #'+lessons[nextGap].occurrence}
                        onClick={()=>locate(nextGap)}>
                        Next clash · {missing.length} left →
                    </button>}
                </div>
                {editable && ready && <div className="mt-2">
                    {!!fix.length && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-teal-50 p-3 text-teal-950 dark:bg-teal-950 dark:text-teal-100">
                        <div>
                            <strong>Suggested · {slotLabel(fix[0][2])}</strong>
                            {fix.length===1 && <p className="text-xs">No other lessons move</p>}
                            {fix.slice(1).map(([i,from,to])=><p key={i} className="text-xs">
                                Move {label(i)} · #{lessons[i].occurrence} · {slotLabel(from)} → {slotLabel(to)}
                            </p>)}
                        </div>
                        <button type="button" disabled={busy} className={button+' bg-teal-800 text-white'}
                            onClick={()=>{
                                // Keep the previewed lesson selected through the save and refresh.
                                select(index);
                                change('fix',index,undefined,fix);
                            }}>Apply fix</button>
                    </div>}
                    <select aria-label="Move lesson" disabled={busy} className={button+' max-w-full dark:bg-slate-900'} value={times[index]}
                        onChange={e=>change('move',index,Number(e.target.value))}>
                        <option value={-1}>Unscheduled</option>
                        {current.choices.map(t=>{
                            const reason=conflict(t)?.reason;
                            return <option key={t} disabled={!!reason} value={t}>{slotLabel(t)}{reason && ' · '+reason}</option>;
                        })}
                    </select>
                    {times[index]<0 && <ul className="mt-2 max-h-32 overflow-auto text-xs">
                        {current.choices.map(t=>{
                            const clash = conflict(t);
                            if (!clash) return null;
                            const {other,reason} = clash;
                            const text = slotLabel(t)+' · '+reason;
                            return <li key={t}>{other!==undefined ?
                                <button type="button" disabled={busy} className="py-1 text-left underline underline-offset-2"
                                    onClick={()=>locate(other,t)}>{text} · #{lessons[other].occurrence} →</button> : text}</li>;
                        })}
                    </ul>}
                    {!fix.length && <p className="mt-2 text-xs">{!current.choices.length?'No teaching periods remain for this mode. Check days, periods and breaks in Timetable settings.':
                        current.choices.every(t=>!!conflict(t))?'No free slot. Check the unavailable times above, optimise or release a fixed lesson.':
                        'Moves save immediately. Choosing Unscheduled frees its period.'}</p>}
                </div>}
            </div> : <p className="text-sm">{editable?'Select a lesson to move it.':'Review the schedule alongside the allocation matrix.'}</p>}
            {filter && <p className="text-sm">Scheduled time · {times.reduce((n,t,i)=>n+(t>=0&&visible(i)?endOf(t)-startOf(t):0),0)} minutes this week</p>}
            <div className="max-h-[65vh] overflow-auto">
                <table aria-label="Weekly phase timetable" className="w-full min-w-[780px] table-fixed text-sm">
                    <thead className="sticky top-0 bg-slate-800 text-white"><tr><th className="w-28 p-2">Time</th>{names.map(d=><th key={d}>{d}</th>)}</tr></thead>
                    <tbody>{rows.map(row=><tr key={row} className="border-b dark:border-slate-700">
                        <th className="p-2 text-xs">{timeLabel(row)}</th>
                        {weekdays.map(day=><td className="border-l p-1 align-top dark:border-slate-700" key={day}>{cells.get(encode(day,startOf(row),endOf(row)))?.map(card)}</td>)}
                    </tr>)}</tbody>
                </table>
            </div>
        </>}
    </section>;
}
