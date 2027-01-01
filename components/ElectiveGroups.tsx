import React, { useMemo, useState } from 'react';
import { electiveIssues, type ElectiveGroup, type SetupData } from '../utils/academicSetup2027';

type Props = { data: SetupData; busy: boolean; save: (groups: ElectiveGroup[]) => Promise<{ok:boolean; message?:string}> };

export function ElectiveGroups({data,busy,save}:Props) {
    const groups = data.electiveGroups ?? [];
    const [draft,setDraft] = useState<ElectiveGroup>();
    const [index,setIndex] = useState(-1);
    const [error,setError] = useState('');
    const subjects = useMemo(() => [...data.subjects].sort((a,b) =>
        a.CourseSubjectName.localeCompare(b.CourseSubjectName)), [data.subjects]);
    const used = new Set(groups.flatMap((g,i) => i === index ? [] : g.options.map(o => o.code)));
    const total = draft?.options.reduce((sum,o) => sum + o.percent,0);
    const input = 'rounded-md border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-600 dark:bg-slate-900';
    const action = 'font-semibold text-indigo-700 dark:text-indigo-300 hover:underline';
    function edit(i:number) {
        setIndex(i);
        setError('');
        setDraft(groups[i] ?? {name:'',options:[{code:'',percent:50},{code:'',percent:50}]});
    }
    function update(i:number, patch:Partial<ElectiveGroup['options'][number]>) {
        if (!draft) return;
        setDraft({...draft,options:draft.options.map((o,j) => i===j ? {...o,...patch}
            : draft.options.length===2 && patch.percent !== undefined ? {...o,percent:100-patch.percent} : o)});
    }
    async function commit(next:ElectiveGroup[]) {
        const issue = electiveIssues({...data,electiveGroups:next})[0];
        if (issue) return setError(issue);
        const result = await save(next);
        if (!result.ok) return setError(result.message || 'Unable to save elective groups.');
        setDraft(undefined);
        setError('');
    }
    return <fieldset disabled={busy} className="mb-4 space-y-3 rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-700">
        <div className="flex items-center justify-between">
            <h3 className="font-semibold">Elective Groups · {groups.length}</h3>
            {!draft && <button type="button" className={action} onClick={()=>edit(-1)}>+ Add elective group</button>}
        </div>
        {!draft && groups.map((g,i)=><div key={g.name} className="flex flex-wrap items-center gap-3">
            <strong>{g.name}</strong>
            {g.options.map(o=><span key={o.code}>{o.code} · {o.percent}%</span>)}
            <button type="button" className={action+' ml-auto'} onClick={()=>edit(i)}>Edit</button>
        </div>)}
        {draft && <>
            <p>Where all options are offered, they share a timetable slot. Each teacher keeps their full periods.</p>
            <input aria-label="Elective group name" placeholder="Group name" className={input} maxLength={100}
                value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/>
            {draft.options.map((option,i)=><div key={i} className="flex items-center gap-2">
                <select aria-label={'Subject '+(i+1)} className={input+' min-w-0 flex-1'} value={option.code}
                    onChange={e=>update(i,{code:e.target.value})}>
                    <option value="">Choose subject</option>
                    {subjects.filter(s=>!used.has(s.CourseCode) && !draft.options.some((o,j)=>j!==i && o.code===s.CourseCode))
                        .map(s=><option key={s.CourseCode} value={s.CourseCode}>{s.CourseSubjectName} · {s.CourseCode}</option>)}
                </select>
                <input aria-label={'Learner percentage '+(i+1)} type="number" min={1} max={99} className={input+' w-20'}
                    value={option.percent || ''} onChange={e=>update(i,{percent:Number(e.target.value)})}/>%
                {draft.options.length>2 && <button type="button" onClick={()=>setDraft({...draft,options:draft.options.filter((_,j)=>i!==j)})}>Remove</button>}
            </div>)}
            <div className="flex flex-wrap items-center gap-4">
                {draft.options.length < subjects.length-used.size && <button type="button" className={action}
                    onClick={()=>setDraft({...draft,options:[...draft.options,{code:'',percent:0}]})}>+ Add subject</button>}
                <span className={total===100?'':'text-amber-600'}>Learner split · {total}% of 100%</span>
                {index>=0 && <button type="button" className="text-red-500" onClick={()=>{
                    if(window.confirm('Remove this group and schedule its subjects separately?')) void commit(groups.filter((_,i)=>i!==index));
                }}>Delete group</button>}
                <button type="button" className="ml-auto" onClick={()=>{setDraft(undefined);setError('');}}>Cancel</button>
                <button type="button" disabled={total!==100 || !draft.name.trim() || draft.options.some(o=>!o.code || !o.percent)}
                    className="rounded-md bg-indigo-600 px-3 py-2 font-semibold text-white disabled:opacity-50"
                    onClick={()=>commit(index<0?[...groups,draft]:groups.map((g,i)=>i===index?draft:g))}>Save group</button>
            </div>
        </>}
        {error && <p role="alert" className="text-red-500">{error}</p>}
    </fieldset>;
}
