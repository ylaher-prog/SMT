import {useState} from 'react';
import {days, lessonsFor, timeLabel, slotLabel, type PhaseSchedule} from '../utils/phaseTimetable';
import type {SetupData} from '../utils/academicSetup2027';

const button = 'rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-600';
export default function PhaseTimetable({data,schedule,editable,busy,ready,change}:{
    data:SetupData; schedule:PhaseSchedule; editable:boolean; busy:boolean; ready:boolean;
    change:(action:string,lesson?:number,slot?:number)=>void;
}) {
    const [filter,setFilter]=useState('');
    const [selected,select]=useState(-1);
    const {times,blocked,generated}=schedule;
    const lessons=lessonsFor(data);
    const groups=new Map(data.groups.map(g=>[g.Code,g.Name]));
    const staff=new Map(data.teachers.map(t=>[t.Code,t.Name]));
    const subjects=new Map(data.subjects.map(s=>[s.CourseCode,s.CourseSubjectName]));
    const missing=lessons.flatMap((_,i)=>times[i]===-1?[i]:[]);
    const visible=(i:number)=>!filter || filter==='g'+lessons[i].group || lessons[i].teachers.some(t=>'t'+t===filter);
    const cells=new Map<number,number[]>();
    times.forEach((t,i)=>{
        if(t<0 || !visible(i)) return;
        const list=cells.get(t) ?? [];
        list.push(i);
        cells.set(t,list);
    });
    const rows=[...new Set(lessons.flatMap((l,i)=>visible(i)?l.choices.map(t=>t%48):[]))].sort((a,b)=>a-b);
    const index=lessons[selected] && visible(selected)?selected:missing.find(visible) ?? -1;
    const current=lessons[index];
    function label(i:number) {
        const l=lessons[i];
        return [groups.get(l.group),subjects.get(l.subject),l.teachers.map(t=>staff.get(t)).join(', ')].join(' · ');
    }
    function conflict(t:number) {
        if(blocked.some(([code,used])=>current.teachers.includes(code) && used.includes(t))) return 'Teacher busy in another phase';
        const other=times.findIndex((slot,i)=>i!==index && slot===t &&
            (lessons[i].group===current.group || lessons[i].teachers.some(code=>current.teachers.includes(code))));
        return other<0?'':(lessons[other].group===current.group?'Group':'Teacher')+' busy · '+label(other);
    }
    function card(i:number) {
        const l=lessons[i];
        return <button key={i} type="button" aria-pressed={i===index} disabled={busy}
            className={'mb-1 block w-full rounded-lg border-l-4 p-2 text-left text-xs '+(i===index?'border-teal-300 bg-teal-800 text-white':'border-teal-500 bg-teal-50 text-teal-950 dark:bg-teal-950 dark:text-teal-100')}
            onClick={()=>select(i)}>
            <strong className="block">{subjects.get(l.subject)} · {groups.get(l.group)}</strong>
            {l.teachers.map(t=>staff.get(t)).join(', ')} · #{l.occurrence}
        </button>;
    }
    return <section className="space-y-3 rounded-xl border bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Weekly timetable</h2>
            <span className="text-sm tabular-nums">{lessons.length-missing.length} of {lessons.length} periods scheduled</span>
        </div>
        <p className="text-sm">Uses the sandbox Live and Flipped teaching periods. Self-paced subjects have no scheduled lessons.</p>
        {editable && <div className="flex flex-wrap gap-2">
            <button className={button+' bg-teal-800 text-white'} disabled={busy || !ready || !lessons.length}
                onClick={()=>{if(!generated || window.confirm('Replace all manual placements for this phase?')){select(-1);change('generate');}}}>
                {generated?'Regenerate timetable':'Generate timetable'}
            </button>
            {generated && !!missing.length && <button className={button} disabled={busy || !ready} onClick={()=>change('fill')}>Fill open periods</button>}
        </div>}
        {!ready && <p className="text-sm">Resolve allocation issues in the matrix before scheduling.</p>}
        {generated && <>
            <select aria-label="Timetable view" className={button+' max-w-full dark:bg-slate-900'} value={filter} onChange={e=>{setFilter(e.target.value);select(-1);}}>
                <option value="">Whole phase</option>
                <optgroup label="Groups">{[...groups].map(([id,name])=><option key={id} value={'g'+id}>{name}</option>)}</optgroup>
                <optgroup label="Teachers">{[...staff].map(([id,name])=><option key={id} value={'t'+id}>{name}</option>)}</optgroup>
            </select>
            {!!missing.length && <div className="rounded-lg bg-amber-50 p-3 text-amber-950">
                <strong>{missing.length} unscheduled across the phase</strong>
                <div className="mt-2 grid max-h-40 gap-2 overflow-y-auto sm:grid-cols-3">{missing.filter(visible).map(card)}</div>
            </div>}
            {current ? <div className="rounded-lg border p-3 text-sm">
                <strong>{label(index)} · #{current.occurrence}</strong>
                {editable && ready && <div className="mt-2">
                    <select aria-label="Move lesson" disabled={busy} className={button+' max-w-full dark:bg-slate-900'} value={times[index]}
                        onChange={e=>change('move',index,Number(e.target.value))}>
                        <option value={-1}>Unscheduled</option>
                        {current.choices.map(t=>{
                            const reason=conflict(t);
                            return <option key={t} disabled={!!reason} value={t}>{slotLabel(t)}{reason && ' · '+reason}</option>;
                        })}
                    </select>
                    <p className="mt-2 text-xs">{!current.choices.length?'No teaching grid matches this delivery mode. Check Academic Setup.':
                        current.choices.every(t=>!!conflict(t))?'No free slot. Move a conflicting lesson or change the allocation.':
                        'Moves save immediately. Choosing Unscheduled frees its period.'}</p>
                </div>}
            </div> : <p className="text-sm">{editable?'Select a lesson to move it.':'Review the schedule alongside the allocation matrix.'}</p>}
            <div className="max-h-[65vh] overflow-auto">
                <table aria-label="Weekly phase timetable" className="w-full min-w-[780px] table-fixed text-sm">
                    <thead className="sticky top-0 bg-slate-800 text-white"><tr><th className="w-28 p-2">Time</th>{days.map(d=><th key={d}>{d}</th>)}</tr></thead>
                    <tbody>{rows.map(row=><tr key={row} className="border-b dark:border-slate-700">
                        <th className="p-2 text-xs">{timeLabel(row)}</th>
                        {days.map((day,i)=><td className="border-l p-1 align-top dark:border-slate-700" key={day}>{cells.get(i*48+row)?.map(card)}</td>)}
                    </tr>)}</tbody>
                </table>
            </div>
        </>}
    </section>;
}
