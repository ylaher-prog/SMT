import type { GroupMerge, SetupRow } from '../utils/academicSetup2027';

type Props = {
    draft: GroupMerge;
    groups: Map<string, SetupRow>;
    subjects: Map<string, SetupRow>;
    disabled: boolean;
    onChange: (draft: GroupMerge) => void;
};

export default function SubjectMergeLayout({draft, groups, subjects, disabled, onChange}: Props) {
    const {members, layouts=[]}=draft;
    return <fieldset disabled={disabled} className="divide-y rounded-lg border dark:divide-slate-700 dark:border-slate-700">
        <legend className="mx-3 px-1 font-semibold">Classes per subject</legend>
        {draft.subjects.map(subject=>{
            const name=subjects.get(subject)?.CourseSubjectName || subject;
            const layout=layouts.find(l=>l.subject===subject);
            const sets=layout?.sets ?? [{code:draft.code,members}];
            const invalid=sets.some(s=>s.members.length===1);
            function update(parts:string[][]) {
                const other=layouts.filter(l=>l.subject!==subject);
                const active=parts.filter(ids=>ids.length);
                if(active.length!==1 || active[0].length!==members.length) {
                    other.push({subject,sets:active.map(ids=>({
                        members:ids,
                        code:layout?.sets.find(s=>s.members.length===ids.length && ids.every(id=>s.members.includes(id)))?.code
                            ?? 'merge-'+crypto.randomUUID(),
                    }))});
                }
                onChange({...draft,layouts:other.length?other:undefined});
            }
            return <div key={subject} role="group" aria-label={name} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center gap-3">
                    <strong className="mr-auto">{name}</strong>
                    <button type="button" className="text-xs font-semibold hover:underline" onClick={()=>update([members])}>Merge all</button>
                    {members.length>2 && <button type="button" className="text-xs font-semibold hover:underline"
                        onClick={()=>update(Array.from({length:Math.floor(members.length/2)},(_,i)=>members.slice(i*2,i*2+2)))}>Pair in order</button>}
                    <button type="button" className="text-xs font-semibold hover:underline" onClick={()=>update([])}>Separate</button>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                    {members.map(id=>{
                        const group=groups.get(id)?.Name ?? id;
                        const index=sets.findIndex(s=>s.members.includes(id));
                        return <label key={id} className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1 text-xs dark:bg-slate-800">
                            <span>{group}</span>
                            <select aria-label={name+' · '+group} value={index}
                                className="rounded border bg-white p-1 dark:border-slate-600 dark:bg-slate-900"
                                onChange={e=>{
                                    const target=Number(e.target.value);
                                    const parts=sets.map(s=>s.members.filter(c=>c!==id));
                                    if(target>=0) (parts[target]??=[]).push(id);
                                    update(parts);
                                }}>
                                <option value={-1}>Separate</option>
                                {sets.map((set,i)=><option key={set.code} value={i}>Set {i+1}</option>)}
                                {sets.length<Math.floor(members.length/2) && <option value={sets.length}>New set</option>}
                            </select>
                        </label>;
                    })}
                </div>
                {invalid && <p className="text-xs text-amber-700 dark:text-amber-300">Each set needs at least two classes. Choose Separate for single classes.</p>}
            </div>;
        })}
    </fieldset>;
}
