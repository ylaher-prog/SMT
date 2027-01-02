import { electiveColours } from '../utils/electiveColours';
import SettingsDeleteDialog from './SettingsDeleteDialog';
import React, {useMemo, useRef, useState} from 'react';
import {planElectiveUpdate} from '../utils/electiveLinks';
import {subjectTypeOptions, splitValues, manualSplit, splitTotal, type ElectiveGroup, type SetupData, type SetupRow} from '../utils/academicSetup2027';
import {allocationLearnerCounts} from '../utils/learnerProjections';
import {electiveCsv,previewElectives} from '../utils/electiveCsv';
import SettingsActions from './SettingsActions';
import SettingsDialog from './SettingsDialog';

type Props = {data:SetupData; busy:boolean; download:(file:string,text:string)=>void;
    save:(next:SetupData)=>Promise<{ok:boolean;message?:string}>};
const field='min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-900';
const primary='rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50';
const link='font-semibold text-indigo-700 dark:text-indigo-300 hover:underline';
const menu='rounded-md px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800';
const typeOf=(s:SetupRow)=>s.Type?.trim() || 'Unspecified';
const summary=(g:ElectiveGroup)=>manualSplit(g) ? splitTotal(g)+' learners' :
    splitTotal(g)+'%'+(splitTotal(g)<100?' · '+Number((100-splitTotal(g)).toFixed(2))+'% unassigned':'');

export function ElectiveGroups({data,busy,save,download}:Props) {
    const groups=data.electiveGroups??[];
    const upload=useRef<HTMLInputElement>(null);
    const [removing,setRemoving]=useState(false);
    const [preview,setPreview]=useState<ReturnType<typeof previewElectives>>();
    const [draft,setDraft]=useState<ElectiveGroup>();
    const [index,setIndex]=useState(-1);
    const [grade,setGrade]=useState('');
    const [pickerGrade,setPickerGrade]=useState('');
    const [type,setType]=useState('');
    const [search,setSearch]=useState('');
    const [manual,setManual]=useState(false);
    const [error,setError]=useState('');
    const electiveStyles=useMemo(()=>electiveColours(data),[data.subjects,data.electiveGroups]);
    const subjects=useMemo(()=>new Map(data.subjects.map(s=>[s.CourseCode,s])),[data.subjects]);
    const counts=useMemo(()=>allocationLearnerCounts(data),[data]);
    const used=new Set(groups.flatMap((g,i)=>i===index?[]:g.options.map(o=>o.code)));
    const selected=new Set(draft?.options.map(o=>o.code));
    const available=data.subjects.filter(s=>!used.has(s.CourseCode));
    const types=subjectTypeOptions(data);
    if(available.some(s=>!s.Type?.trim()) && !types.includes('Unspecified')) types.push('Unspecified');
    const grades=[...new Set([...data.grades.map(g=>g.Grade),...data.subjects.flatMap(s=>splitValues(s.Grades))])]
        .filter(Boolean).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    const matchesGrade=(s:SetupRow|undefined,filter:string)=>!filter || splitValues(s?.Grades).includes(filter);
    const visible=groups.filter(g=>g.options.some(o=>matchesGrade(subjects.get(o.code),grade)));
    function gradeFilter(label:string,value:string,onChange:(grade:string)=>void) {
        return <select className={field} aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>
            <option value="">All grades</option>
            {grades.map(g=><option key={g} value={g}>{/^grade/i.test(g)?g:'Grade '+g}</option>)}
        </select>;
    }
    const matches=available.filter(s=>typeOf(s)===type && matchesGrade(s,pickerGrade) && !selected.has(s.CourseCode) &&
        [s.CourseCode,s.CourseSubjectName].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
    const total=draft?splitTotal(draft):0;
    const original=groups[index];
    const linked=useMemo(()=>original ? (data.groupMerges??[]).filter(merge=>
        original.options.every(o=>merge.subjects.includes(o.code))) : [],[data.groupMerges,original]);
    const membershipChanged=draft && original && (original.options.length!==selected.size ||
        original.options.some(o=>!selected.has(o.code)));
    function add(rows:SetupRow[]){
        if(!draft) return;
        setError('');
        const options=rows.map(s=>({code:s.CourseCode}));
        setDraft({...draft,options:[...draft.options,...options]});
    }
    function close(){setRemoving(false);setDraft(undefined);setPreview(undefined);setError('');}
    function edit(i:number){
        close();
        const group=groups[i]??{name:'',options:[]};
        const first=subjects.get(group.options[0]?.code);
        setIndex(i);
        setPickerGrade(grade);
        setManual(manualSplit(group));
        setType(first?typeOf(first):'');
        setSearch('');
        setDraft(group);
    }
    async function commit(next:ElectiveGroup[],editedIndex?:number){
        next=next.map(g=>({...g,name:g.name.trim()}));
        let plan;
        try { plan=planElectiveUpdate(data,next,editedIndex,counts); }
        catch(e){return setError(e instanceof Error?e.message:'Check linked merged groups.');}
        const result=await save(plan.updated);
        if(result.ok) close();
        else setError(result.message||'Unable to save groups.');
    }
    async function read(file:File){
        close();
        try {
            if(file.size>1024*1024) throw Error('Choose a CSV up to 1 MB.');
            setPreview(previewElectives(await file.text(),data));
        } catch(e){setError(e instanceof Error?e.message:'Check the CSV.');}
    }
    function rows(list:ElectiveGroup[],editable=false){
        return list.map(g=><div key={g.name} className="flex flex-wrap items-center gap-3 border-t p-4 dark:border-slate-700">
            <div className="min-w-0 flex-1">
                <strong>{g.name}</strong>
                <div className="mt-2 flex flex-wrap gap-2">{g.options.map(o=><span key={o.code} style={electiveStyles.get(o.code)?.style}
                    title={subjects.get(o.code)?.CourseSubjectName} className="rounded-md bg-slate-100 px-2 py-1 dark:bg-slate-800">
                    {o.code} · {o.count!==undefined?o.count+' learners':o.percent+'%'}
                </span>)}</div>
            </div>
            <span className="text-xs font-medium">{summary(g)}</span>
            {editable && <button className={link} onClick={()=>edit(groups.indexOf(g))}>Edit</button>}
        </div>);
    }
    const alert=error && <p className="p-3 text-sm text-red-600 dark:text-red-300" role="alert">{error}</p>;
    return <fieldset disabled={busy} className="min-w-0 rounded-xl border bg-white text-sm dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-3 p-4">
            <strong className="mr-auto">{visible.length} elective {visible.length===1?'group':'groups'}</strong>
            {gradeFilter('Filter elective groups by grade',grade,setGrade)}
            <input ref={upload} type="file" hidden accept=".csv" aria-label="Import elective groups CSV"
                onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file) void read(file);}}/>
            <button className="text-red-600 disabled:opacity-50 dark:text-red-300" disabled={!groups.length || !!grade} title={grade?'Select All grades to remove all groups':undefined}
                onClick={()=>{close();setRemoving(true);}}>Remove all</button>
            <SettingsActions label="CSV">
                <button className={menu} onClick={()=>upload.current?.click()}>Import CSV</button>
                <button className={menu} disabled={!groups.length} onClick={()=>download('elective-groups.csv',electiveCsv(groups))}>Export CSV</button>
                <button className={menu} onClick={()=>download('elective-groups-template.csv',electiveCsv([]))}>Template</button>
            </SettingsActions>
            <button className={primary} onClick={()=>edit(-1)}>+ Add elective group</button>
        </div>
        {!draft && !preview && !removing && alert}
        {removing && <SettingsDeleteDialog title="Remove all elective groups?" busy={busy} onClose={close}
            removed={[`${groups.length} elective groups and their learner splits`]}
            linked={['Linked lessons return to the original classes with their teachers.','Review workloads and regenerate affected timetables.']}
            error={error} confirmLabel="Remove all" onConfirm={()=>commit([])}/>}
        {visible.length?rows(visible,true):grade?<p className="p-4">No elective groups for this grade.</p>:<p className="border-t px-4 py-8 text-center dark:border-slate-700">Group subjects that run at the same time.</p>}
        {preview && <SettingsDialog title="Review elective groups" busy={busy} onClose={close}>
            <p className="mb-3">{preview.preview.length-preview.updated} new · {preview.updated} replaced by name</p>
            {rows(preview.preview)}
            {!!preview.changes.length && <div className="my-3 rounded-lg bg-slate-100 p-3 text-sm dark:bg-slate-800">
                <strong>Linked merges ({preview.changes.length})</strong>
                {preview.changes.map(change=><p key={change}>{change}</p>)}
                <p>Existing teachers follow their subjects. Review workloads and regenerate affected timetables.</p>
            </div>}{alert}
            <div className="flex justify-end gap-4"><button onClick={close}>Cancel</button>
                <button className={primary} onClick={()=>commit(preview.groups)}>Confirm import</button></div>
        </SettingsDialog>}
        {draft && <SettingsDialog title={index<0?'New elective group':'Edit elective group'} busy={busy} onClose={close}>
            <div className="space-y-4 text-sm">
                <div className="grid gap-3 sm:grid-cols-3">
                    <label className="grid gap-1">Subject type<select className={field} value={type} onChange={e=>{setType(e.target.value);setSearch('');}}>
                        <option value="">Choose type</option>{types.map(t=><option key={t}>{t}</option>)}
                    </select></label>
                    <label className="grid gap-1">Grade{gradeFilter('Filter subjects by grade',pickerGrade,setPickerGrade)}</label>
                    <label className="grid gap-1">Group name<input className={field} placeholder="e.g. Grade 4 languages" maxLength={100}
                        value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
                </div>
                {type && <div className="overflow-hidden rounded-lg border dark:border-slate-700">
                    <input type="search" aria-label="Find subjects" className="w-full border-b bg-transparent p-3 dark:border-slate-700"
                        placeholder="Search by subject or code" value={search} onChange={e=>setSearch(e.target.value)}/>
                    {matches.length>1 && <button className={link+' px-3 py-2'} onClick={()=>add(matches)}>
                        Add all matching subjects ({matches.length})
                    </button>}
                    <div className="max-h-36 overflow-auto">
                        {matches.map(s=><button key={s.CourseCode} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                            onClick={()=>add([s])}>
                            {s.CourseSubjectName} <span className="text-xs opacity-75">{s.CourseCode}</span><span className={link+' ml-auto'}>+ Add</span>
                        </button>)}
                        {!matches.length && <p className="p-3">No more matching subjects.</p>}
                    </div>
                </div>}
                {draft.options.length>0 && <>
                    <div className="flex flex-wrap items-center gap-3">
                        <strong className="mr-auto">Learner split · {draft.options.length} subjects</strong>
                        <select className={field} aria-label="Split method" value={manual?'count':'percent'} onChange={e=>{
                            const count=e.target.value==='count';
                            if(total && !window.confirm('Clear the current split and switch units?')) return;
                            setManual(count);
                            setDraft({...draft,options:draft.options.map(({code})=>({code}))});
                        }}><option value="percent">Percentage</option><option value="count">Manual learner count</option></select>
                        {!manual && <button className={link} onClick={()=>{
                            const n=draft.options.length;
                            setDraft({...draft,options:draft.options.map(({code},i)=>({code,percent:(Math.floor(10000/n)+Number(i<10000%n))/100}))});
                        }}>Split equally</button>}
                    </div>
                    <div className="max-h-64 divide-y overflow-auto dark:divide-slate-700">
                        {draft.options.map((o,i)=><div key={o.code} className="flex items-center gap-2 py-2">
                            <div className="min-w-0 flex-1">{subjects.get(o.code)?.CourseSubjectName}<div className="text-xs opacity-75">{o.code}</div></div>
                            <input aria-label={(manual?'Learner count ':'Learner percentage ')+(i+1)} className={field+' w-24'} type="number"
                                min={manual?1:0.01} step={manual?1:0.01} max={manual?undefined:100} value={o.count??o.percent??''}
                                onChange={e=>{
                                    const value=e.target.value===''?undefined:Number(e.target.value);
                                    setError('');
                                    setDraft({...draft,options:draft.options.map((item,j)=>j!==i?item:manual?{code:o.code,count:value}:{code:o.code,percent:value})});
                                }}/>
                            {!manual && '%'}
                            <button aria-label={'Remove '+o.code} className="px-2 text-xl" onClick={()=>setDraft({...draft,options:draft.options.filter(x=>x!==o)})}>×</button>
                        </div>)}
                    </div>
                    <div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
                        {!manual && <div className="mb-2 h-1.5 overflow-hidden rounded bg-slate-300 dark:bg-slate-700">
                            <div className={total>100?'h-full bg-red-500':'h-full bg-indigo-500'} style={{width:Math.min(total,100)+'%'}}/>
                        </div>}
                        {manual?summary(draft)+' per class':total>100?'Reduce the split to 100% or less':summary(draft)}
                    </div>
                </>}
                {membershipChanged && linked.length>0 && <div className="rounded-lg bg-indigo-50 p-3 text-sm dark:bg-indigo-950">
                    <details>
                        <summary className="cursor-pointer font-semibold">Updates {linked.length} linked {linked.length===1?'merge':'merges'}</summary>
                        <ul className="mt-1 max-h-24 overflow-auto">{linked.map(m=><li key={m.code}>{m.name}</li>)}</ul>
                    </details>
                    <p className="mt-1">Removed subjects return to each class with their teachers. Review workloads and regenerate affected timetables.</p>
                </div>}
                <p className="text-xs opacity-80">One shared slot wherever all selected subjects are offered. Each teacher keeps their full periods.</p>
                {alert}
                <div className="flex items-center gap-4">
                    {index>=0 && <button className="text-red-500" onClick={()=>{if(window.confirm(linked.length ? 'Return these subjects and teachers to the original classes in '+linked.length+' linked merges?' : 'Schedule these subjects separately?')) void commit(groups.filter((_,i)=>i!==index));}}>Delete group</button>}
                    <button className="ml-auto" onClick={close}>Cancel</button>
                    <button className={primary} disabled={busy || !draft.name.trim() || draft.options.length<2 || (!manual && total>100) || draft.options.some(o=>!(o.count??o.percent))}
                        onClick={()=>commit(index<0?[...groups,draft]:groups.map((g,i)=>i===index?draft:g),index<0?undefined:index)}>Save group</button>
                </div>
            </div>
        </SettingsDialog>}
    </fieldset>;
}
