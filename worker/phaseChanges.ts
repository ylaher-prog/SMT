import {z} from 'zod';
import type {DurableObjectStorage} from '@cloudflare/workers-types';
import {teachingGroups, phaseIncludesProgramme, type Setup2027, type SetupData} from '../utils/academicSetup2027';
import {teacherGroup, teacherSubject, slotLabel, type Bookings, type Lesson} from '../utils/phaseTimetable';
import type {PhaseRules} from '../utils/phaseRules';

const date=z.string().regex(/^\d{4}-\d\d-\d\d$/).refine(s=>{
    const d=new Date(s+'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===s;
});
export const changeSchema=z.object({
    reason:z.enum(['Maternity leave','Temporary replacement','Resignation']),
    original:z.string().min(1), replacement:z.string().min(1), start:date, end:date,
}).strict();
export type Change=z.infer<typeof changeSchema>;
export type Entry=Change & {id:string; sentAt:string; affected:string[]};
export type Snapshot={
    allocations:SetupData['allocations']; times:number[];
    lessons:Pick<Lesson,'parts'|'teachers'|'group'|'subject'>[];
    rules:PhaseRules; busy:Bookings;
};
export type Draft={id:string; change:Change; before:Snapshot; allocations:SetupData['allocations']};
export const changeKey=(id:string,phase:string)=>'phase-changes:'+JSON.stringify([id,phase]);
export const today=()=>new Date(Date.now()+2*3600000).toISOString().slice(0,10);
export const effective=(history:Entry[],day:string)=>[...history].reverse().find(e=>e.start<=day && e.end>=day);

export function replacePhase(data:SetupData,phase:string,rows:SetupData['allocations']) {
    const p=data.phases.find(r=>r.Code===phase)!;
    const programmes=new Set(data.programmes.filter(g=>phaseIncludesProgramme(p,g)).map(g=>g.Code));
    const groups=new Set(teachingGroups(data).filter(g=>programmes.has(g.Programme)).map(g=>g.Code));
    return {...data,allocations:[...data.allocations.filter(a=>!groups.has(a.Class)),...rows.filter(a=>groups.has(a.Class))]};
}

export async function publishedSetup(storage:DurableObjectStorage,id:string,record:Setup2027,day=today()) {
    let data=record.data;
    for(const phase of data.phases) {
        const key=changeKey(id,phase.Code);
        const entry=effective(await storage.get<Entry[]>(key)??[],day);
        if(!entry) continue;
        const plan=await storage.get<Snapshot>(key+':'+entry.id);
        if(plan) data=replacePhase(data,phase.Code,plan.allocations);
    }
    return {...record,data};
}

export function impact(before:Snapshot,after:Snapshot,scope:SetupData) {
    const people=new Set(scope.teachers.map(t=>t.Code));
    const names=new Map(teachingGroups(scope).map(g=>[g.Code,g.Name]));
    const subjects=new Map(scope.subjects.map(s=>[s.CourseCode,s.CourseSubjectName]));
    function roster(plan:Snapshot) {
        const map=new Map<string,{teacher:string;label:string}>();
        function add(code:string,group:string,subject:string,time?:number) {
            if(!people.has(code)) return;
            const label=[names.get(group)??group,subjects.get(subject)??subject,time===undefined?'Assignment':time<0?'Unscheduled':slotLabel(time)].join(' · ');
            map.set(JSON.stringify([code,group,subject,time]),{teacher:code,label});
        }
        plan.allocations.forEach(a=>add(a.Teacher,a.Class,a.Subject));
        plan.lessons.forEach((l,i)=>l.teachers.forEach(t=>add(t,teacherGroup(l,t),teacherSubject(l,t),plan.times[i])));
        return map;
    }
    const old=roster(before),current=roster(after);
    const affected=new Map<string,{teacher:string;added:string[];removed:string[]}>();
    function compare(a:ReturnType<typeof roster>,b:ReturnType<typeof roster>,kind:'added'|'removed') {
        for(const [key,row] of a) if(!b.has(key)) {
            const entry=affected.get(row.teacher)??{teacher:row.teacher,added:[],removed:[]};
            entry[kind].push(row.label);
            affected.set(row.teacher,entry);
        }
    }
    compare(old,current,'removed');
    compare(current,old,'added');
    return [...affected.values()];
}
