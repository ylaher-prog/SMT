import { useState } from 'react';
import { days, defaults, rulesProblem, type PhaseRules, type WindowRule } from '../utils/phaseRules';
import { usesScheduledPeriods, type SetupData } from '../utils/academicSetup2027';

const field='rounded-lg border border-slate-300 px-2 py-2 text-sm dark:border-slate-600 dark:bg-slate-900';
const button=field+' font-semibold disabled:opacity-50';
function DayButtons({value,onChange,label}:{value:number[];onChange:(v:number[])=>void; label:string}) {
    return <div className="flex flex-wrap gap-1" role="group" aria-label={label}>{days.map((day,i)=>{
        const on=value.includes(i);
        return <button key={day} type="button" aria-pressed={on} aria-label={day} title={day}
            className={'rounded-md border px-2 py-2 text-xs font-medium '+(on?'border-teal-800 bg-teal-800 text-white':'border-slate-300 dark:border-slate-600')}
            onClick={()=>onChange(on?value.filter(d=>d!==i):[...value,i].sort())}>{day.slice(0,3)}</button>;
    })}</div>;
}

const titles={periods:'Periods',breaks:'Breaks',unavailable:'Teacher availability'};
type Section=keyof typeof titles;
export default function PhaseRulesEditor({rules,data,editable,busy,save,cancel,generated}:{
    rules:PhaseRules;data:SetupData;editable:boolean;busy:boolean;generated:boolean;
    save:(rules:PhaseRules)=>void;cancel:()=>void;
}) {
    const [draft,setDraft]=useState(rules);
    const [section,setSection]=useState<Section>('periods');
    const [teacher,setTeacher]=useState(data.teachers[0]?.Code ?? '');
    const [all,setAll]=useState(true);
    const staff=new Map(data.teachers.map(t=>[t.Code,t.Name]));
    const modes=[...new Set([...data.groups.map(g=>g.Mode).filter(usesScheduledPeriods),...draft.periods.map(p=>p.mode),...defaults.periods.map(p=>p.mode)])].filter(Boolean);
    const error=rulesProblem(draft,new Set(staff.keys()));
    const changed=JSON.stringify(draft)!==JSON.stringify(rules);
    const rows=draft[section];
    function change(i:number,patch?:Partial<WindowRule> & {mode?:string;teacher?:string}) {
        const next=patch?rows.map((r,k)=>k===i?{...r,...patch}:r):rows.filter((_,k)=>k!==i);
        setDraft({...draft,[section]:next});
    }
    function add() {
        const row={days:draft.days.slice(),start:'08:00',end:'08:30'};
        if(section==='breaks') setDraft({...draft,breaks:[...draft.breaks,{...row,start:'10:00',end:'10:30'}]});
        if(section==='periods') setDraft({...draft,periods:[...draft.periods,{...row,mode:''}]});
        if(section==='unavailable') setDraft({...draft,unavailable:[...draft.unavailable,{...row,teacher}]});
    }
    return <section className="space-y-4 rounded-xl border p-4 dark:border-slate-700">
        <h3 className="text-lg font-semibold">Timetable settings</h3>
        <fieldset disabled={!editable||busy} className="space-y-2">
            <legend className="text-sm font-medium">Teaching days</legend>
            <DayButtons label="Teaching days" value={draft.days} onChange={v=>setDraft({...draft,days:v})}/>
            <p className="text-xs">Only periods on active teaching days can be scheduled. Select the days for each period below.</p>
        </fieldset>
        <div className="flex flex-wrap gap-2">{(Object.keys(titles) as Section[]).map(s=>
            <button className={button+(s===section?' bg-slate-800 text-white dark:bg-teal-800':'')} key={s} aria-pressed={s===section} onClick={()=>setSection(s)}>{titles[s]} ({draft[s].length})</button>)}</div>
        <p className="text-sm">{section==='unavailable'?'Teachers are available by default. Add the times they cannot teach in this phase.':
            section==='breaks'?'Breaks block any overlapping period across all modes.':'Set start and end times for one weekly lesson. Choose a mode or make it available to all scheduled groups.'}</p>
        {section==='unavailable' && <div className="flex flex-wrap items-center gap-3">
            <select aria-label="Availability teacher" className={field} value={teacher} onChange={e=>{setTeacher(e.target.value);setAll(false);}}>
                {[...staff].map(([id,name])=><option value={id} key={id}>{name}</option>)}
            </select>
            <label className="text-sm"><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/> Show entire team</label>
        </div>}
        <fieldset disabled={!editable||busy} className="min-w-0 space-y-3">
            <div className="max-h-[42vh] divide-y overflow-auto dark:divide-slate-700">
                {rows.map((row,i)=>{
                    if('teacher' in row && !all && row.teacher!==teacher) return null;
                    const name=titles[section]+' '+(i+1);
                    return <div className="flex flex-wrap items-center gap-2 py-3" key={section+i}>
                        {'mode' in row && <select className={field+' w-44'} aria-label={name+' mode'} value={String(row.mode)} onChange={e=>change(i,{mode:e.target.value})}>
                            <option value="">All modes</option>{modes.map(m=><option key={m}>{m}</option>)}
                        </select>}
                        {'teacher' in row && <strong className="w-44 text-sm">{staff.get(String(row.teacher))}</strong>}
                        <input type="time" aria-label={name+' start'} className={field} value={row.start} onChange={e=>change(i,{start:e.target.value})}/>
                        <span>–</span>
                        <input type="time" aria-label={name+' end'} className={field} value={row.end} onChange={e=>change(i,{end:e.target.value})}/>
                        <DayButtons label={name+' days'} value={row.days} onChange={v=>change(i,{days:v})}/>
                        {editable && <button className="ml-auto px-2 text-sm text-red-700 dark:text-red-300" aria-label={'Remove '+name} onClick={()=>change(i)}>Remove</button>}
                    </div>;
                })}
            </div>
            {editable && <button className={button} disabled={section==='unavailable'&&!staff.has(teacher)} onClick={add}>
                {section==='unavailable'?'Add unavailable time':section==='periods'?'Add period':'Add break'}
            </button>}
        </fieldset>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {generated && editable && <p className="text-sm">Saving re-optimises the week. Manual placements stay fixed unless a new rule excludes them.</p>}
        <div className="flex flex-wrap gap-2">
            {editable && <button className={button+' bg-teal-800 text-white'} disabled={!changed||!!error||busy} onClick={()=>save(draft)}>{generated?'Save and optimise':'Save settings'}</button>}
            <button className={button} disabled={busy} onClick={()=>{if(!changed||window.confirm('Discard unsaved timetable settings?')) cancel();}}>{editable?'Cancel':'Close settings'}</button>
        </div>
    </section>;
}
