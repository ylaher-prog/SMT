import {useState} from 'react';
import type {SetupData,SetupRow} from '../utils/academicSetup2027';
import {subjectLinks,subjectRemovalBlockers,unlinkSubject} from '../utils/setupRemovalImpact';
import {DeleteDialogActions} from './SettingsDeleteDialog';

type Props={
    data:SetupData; subject:SetupRow; busy:boolean; close:()=>void;
    save:(next:SetupData)=>Promise<{ok:boolean;message?:string}>;
    done:(message:string)=>void;
};

export default function SubjectRemoval({data,subject,busy,close,save,done}:Props) {
    const [open,setOpen]=useState('');
    const [selected,setSelected]=useState<string[]>([]);
    const [confirm,setConfirm]=useState(false);
    const [error,setError]=useState('');
    const links=subjectLinks(data,subject.CourseCode);
    const blockers=subjectRemovalBlockers(data,subject.CourseCode);
    const all=links.flatMap(link=>link.records.map(r=>r.id));
    const label=subject.CourseSubjectName+' ('+subject.CourseCode+')';
    const auto=selected.length<all.length;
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
        {confirm && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-900 dark:bg-red-950 dark:text-red-100">
            Are you sure you want to unlink this subject from {all.length} {all.length===1?'record':'records'} and remove it? The linked records will be kept.
        </p>}
        <section aria-label="Linked records" className="space-y-2">
            <h3 className="font-semibold">Linked records</h3>
            {!!links.length && !confirm && !blockers.length && <p className="text-xs">Open a link to review individual records before saving.</p>}
            {!links.length && !blockers.length && <p>No linked records found.</p>}
            {links.map(({table,label,records})=><div key={table} className="rounded-lg border p-2 dark:border-slate-700">
                <a href={'#unlink-'+table} aria-expanded={open===table} aria-controls={'unlink-'+table}
                    onClick={event=>{event.preventDefault();setOpen(open===table?'':table);}}
                    className="cursor-pointer font-medium text-teal-800 underline underline-offset-2 dark:text-teal-300">{label} ({records.length})</a>
                {!confirm && records.some(r=>selected.includes(r.id)) && <span className="ml-2 text-xs">{records.filter(r=>selected.includes(r.id)).length} selected</span>}
                <div id={'unlink-'+table} hidden={open!==table}>
                {records.map(({row,id})=><div key={id} className="mt-2 flex items-center justify-between gap-3">
                    <span>{row.ProgramName||row.Name||row.Code} {row.Code && (row.Name||row.ProgramName) && '· '+row.Code}</span>
                    {!confirm && !blockers.length && <button type="button" disabled={busy} className="font-semibold underline"
                        onClick={()=>setSelected(selected.includes(id)?selected.filter(item=>item!==id):[...selected,id])}>
                        {selected.includes(id)?'Undo unlink':'Unlink'}
                    </button>}
                </div>)}
                </div>
            </div>)}
        </section>
        {blockers.length>0 && <div role="alert" className="text-amber-800 dark:text-amber-300">{blockers.map(b=><p key={b}>{b}</p>)}</div>}
        {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
        {!confirm && selected.length>0 && <button type="button" disabled={busy} className="rounded-lg border px-3 py-2 font-medium" onClick={()=>submit(false)}>
            Unlink selected ({selected.length}) and keep subject
        </button>}
        <DeleteDialogActions busy={busy} blocked={!!blockers.length}
            confirmLabel={confirm?'Yes, unlink and remove':auto?'Auto-unlink and remove':'Confirm removal'}
            onClose={()=>confirm?setConfirm(false):close()}
            onConfirm={()=>auto && !confirm?setConfirm(true):void submit(true)}/>
    </div>;
}
