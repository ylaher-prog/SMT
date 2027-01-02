import type {allocationLocks} from '../utils/mergeLocks';
import type { electiveColours } from '../utils/electiveColours';
import { mergeCapacity } from '../utils/mergeCapacity';
import type { ElectiveGroup, GroupMerge, SetupRow } from '../utils/academicSetup2027';

type Props = {
    colours: ReturnType<typeof electiveColours>;
    projections: Map<string,number>;
    electives: ElectiveGroup[];
    draft: GroupMerge;
    groups: Map<string, SetupRow>;
    subjects: Map<string, SetupRow>;
    unassignButtons:(subject:string,code:string,ids:string[])=>React.ReactNode;
    locks: ReturnType<typeof allocationLocks>;
    onChange: (draft: GroupMerge) => void;
};

export default function SubjectMergeLayout({draft, colours, projections, electives, groups, subjects, locks, unassignButtons, onChange}: Props) {
    const {members, layouts=[]}=draft;
    return <fieldset className="divide-y rounded-lg border dark:divide-slate-700 dark:border-slate-700">
        <legend className="mx-3 px-1 font-semibold">Classes per subject</legend>
        <p className="px-3 py-2 text-xs">Each set uses its smallest class limit. Estimates use class maximums where projections are missing.</p>
        {draft.subjects.map(subject=>{
            const name=subjects.get(subject)?.CourseSubjectName || subject;
            const layout=layouts.find(l=>l.subject===subject);
            const sets=layout?.sets ?? [{code:draft.code,members}];
            const elective=electives.find(e=>e.options.some(o=>o.code===subject))!;
            const capacity=mergeCapacity(members,subject,elective,groups,projections);
            const {measure,byId,manual}=capacity;
            const split=elective.options.find(o=>o.code===subject)!;
            const separate=members.filter(id=>!sets.some(set=>set.members.includes(id)));
            const assigned=locks.get(subject);
            const fixed=sets.filter(set=>assigned?.has(set.code));
            const lockedIds=new Set([...fixed.flatMap(set=>set.members),...separate.filter(id=>assigned?.has(id))]);
            const free=members.filter(id=>!lockedIds.has(id));
            const suggestion=lockedIds.size?mergeCapacity(free,subject,elective,groups,projections).suggestion:capacity.suggestion;
            const current=[...sets.map(s=>s.members),...separate.map(id=>[id])];
            const different=suggestion && suggestion.some(ids=>!current.some(part=>part.length===ids.length && ids.every(id=>part.includes(id))));
            function summary(ids:string[]) {
                const {count,limit}=measure(ids);
                return (count??'–')+' / '+(limit??'–');
            }
            const invalid=sets.some(s=>s.members.length===1);
            function update(parts:string[][]) {
                const other=layouts.filter(l=>l.subject!==subject);
                // Keep allocated sets in place and preserve their original lesson IDs.
                const pending=parts.filter(ids=>ids.length);
                const active=sets.flatMap(set=>assigned?.has(set.code)?[set.members]:pending.splice(0,1)).concat(pending);
                if(active.length!==1 || active[0].length!==members.length) {
                    other.push({subject,sets:active.map(ids=>({
                        members:ids,
                        code:layout?.sets.find(s=>s.members.length===ids.length && ids.every(id=>s.members.includes(id)))?.code
                            ?? 'merge-'+crypto.randomUUID(),
                    }))});
                }
                onChange({...draft,layouts:other.length?other:undefined});
            }
            return <div key={subject} style={colours.get(subject)?.style} role="group" aria-label={name} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center gap-3">
                    <strong className="mr-auto">{name} · {manual?split.count+' per class':split.percent+'%'}</strong>
                    {free.length>=2 && <>
                    <button type="button" className="text-xs font-semibold hover:underline" onClick={()=>update([free])}>{lockedIds.size?'Merge unlocked':'Merge all'}</button>
                    {free.length>2 && <button type="button" className="text-xs font-semibold hover:underline"
                        onClick={()=>update(Array.from({length:Math.floor(free.length/2)},(_,i)=>free.slice(i*2,i*2+2)))}>Pair in order</button>}
                    <button type="button" className="text-xs font-semibold hover:underline" onClick={()=>update([])}>{lockedIds.size?'Separate unlocked':'Separate'}</button>
                    </>}
                </div>
                <div className="flex flex-wrap gap-2 text-xs" aria-live="polite">
                    {current.map((ids,i)=>{
                        const {count,limit,estimated}=measure(ids);
                        const team=assigned?.get(sets[i]?.code??ids[0]);
                        const over=count!==undefined && limit!==undefined ? count-limit : undefined;
                        return <span key={i} className={'rounded px-2 py-1 font-medium '+(over===undefined || over>0
                            ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
                            : 'bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200')}>
                            {i<sets.length?'Set '+(i+1):groups.get(ids[0])?.Name} · {summary(ids)} learners
                            {team && <strong> · Locked · Assigned to {team.join(', ')}</strong>}
                            {estimated && limit && ' (estimated)'}
                            {over===undefined?' · Check limit':over>0?' · '+over+' over':''}
                            {team && unassignButtons(subject,sets[i]?.code??ids[0],ids)}
                        </span>;
                    })}
                </div>
                {free.length===1 && <p className="text-xs">{groups.get(free[0])?.Name} is the only unlocked class. A new set needs two unlocked classes.</p>}
                {different && suggestion && free.length>=2 && <div className="flex flex-wrap items-center gap-2 rounded bg-indigo-50 p-2 text-xs dark:bg-indigo-950">
                    <span className="flex-1">{suggestion.map(ids=>ids.map(id=>groups.get(id)?.Name).join(' + ')+' ('+summary(ids)+')').join(' · ')}</span>
                    <button type="button" className="rounded bg-indigo-600 px-3 py-2 font-semibold text-white"
                        onClick={()=>update(suggestion.filter(ids=>ids.length>1))}>Use suggestion</button>
                </div>}
                {!suggestion && <p className="text-xs">Check individual class limits and splits before merging.</p>}
                <div className="grid gap-2 sm:grid-cols-2">
                    {members.map(id=>{
                        const group=groups.get(id)?.Name ?? id;
                        const index=sets.findIndex(s=>s.members.includes(id));
                        return <label key={id} className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1 text-xs dark:bg-slate-800">
                            <span>{group} · {byId.get(id)?.count??'–'}</span>
                            <select disabled={lockedIds.has(id)} aria-label={name+' · '+group} value={index}
                                className="rounded border bg-white p-1 dark:border-slate-600 dark:bg-slate-900"
                                onChange={e=>{
                                    const target=Number(e.target.value);
                                    if(lockedIds.has(id) || assigned?.has(sets[target]?.code)) return;
                                    const parts=sets.map(s=>assigned?.has(s.code)?[]:s.members.filter(c=>c!==id));
                                    if(target>=0) (parts[target]??=[]).push(id);
                                    update(parts);
                                }}>
                                <option value={-1}>Separate</option>
                                {sets.map((set,i)=><option key={set.code} value={i} disabled={assigned?.has(set.code)}>Set {i+1}{assigned?.has(set.code)?' · Locked':''}</option>)}
                                {sets.length-fixed.length<Math.floor(free.length/2) && <option value={sets.length}>New set</option>}
                            </select>
                        </label>;
                    })}
                </div>
                {invalid && <p className="text-xs text-amber-700 dark:text-amber-300">Each set needs at least two classes. Choose Separate for single classes.</p>}
            </div>;
        })}
    </fieldset>;
}
