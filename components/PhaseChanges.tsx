import {useMemo, useState} from 'react';
import {academicAllocationModel,allocationKey} from '../utils/allocation2027';
import type {SetupData} from '../utils/academicSetup2027';
import type {SetupMetadata} from '../utils/setupCatalogue';
import type {Change,Entry} from '../worker/phaseChanges';

export interface ChangesView {
    asOf:string;
    change?:Change;
    history:Entry[];
    differences:{teacher:string;added:string[];removed:string[]}[];
    recipients:string[];
}
const field='min-w-0 w-full rounded-lg border border-slate-300 bg-white p-2 dark:border-slate-600 dark:bg-slate-900';
const button='rounded-lg border px-3 py-2 font-semibold disabled:opacity-50';
export default function PhaseChanges({view,admin,busy,data,metadata,preview,begin,cancel}:{
    view:ChangesView;admin:boolean;busy:boolean;data:SetupData;metadata:SetupMetadata;
    preview:(date:string)=>void;begin:(c:Change)=>void;cancel?:()=>void;
}) {
    const {change,history,differences,recipients,asOf}=view;
    const [open,setOpen]=useState(false);
    const [reason,setReason]=useState<Change['reason']>('Maternity leave');
    const [original,setOriginal]=useState('');
    const [replacement,setReplacement]=useState('');
    const [end,setEnd]=useState('');
    const staff=new Map(data.teachers.map(t=>[t.Code,t.Name]));
    const name=(code:string)=>staff.get(code)??'Former phase member';
    const assigned=[...new Set(data.allocations.map(a=>a.Teacher))];
    const model=useMemo(()=>academicAllocationModel(data),[data]);
    const affected=model.slots.filter(s=>model.assignments.get(s.key)?.some(a=>a.Teacher===original));
    const options=data.teachers.map(t=>({code:t.Code,count:affected.filter(s=>
        s.eligible.some(e=>e.row.Code===t.Code) && !model.assignments.get(allocationKey(s.group.Code,s.subject.CourseCode))?.some(a=>a.Teacher===t.Code)).length}))
        .filter(t=>t.code!==original && t.count>0).sort((a,b)=>b.count-a.count);
    const start=asOf<metadata.startDate?metadata.startDate:asOf>metadata.endDate?metadata.endDate:asOf;
    const until=reason==='Resignation'?metadata.endDate:end;
    return <section className="space-y-3 rounded-xl border border-teal-200 bg-white p-4 text-sm dark:border-teal-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold">Changes &amp; overrides</h2>
            {!change && !admin && <button className={button+' bg-teal-800 text-white'} disabled={busy} onClick={()=>setOpen(!open)}>{open?'Close form':'New change'}</button>}
            {cancel && <button className={button} disabled={busy} onClick={()=>{if(window.confirm('Discard this proposal and keep the published plan?')) cancel();}}>Discard change</button>}
        </div>
        {change ? <>
            <p><strong>{change.reason}</strong> · {change.start} through {change.end} · {name(change.original)} → {name(change.replacement)}</p>
            <p>Review all changes below. Staff emails include individual assignment and timetable changes only. The reason stays private.</p>
            <div className="grid max-h-80 gap-2 overflow-auto lg:grid-cols-2">
                {differences.map(d=><article key={d.teacher} className="rounded-lg border p-3">
                    <strong>{name(d.teacher)}</strong> · {recipients.includes(d.teacher)?'Email recipient':'No email · inactive account'}
                    {d.removed.map((line,i)=><p className="text-red-800 dark:text-red-300" key={'r'+i}>− {line}</p>)}
                    {d.added.map((line,i)=><p className="text-teal-800 dark:text-teal-200" key={'a'+i}>+ {line}</p>)}
                </article>)}
            </div>
        </> : <>
            <div className="flex flex-wrap items-center gap-2">
                <label>View published plan on <input className="rounded-lg border bg-transparent px-2 py-1" type="date"
                    value={start} min={metadata.startDate} max={metadata.endDate} disabled={busy}
                    onChange={e=>{const day=e.target.value;if(day>=metadata.startDate&&day<=metadata.endDate){setOriginal('');setReplacement('');preview(day);}}}/></label>
                <span>Changes take effect on the selected date after distribution.</span>
            </div>
            {open && !admin && <fieldset disabled={busy} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label>Reason<select className={field} value={reason} onChange={e=>setReason(e.target.value as Change['reason'])}>
                        <option>Maternity leave</option><option>Temporary replacement</option><option>Resignation</option>
                    </select></label>
                    <label>Last day of cover<input className={field} type="date" min={start} max={metadata.endDate} value={until} disabled={reason==='Resignation'} onChange={e=>setEnd(e.target.value)}/></label>
                    <label>Outgoing teacher<select className={field} value={original} onChange={e=>{setOriginal(e.target.value);setReplacement('');}}>
                        <option value="">Choose teacher</option>{assigned.map(code=><option key={code} value={code}>{name(code)}</option>)}
                    </select></label>
                    <label>Replacement<select className={field} value={replacement} onChange={e=>setReplacement(e.target.value)}>
                        <option value="">Choose replacement</option>{options.map(t=><option key={t.code} value={t.code}>{name(t.code)} · {t.count}/{affected.length} eligible</option>)}
                    </select></label>
                </div>
                {original && !options.length && <p role="alert">No eligible replacement. Check subject links and phase membership with SMT.</p>}
                <p>Cover starts {start} and includes the last day. Review any remaining open assignments in the matrix before submitting.</p>
                <button className={button+' bg-teal-800 text-white'} disabled={!options.some(o=>o.code===replacement)||until<start||until>metadata.endDate}
                    onClick={()=>begin({reason,original,replacement,start,end:until})}>Create change draft</button>
            </fieldset>}
        </>}
        {!!history.length && <details><summary className="cursor-pointer font-semibold">Published changes ({history.length})</summary>
            {[...history].reverse().map(h=><div className="mt-2 border-t py-2" key={h.id}>
                <strong>{h.reason}</strong> · {name(h.original)} → {name(h.replacement)} · {h.start} through {h.end}
                <p>{h.affected.length} recipients · Sent {new Date(h.sentAt).toLocaleString()}</p>
                {!change && <button className="underline" onClick={()=>{setOriginal('');setReplacement('');preview(h.start);}}>View effective plan</button>}
            </div>)}
        </details>}
    </section>;
}
