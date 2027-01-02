import {useState} from 'react';
import type {SetupData,SetupRow} from '../utils/academicSetup2027';
import {planSubjectRemoval,subjectRecordLinks} from '../utils/subjectRecordLinks';
import {subjectLinks,unlinkSubject} from '../utils/setupRemovalImpact';
import {DeleteDialogActions} from './SettingsDeleteDialog';

type Props={
    data:SetupData; subject:SetupRow; busy:boolean; close:()=>void;
    save:(next:SetupData)=>Promise<{ok:boolean;message?:string}>;
    done:(message:string)=>void;
};

export default function SubjectRemoval({data,subject,busy,close,save,done}:Props) {
    const [open,setOpen]=useState('');
    const [selected,setSelected]=useState<string[]>([]);
    const [preview,setPreview]=useState<{source:SetupData;plan:ReturnType<typeof planSubjectRemoval>}>();
    const [error,setError]=useState('');
    const links=subjectLinks(data,subject.CourseCode);
    const blockers=subjectRecordLinks(data,subject.CourseCode);
    const [active,review]=useState('');
    const [notice,setNotice]=useState('');
    const record=blockers.find(b=>b.id===active);
    if(record) {
        let plan:ReturnType<typeof record.preview>|undefined;
        let problem='';
        try {plan=record.preview();} catch(e) {problem=e instanceof Error?e.message:'Unable to unlink this record.';}
        const back=()=>{review('');setError('');};
        return <section aria-label="Review linked record" className="space-y-3 text-sm">
            <h3 className="font-semibold">{record.label}</h3>
            <p>{subject.CourseSubjectName} · {subject.CourseCode}</p>
            {plan?.details.map((line,i)=><p key={i}>{line}</p>)}
            {(problem||error) && <p role="alert" className="text-red-700 dark:text-red-300">{problem||error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
                <button type="button" disabled={busy} className="rounded-lg border px-3 py-2" onClick={back}>Back to removal</button>
                <button type="button" disabled={busy||!plan} className="rounded-lg bg-red-700 px-3 py-2 text-white disabled:opacity-50"
                    onClick={async()=>{
                        if(!plan) return;
                        try {
                            const result=await save(plan.next);
                            if(!result.ok) return setError(result.message||'Could not save changes.');
                            setNotice(record.label+' unlinked.');
                            back();
                        } catch(e) {setError(e instanceof Error?e.message:'Could not save changes.');}
                    }}>Unlink and return</button>
            </div>
        </section>;
    }
    const all=links.flatMap(link=>link.records.map(r=>r.id));
    const label=subject.CourseSubjectName+' ('+subject.CourseCode+')';
    function reviewAll() {
        setError('');
        try {setPreview({source:data,plan:planSubjectRemoval(data,subject)});}
        catch(e) {setError(e instanceof Error?e.message:'Could not review removal.');}
    }
    if(preview) return <RemovalPreview {...preview} data={data} save={save} busy={busy} label={label}
        done={done} close={()=>setPreview(undefined)} count={1}/>;
    async function submit(remove:boolean) {
        setError('');
        try {
            const result=await save(unlinkSubject(data,subject,remove?all:selected,remove));
            if(result.ok) done(remove?label+' removed and saved.':'Selected links removed. '+label+' kept.');
            else setError(result.message || 'Could not save changes.');
        } catch(e) {setError(e instanceof Error?e.message:'Could not save changes.');}
    }
    return <div className="space-y-3 text-sm">
        <p className="font-semibold">{label}</p>
        <section aria-label="Linked records" className="space-y-2">
            <h3 className="font-semibold">Linked records</h3>
            {notice && <p role="status">{notice}</p>}
            {blockers.map(b=><a key={b.id} href="#review-subject-link" className="block rounded-lg border p-2 font-medium text-teal-800 underline dark:border-slate-700 dark:text-teal-300"
                onClick={event=>{event.preventDefault();setError('');setNotice('');review(b.id);}}>{b.label}</a>)}
            {!!links.length && !blockers.length && <p className="text-xs">Open a link to review individual records before saving.</p>}
            {!links.length && !blockers.length && <p>No linked records found.</p>}
            {links.map(({table,label,records})=><div key={table} className="rounded-lg border p-2 dark:border-slate-700">
                <a href={'#unlink-'+table} aria-expanded={open===table} aria-controls={'unlink-'+table}
                    onClick={event=>{event.preventDefault();setOpen(open===table?'':table);}}
                    className="cursor-pointer font-medium text-teal-800 underline underline-offset-2 dark:text-teal-300">{label} ({records.length})</a>
                {records.some(r=>selected.includes(r.id)) && <span className="ml-2 text-xs">{records.filter(r=>selected.includes(r.id)).length} selected</span>}
                <div id={'unlink-'+table} hidden={open!==table}>
                {records.map(({row,id})=><div key={id} className="mt-2 flex items-center justify-between gap-3">
                    <span>{row.ProgramName||row.Name||row.Code} {row.Code && (row.Name||row.ProgramName) && '· '+row.Code}</span>
                    {!blockers.length && <button type="button" disabled={busy} className="font-semibold underline"
                        onClick={()=>setSelected(selected.includes(id)?selected.filter(item=>item!==id):[...selected,id])}>
                        {selected.includes(id)?'Undo unlink':'Unlink'}
                    </button>}
                </div>)}
                </div>
            </div>)}
        </section>
        {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
        {selected.length>0 && <button type="button" disabled={busy} className="rounded-lg border px-3 py-2 font-medium" onClick={()=>submit(false)}>
            Unlink selected ({selected.length}) and keep subject
        </button>}
        <DeleteDialogActions busy={busy}
            confirmLabel={blockers.length?'Auto-unlink everything':all.length?'Auto-unlink and remove':'Confirm removal'}
            onClose={close} onConfirm={()=>blockers.length || all.length ? reviewAll() : void submit(true)}/>
    </div>;
}

export function RemovalPreview({data,source,plan,save,busy,done,close,label,count}:Omit<Props,'subject'> & {
    source:SetupData; plan:ReturnType<typeof planSubjectRemoval>; label:string; count:number;
}) {
    const [confirmed,setConfirmed]=useState(false);
    const [error,setError]=useState('');
    const stale=source!==data;

    return <section className="space-y-3 text-sm" aria-label="Removal preview">
        <h3 className="font-semibold">{label}</h3>
        <p>Remove {count===1?'this subject':'these subjects'} and all links. Teachers, programmes, departments and original classes will be kept.</p>
        <div className="max-h-[40vh] space-y-3 overflow-y-auto" tabIndex={0}>
            {plan.sections.map(({label,items})=><div key={label}>
                <h4 className="font-semibold">{label} ({items.length})</h4>
                <ul className="list-disc pl-5">{items.map((item,i)=><li key={i}>{item}</li>)}</ul>
            </div>)}
        </div>
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-900 dark:bg-red-950 dark:text-red-100">
            {stale?'The setup changed. Cancel and review again.':error || (confirmed?
                'Final confirmation · Permanently remove '+label+' and apply all changes above?':
                'Are you sure you want to unlink everything listed above? Nothing has been saved yet.')}
        </p>
        <DeleteDialogActions key={String(confirmed)} busy={busy} blocked={stale}
            confirmLabel={confirmed?'Yes, unlink and remove':'Confirm listed changes'}
            onClose={close}
            onConfirm={async()=>{
                if(!confirmed) return setConfirmed(true);
                if(stale || busy) return;
                try {
                    const result=await save(plan.next);
                    if(result.ok) done(label+' removed and saved.');
                    else setError(result.message||'Could not save changes.');
                } catch(e) {setError(e instanceof Error?e.message:'Could not save changes.');}
            }}/>
    </section>;
}
