import {academicAllocationModel, allocationKey, availableForSlot} from '../utils/allocation2027';
import {allocationLocks,checkLockedSets} from '../utils/mergeLocks';
import { electiveColours } from '../utils/electiveColours';
import SubjectMergeLayout from './SubjectMergeLayout';
import SettingsDeleteDialog from './SettingsDeleteDialog';
import SettingsActions from './SettingsActions';
import {groupMergeCsv,previewGroupMerges} from '../utils/groupMergeCsv';
import {allocationLearnerCounts} from '../utils/learnerProjections';
import {useMemo,useRef,useState} from 'react';
import {mergeLessons,classSubjects,mergeIssues,periodLimits,splitValues,type GroupMerge,type SetupData} from '../utils/academicSetup2027';
import MultiSelectFilter from './MultiSelectFilter';
import SettingsDialog from './SettingsDialog';

const field='mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-900';
const primary='rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-50';
const menu='rounded-md px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800';
type Props={saveAllocations:(rows:SetupData['allocations'])=>Promise<{ok:boolean;message?:string}>;data:SetupData;download:(file:string,content:string)=>void;busy:boolean;save:(merges:GroupMerge[])=>Promise<{ok:boolean;message?:string}>};

export default function GroupMerges({data,busy,save,download,saveAllocations}:Props) {
    const electiveStyles=useMemo(()=>electiveColours(data),[data.subjects,data.electiveGroups]);
    const projections=useMemo(()=>allocationLearnerCounts(data),[data]);
    const merges=data.groupMerges??[];
    const upload=useRef<HTMLInputElement>(null);
    const [preview,setPreview]=useState<ReturnType<typeof previewGroupMerges>>();
    const [removing,setRemoving]=useState(false);
    const locks=useMemo(()=>allocationLocks(data),[data.teachers,data.allocations]);
    const protectedMerges=merges.filter(m=>checkLockedSets(m,undefined,locks));
    const [draft,setDraft]=useState<GroupMerge>();
    const [grade,setGrade]=useState('');
    const [draftGrade,setDraftGrade]=useState('');
    const [scope,setScope]=useState('');
    const [error,setError]=useState('');
    const programmes=new Map(data.programmes.map(p=>[p.Code,p]));
    const groups=new Map(data.groups.map(g=>[g.Code,g]));
    const subjects=new Map(data.subjects.map(s=>[s.CourseCode,s]));
    const gradeOf=(id:string)=>programmes.get(groups.get(id)?.Programme??'')?.Grade??'';
    const grades=[...new Set([...data.grades,...data.programmes].map(row=>row.Grade).filter(Boolean))]
        .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
    const gradeOptions=grades.map(g=><option key={g} value={g}>{/^grade/i.test(g)?g:'Grade '+g}</option>);
    const visible=merges.filter(m=>!grade || gradeOf(m.members[0])===grade);
    const scopeOf=(code:string)=>JSON.stringify([groups.get(code)?.Programme,groups.get(code)?.Mode]);
    const scopes=new Map<string,string[]>();
    for(const g of data.groups) {
        if(!draftGrade || gradeOf(g.Code)!==draftGrade) continue;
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
    const shared=members.length<2?[]:[...offered[0]].filter(c=>{
        const subjectGrades=splitValues(subjects.get(c)?.Grades);
        return (!subjectGrades.length || subjectGrades.includes(draftGrade)) &&
            offered.every(s=>s.has(c)) && !taken.has(c) && periods(c)>0;
    });
    const options=draft?.subjectOnly ? shared.map(code=>({
        id:code,codes:[code],name:subjects.get(code)?.CourseSubjectName+' · '+code
    })) : (data.electiveGroups??[]).flatMap(group=>{
        const codes=group.options.map(o=>o.code);
        return codes.length>=2 && codes.every(c=>shared.includes(c))
            ? [{id:JSON.stringify(codes),codes,name:group.name}] : [];
    });
    const selected=options.filter(o=>o.codes.every(c=>draft?.subjects.includes(c)));
    // Keep earlier standalone assignments intact when editing a mixed merge.
    const covered=new Set(selected.flatMap(o=>o.codes));
    const retained=draft?.subjects.filter(c=>!covered.has(c))??[];
    const existing=merges.some(m=>m.code===draft?.code);
    const assigned=protectedMerges.some(m=>m.code===draft?.code);
    const incomplete=draft?.layouts?.some(l=>l.sets.some(set=>set.members.length<2));
    const empty=draft && !mergeLessons(draft).length;
    function open(m?:GroupMerge){
        setError('');
        setDraftGrade(m?gradeOf(m.members[0]):grade);
        setScope(m?scopeOf(m.members[0]):'');
        setDraft(m??{code:'merge-'+crypto.randomUUID(),name:'',members:[],subjects:[]});
    }
    function closeBulk(){
        setPreview(undefined);
        setRemoving(false);
        setError('');
    }
    function exportCsv(){
        setError('');
        try { download('merged-groups.csv',groupMergeCsv(visible,data)); }
        catch(e){ setError(e instanceof Error?e.message:'Could not export merged groups.'); }
    }
    async function read(file:File){
        closeBulk();
        try {
            if(file.size>1024*1024) throw Error('Choose a CSV up to 1 MB.');
            setPreview(previewGroupMerges(await file.text(),data));
        } catch(e){ setError(e instanceof Error?e.message:'Check the CSV.'); }
    }
    async function applyBulk(next:GroupMerge[]){
        const result=await save(next);
        if(result.ok) closeBulk();
        else setError(result.message??'Could not save merged groups.');
    }
    const staffing=useMemo(()=>{
        if(!draft)return;
        const model=academicAllocationModel(data);
        return {model,slots:new Map(model.slots.map(slot=>[slot.key,slot]))};
    },[data,!!draft]);

    function teacherControls(subject:string,code:string,ids:string[]){
        const slot=staffing?.slots.get(allocationKey(code,subject));
        const sameSet=slot && (slot.members
            ? slot.members.length===ids.length && ids.every(id=>slot.members!.includes(id))
            : ids.length===1 && ids[0]===code);
        if(!staffing || !sameSet)return <span className="block">Assign teachers after saving.</span>;
        const rows=staffing.model.assignments.get(slot.key)??[];
        const team=locks.get(subject)?.get(code)??[];
        const label=(subjects.get(subject)?.CourseSubjectName||subject)+' — '+ids.map(id=>groups.get(id)?.Name||id).join(' + ');
        const mode=slot.group.Mode;
        const choices=availableForSlot(staffing.model,slot).filter(t=>!rows.some(r=>r.Teacher===t.row.Code)).map(t=>{
            const left=(t.limits.get(mode)??0)-(t.byMode.get(mode)??0);
            const sizes=slot.parts??new Map([[code,slot.learnerCount??0]]);
            const extra=[...sizes].reduce((sum,[id,n])=>sum+Math.max(0,n-(t.groupLoads.get(id)??0)),0);
            const learners=t.maxLearners-t.learners;
            const pending=t.unknownLearners || slot.learnerCount===undefined;
            const full=(slot.scheduled && left<slot.periods) || extra>learners;
            const detail=[slot.scheduled && left+' '+mode+' periods left',pending?'Learner count pending':learners+' learner places left',full && 'Over limit'].filter(Boolean).join(' · ');
            return {teacher:t.row,detail,full};
        }).sort((a,b)=>Number(a.full)-Number(b.full)||(a.teacher.Name||a.teacher.Code).localeCompare(b.teacher.Name||b.teacher.Code));
        return (rows.length?rows:[undefined]).map((row,i)=>{
            const action=row?'Replace '+team[i]:'Assign teacher';
            return <span className="mt-1 block" key={row?.Teacher??''}>
                <select aria-label={action+' for '+label} value="" disabled={!choices.length}
                    className="max-w-full rounded border bg-white p-1 text-xs dark:bg-slate-900"
                    onChange={async event=>{
                        const choice=choices.find(c=>c.teacher.Code===event.target.value);
                        if(!choice || choice.full || busy)return;
                        const name=choice.teacher.Name||choice.teacher.Code;
                        if(!window.confirm((row?action+' with ':'Assign ')+name+' for '+label+'?\n\nThis saves immediately, even if you cancel the merge.'))return;
                        const next={Class:code,Subject:subject,Teacher:choice.teacher.Code};
                        setError('');
                        const result=await saveAllocations(row?data.allocations.map(a=>a===row?next:a):[...data.allocations,next]);
                        if(!result.ok)setError(result.message||'Could not assign teacher.');
                    }}>
                    <option value="" disabled>{choices.length?action:row?'No eligible replacement':'No eligible teacher'}</option>
                    {choices.map(({teacher,detail,full})=><option key={teacher.Code} value={teacher.Code} disabled={full}>{teacher.Name||teacher.Code} · {detail}</option>)}
                </select>
                {row && <button key={row.Teacher} type="button" className="ml-2 font-semibold underline underline-offset-2"
                aria-label={'Unassign '+team[i]+' from '+label.replace(' · ',' — ')}
                onClick={async()=>{
                    const reason=team.length>1?'Other teachers stay assigned. This set remains locked.':'This set will unlock.';
                    if(busy || !window.confirm('Unassign '+team[i]+' from '+label+'?\n\n'+reason+' Other sets stay unchanged. This saves immediately, even if you cancel the merge.'))return;
                    setError('');
                    const result=await saveAllocations(data.allocations.filter(a=>a!==row));
                    if(!result.ok)setError(result.message||'Could not unassign teacher.');
                }}>{team.length>1?'Unassign '+team[i]:'Unassign'}</button>}
            </span>;
        });
    }
    async function commit(remove=false){
        if(!draft)return;
        const original=merges.find(m=>m.code===draft.code);
        const locked=original && checkLockedSets(original,remove?undefined:draft,locks);
        if(locked) return setError(locked);
        const next=merges.filter(m=>m.code!==draft.code);
        if(!remove) next.push({...draft,name:draft.name.trim()});
        const issue=mergeIssues({...data,groupMerges:next})[0];
        if(issue)return setError(issue);
        const result=await save(next);
        if(result.ok){
            if(grade && !remove) setGrade(draftGrade);
            setDraft(undefined);setError('');
        }
        else setError(result.message??'Could not save merge.');
    }
    return <fieldset disabled={busy} className="min-w-0 rounded-xl border text-sm dark:border-slate-700">
        <div className="flex flex-wrap items-center gap-3 p-4">
            <strong className="mr-auto">{visible.length} merged {visible.length===1?'group':'groups'}</strong>
            <select className="rounded-lg border px-3 py-2 dark:border-slate-600 dark:bg-slate-800"
                aria-label="Filter merged groups by grade" value={grade} onChange={e=>setGrade(e.target.value)}>
                <option value="">All grades</option>{gradeOptions}
            </select>
            <button className="text-red-600 disabled:opacity-50 dark:text-red-300" disabled={!merges.length || !!grade}
                title={grade?'Select All grades to remove all groups':undefined}
                onClick={()=>{closeBulk();setRemoving(true);}}>Remove all</button>
            <input ref={upload} type="file" hidden accept=".csv" aria-label="Import merged groups CSV"
                onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void read(file);}}/>
            <SettingsActions label="CSV">
                <button className={menu} onClick={()=>upload.current?.click()}>Import CSV</button>
                <button className={menu} disabled={!visible.length} onClick={exportCsv}>{grade?'Export filtered CSV':'Export CSV'}</button>
                <button className={menu} onClick={()=>download('merged-groups-template.csv',groupMergeCsv([],data))}>Template</button>
            </SettingsActions>
            <button className={primary} disabled={busy} onClick={()=>open()}>+ Merge groups</button>
        </div>
        {error && !draft && !preview && !removing && <p role="alert" className="p-3 text-red-600 dark:text-red-300">{error}</p>}
        {removing && <SettingsDeleteDialog title="Remove all merged groups?" busy={busy} onClose={closeBulk}
            removed={[`${merges.length} class merges`]}
            linked={['Original classes, elective groups and subjects are kept. Shared lessons return to the original classes.']}
            blocked={protectedMerges.length?'Unassign the merged lessons in Allocations first. '+protectedMerges.map(m=>m.name).join(', '):undefined}
            error={error} confirmLabel="Remove all" onConfirm={()=>applyBulk([])}/>}
        {preview && <SettingsDialog title="Review merged groups" busy={busy} onClose={closeBulk}>
            <p>{preview.preview.length-preview.updated} new · {preview.updated} replaced by name</p>
            <ul className="my-3 max-h-72 divide-y overflow-auto dark:divide-slate-700">{preview.preview.map(m=>
                <li key={m.code} className="py-2"><strong>{m.name}</strong>
                    <p>{m.members.map(c=>groups.get(c)?.Name).join(' + ')} · {m.subjectOnly ? subjects.get(m.subjects[0])?.CourseSubjectName : (data.electiveGroups??[]).filter(g=>g.options.every(o=>m.subjects.includes(o.code))).map(g=>g.name).join(', ')+' · '+m.subjects.length+' subjects'}</p>
                </li>)}</ul>
            {error && <p role="alert" className="text-red-600 dark:text-red-300">{error}</p>}
            <div className="flex justify-end gap-4"><button onClick={closeBulk}>Cancel</button>
                <button className={primary} onClick={()=>applyBulk(preview.merges)}>Confirm import</button></div>
        </SettingsDialog>}
        {grade && !visible.length && <p className="p-4">No merged groups for this grade.</p>}
        {!grade && !merges.length && <p className="border-t px-4 py-6 text-center dark:border-slate-700">Teach selected electives together. Other subjects stay with each class.</p>}
        {visible.map(m=><div key={m.code} className="flex items-center gap-4 border-t p-4 dark:border-slate-700">
            <div className="min-w-0 flex-1"><strong>{m.name}</strong>
                <p className="my-1">{m.members.map(c=>groups.get(c)?.Name??'Missing group').join(' + ')}</p>
                {m.layouts?.length ? <div className="text-xs">{m.subjects.map(code=>{
                    const sets=m.layouts?.find(l=>l.subject===code)?.sets;
                    return <p key={code} style={electiveStyles.get(code)?.style} className="px-2 py-1"><strong>{subjects.get(code)?.CourseSubjectName}</strong> · {sets ?
                        sets.map(set=>set.members.map(id=>groups.get(id)?.Name).join(' + ')).join(' / ') || 'Separate' : 'All together'}</p>;
                })}</div> : <div className="flex flex-wrap gap-1 text-xs">{m.subjects.map(c=><span key={c} className="rounded px-2 py-1" style={electiveStyles.get(c)?.style}>{subjects.get(c)?.CourseSubjectName??c}</span>)}</div>}
            </div><button className="font-semibold underline" disabled={busy} onClick={()=>open(m)}>Edit</button>
        </div>)}
        {draft && <SettingsDialog title={existing?'Edit merged group':'Merge groups'} busy={busy} onClose={()=>{setDraft(undefined);setError('');}}>
            <fieldset disabled={busy} className="space-y-4 text-sm">
                <label className="block">Grade<select className={field} value={draftGrade} disabled={assigned}
                    onChange={e=>{
                        setDraftGrade(e.target.value);
                        setScope('');
                        setDraft({...draft,layouts:undefined,members:[],subjects:[]});
                        setError('');
                    }}>
                    <option value="">Choose grade</option>{gradeOptions}
                </select></label>
                <label className="block">Merge name<input className={field} placeholder="Grade 10 languages" maxLength={100} value={draft.name}
                    onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
                {assigned && <p>Shared settings are locked while teachers are assigned.
                    {draft.subjectOnly && <strong> Locked · {locks.get(draft.subjects[0])?.get(draft.code)?.join(', ')}</strong>}</p>}
                {draft.subjectOnly && draft.subjects.length>0 && teacherControls(draft.subjects[0],draft.code,draft.members)}
                <label className="block">Programme and delivery mode<select className={field} value={scope} disabled={!draftGrade||assigned}
                    onChange={e=>{setScope(e.target.value);setDraft({...draft,layouts:undefined,members:[],subjects:[]});setError('');}}>
                    <option value="">Choose a programme and mode</option>
                    {[...scopes].filter(([,ids])=>ids.length>1).map(([key,ids])=>{
                        const row=groups.get(ids[0])!;
                        return <option key={key} value={key}>{programmes.get(row.Programme)?.ProgramName||row.Programme} · {row.Mode} ({ids.length})</option>;
                    })}
                </select></label>
                {draftGrade && ![...scopes.values()].some(ids=>ids.length>1) && <p>Create two classes in the same programme and scheduled mode first.</p>}
                <MultiSelectFilter field label="Groups to merge" disabled={!scope||assigned}
                    options={(scopes.get(scope)??[]).map(id=>({id,name:groups.get(id)!.Name}))}
                    selected={members} onChange={values=>{setDraft({...draft,layouts:undefined,members:values,subjects:[]});setError('');}}/>
                <label className="block">Merge by<select className={field} disabled={assigned}
                    value={draft.subjectOnly?'subject':'elective'}
                    onChange={e=>{setDraft({...draft,layouts:undefined,subjectOnly:e.target.value==='subject'?true:undefined,subjects:[]});setError('');}}>
                    <option value="elective">Elective group</option>
                    <option value="subject">Subject</option>
                </select></label>
                {draft.subjectOnly ? <label className="block">Subject<select className={field} disabled={assigned||!options.length}
                    value={draft.subjects[0]??''} onChange={e=>{setDraft({...draft,subjects:e.target.value?[e.target.value]:[]});setError('');}}>
                    <option value="">{members.length<2?'Choose at least two groups':options.length?'Choose a subject':'No shared subjects available'}</option>
                    {options.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
                </select></label> : <MultiSelectFilter field label="Elective groups" options={options} disabled={!options.length||assigned}
                    emptyLabel={members.length<2?'Choose at least two groups':!options.length?'No elective groups shared by these classes':undefined}
                    selected={selected.map(o=>o.id)} onChange={ids=>{
                        const chosen=options.filter(o=>ids.includes(o.id));
                        const codes=[...retained,...chosen.flatMap(o=>o.codes)];
                        const layouts=draft.layouts?.filter(l=>codes.includes(l.subject))??[];
                        for(const subject of codes) {
                            if(draft.subjects.includes(subject)) continue;
                            const free=members.filter(id=>!locks.get(subject)?.has(id));
                            if(free.length!==members.length) layouts.push({subject,sets:free.length<2?[]:[
                                {code:'merge-'+crypto.randomUUID(),members:free}
                            ]});
                        }
                        setDraft({...draft,subjects:codes,layouts:layouts.length?layouts:undefined});
                        setError('');
                    }}/> }
                {!draft.subjectOnly && !!selected.length && !retained.length &&
                    <SubjectMergeLayout teacherControls={teacherControls} colours={electiveStyles} projections={projections} electives={data.electiveGroups??[]} draft={draft} groups={groups} subjects={subjects} locks={locks}
                        onChange={next=>{setDraft(next);setError('');}}/>}
                {empty && !!selected.length && <p>Merge at least two classes for one subject.</p>}
                {!!retained.length && <p className="text-xs">Existing subjects kept with this merge: {retained.map(c=>subjects.get(c)?.CourseSubjectName??c).join(', ')}</p>}
                {!!selected.length && !retained.length && <div className="rounded-lg bg-indigo-50 p-3 dark:bg-indigo-950">
                    <strong>{members.length} classes · {members.reduce((n,c)=>n+Number(groups.get(c)?.Learners),0)} max · {selected.reduce((n,o)=>n+periods(o.codes[0]),0)} periods</strong>
                    <p className="mt-1">{draft.subjectOnly?'Only this subject is merged. Its elective group still runs at the same time.':'Each set has its own teacher. Elective options run together.'}</p>
                </div>}
                {error && <p role="alert" className="text-red-600 dark:text-red-300">{error}</p>}
                <div className="flex items-center gap-4">
                    {existing && !assigned && <button className="text-red-500" onClick={()=>{if(window.confirm('Return these subjects to their original classes?'))void commit(true);}}>Unmerge</button>}
                    <button className="ml-auto" onClick={()=>{setDraft(undefined);setError('');}}>Cancel</button>
                    <button disabled={empty||incomplete||!draftGrade||!draft.name.trim()||members.length<2||!draft.subjects.length} className={primary} onClick={()=>commit()}>Save merge</button>
                </div>
            </fieldset>
        </SettingsDialog>}
    </fieldset>;
}
