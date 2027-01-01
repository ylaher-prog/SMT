import {useState} from 'react';
import {classSubjects,mergeIssues,periodLimits,usesScheduledPeriods,type GroupMerge,type SetupData} from '../utils/academicSetup2027';
import MultiSelectFilter from './MultiSelectFilter';
import SettingsDialog from './SettingsDialog';

const field='mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-900';
const primary='rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50';
type Props={data:SetupData;busy:boolean;save:(merges:GroupMerge[])=>Promise<{ok:boolean;message?:string}>};

export default function GroupMerges({data,busy,save}:Props) {
    const merges=data.groupMerges??[];
    const [draft,setDraft]=useState<GroupMerge>();
    const [scope,setScope]=useState('');
    const [error,setError]=useState('');
    const programmes=new Map(data.programmes.map(p=>[p.Code,p]));
    const groups=new Map(data.groups.map(g=>[g.Code,g]));
    const subjects=new Map(data.subjects.map(s=>[s.CourseCode,s]));
    const scopeOf=(code:string)=>JSON.stringify([groups.get(code)?.Programme,groups.get(code)?.Mode]);
    const scopes=new Map<string,string[]>();
    for(const g of data.groups) {
        if(!g.Programme || !usesScheduledPeriods(g.Mode)) continue;
        const key=scopeOf(g.Code);
        if(!scopes.has(key)) scopes.set(key,[]);
        scopes.get(key)!.push(g.Code);
    }
    const members=draft?.members??[];
    const first=groups.get(members[0]);
    const mode=first?.Mode??'';
    const offered=members.map(code=>{
        const row=groups.get(code);
        return new Set(classSubjects(row,programmes.get(row?.Programme??'')));
    });
    const taken=new Set(merges.filter(m=>m.code!==draft?.code && m.members.some(c=>members.includes(c))).flatMap(m=>m.subjects));
    const periods=(code:string)=>periodLimits(subjects.get(code)?.Periods).get(mode)??0;
    const shared=members.length<2?[]:[...offered[0]].filter(c=>offered.every(s=>s.has(c)) && !taken.has(c) && periods(c)>0);
    const blocked=new Set<string>();
    const options:{id:string;name:string;codes:string[]}[]=[];
    for(const group of data.electiveGroups??[]) {
        const codes=group.options.map(o=>o.code);
        if(!offered.some(set=>codes.every(c=>set.has(c)))) continue;
        codes.forEach(c=>blocked.add(c));
        if(codes.every(c=>shared.includes(c))) options.push({id:JSON.stringify(codes),codes,name:group.name+' · '+codes.join(' / ')});
    }
    for(const c of shared) if(!blocked.has(c)) options.push({id:JSON.stringify([c]),codes:[c],name:subjects.get(c)?.CourseSubjectName+' · '+c});
    const selected=options.filter(o=>o.codes.every(c=>draft?.subjects.includes(c)));
    const existing=merges.some(m=>m.code===draft?.code);
    const assigned=data.allocations.some(a=>a.Class===draft?.code);
    function open(m?:GroupMerge){
        setError('');
        setScope(m?scopeOf(m.members[0]):'');
        setDraft(m??{code:'merge-'+crypto.randomUUID(),name:'',members:[],subjects:[]});
    }
    async function commit(remove=false){
        if(!draft)return;
        const next=merges.filter(m=>m.code!==draft.code);
        if(!remove) next.push({...draft,name:draft.name.trim()});
        const issue=mergeIssues({...data,groupMerges:next})[0];
        if(issue)return setError(issue);
        const result=await save(next);
        if(result.ok)setDraft(undefined);
        else setError(result.message??'Could not save merge.');
    }
    return <section className="rounded-xl border text-sm dark:border-slate-700">
        <div className="flex items-center justify-between gap-3 p-4">
            <strong>{merges.length} merged {merges.length===1?'group':'groups'}</strong>
            <button className={primary} disabled={busy} onClick={()=>open()}>+ Merge groups</button>
        </div>
        {!merges.length && <p className="border-t px-4 py-6 text-center dark:border-slate-700">Teach selected electives together. Other subjects stay with each class.</p>}
        {merges.map(m=><div key={m.code} className="flex items-center gap-4 border-t p-4 dark:border-slate-700">
            <div className="min-w-0 flex-1"><strong>{m.name}</strong>
                <p className="my-1">{m.members.map(c=>groups.get(c)?.Name??c).join(' + ')}</p>
                <p className="text-xs">{m.subjects.map(c=>subjects.get(c)?.CourseSubjectName??c).join(' · ')}</p>
            </div><button className="font-semibold underline" disabled={busy} onClick={()=>open(m)}>Edit</button>
        </div>)}
        {draft && <SettingsDialog title={existing?'Edit merged group':'Merge groups'} busy={busy} onClose={()=>setDraft(undefined)}>
            <fieldset disabled={busy} className="space-y-4 text-sm">
                <label className="block">Merge name<input className={field} placeholder="Grade 10 languages" maxLength={100} value={draft.name}
                    onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
                {assigned && <p>Unassign the merged lessons in Allocations before changing the classes or subjects.</p>}
                <label className="block">Programme and delivery mode<select className={field} value={scope} disabled={assigned}
                    onChange={e=>{setScope(e.target.value);setDraft({...draft,members:[],subjects:[]});setError('');}}>
                    <option value="">Choose a programme and mode</option>
                    {[...scopes].filter(([,ids])=>ids.length>1).map(([key,ids])=>{
                        const row=groups.get(ids[0])!;
                        return <option key={key} value={key}>{programmes.get(row.Programme)?.ProgramName||row.Programme} · {row.Mode} ({ids.length})</option>;
                    })}
                </select></label>
                {![...scopes.values()].some(ids=>ids.length>1) && <p>Create two classes in the same programme and scheduled mode first.</p>}
                <MultiSelectFilter field label="Groups to merge" disabled={!scope||assigned}
                    options={(scopes.get(scope)??[]).map(id=>({id,name:groups.get(id)!.Name+' · '+id}))}
                    selected={members} onChange={values=>{setDraft({...draft,members:values,subjects:[]});setError('');}}/>
                <MultiSelectFilter field label="Shared subjects and elective groups" options={options} disabled={!options.length||assigned}
                    emptyLabel={members.length<2?'Choose at least two groups':!options.length?'No shared scheduled subjects available':undefined}
                    selected={selected.map(o=>o.id)} onChange={ids=>{setDraft({...draft,subjects:options.filter(o=>ids.includes(o.id)).flatMap(o=>o.codes)});setError('');}}/>
                {!!selected.length && <div className="rounded-lg bg-indigo-50 p-3 dark:bg-indigo-950">
                    <strong>{members.length} classes · {members.reduce((n,c)=>n+Number(groups.get(c)?.Learners),0)} max · {selected.reduce((n,o)=>n+periods(o.codes[0]),0)} periods</strong>
                    <p className="mt-1">One allocation per subject. Paired options run together. All participating classes are reserved.</p>
                </div>}
                {error && <p role="alert" className="text-red-600 dark:text-red-300">{error}</p>}
                <div className="flex items-center gap-4">
                    {existing && !assigned && <button className="text-red-500" onClick={()=>{if(window.confirm('Return these subjects to their original classes?'))void commit(true);}}>Unmerge</button>}
                    <button className="ml-auto" onClick={()=>setDraft(undefined)}>Cancel</button>
                    <button disabled={!draft.name.trim()||members.length<2||!selected.length} className={primary} onClick={()=>commit()}>Save merge</button>
                </div>
            </fieldset>
        </SettingsDialog>}
    </section>;
}
