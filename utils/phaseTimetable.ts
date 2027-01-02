import { teachingMerges } from './academicSetup2027';
import { choicesFor, dayOf, defaults, overlaps, startOf, unavailableAt, type PhaseRules } from './phaseRules';
export { days, slotLabel, timeLabel } from './phaseRules';
import { splitElectiveBlocks, teachingGroups, classElectives, classSubjects, periodLimits, isSelfPaced, type SetupData } from './academicSetup2027';

export type Lesson = { members?:string[]; parts?:{group?:string; subject:string; teachers:string[]}[]; group:string; subject:string; teachers:string[]; choices:number[]; occurrence:number };
export function teacherGroup(lesson:Pick<Lesson,'group'|'parts'>,teacher:string) {
    return lesson.parts?.find(p=>p.teachers.includes(teacher))?.group ?? lesson.group;
}
export function teacherSubject(lesson:Pick<Lesson,'subject'|'parts'>,teacher:string) {
    return lesson.parts?.find(p=>p.teachers.includes(teacher))?.subject ?? lesson.subject;
}
export function lessonSignature(lessons:Lesson[]) {
    return lessons.map(l=>[l.group,l.subject,l.teachers,l.occurrence,...(l.parts?[l.parts]:[]),...(l.members?[l.members]:[])]);
}
export type Bookings = [string,number[]][];
export type PhaseSchedule = { times:number[]; blocked:Bookings; generated:boolean; rules:PhaseRules; pinned:number[] };
export function lessonsFor(data:SetupData,rules:PhaseRules=defaults) {
    const members=new Map(teachingMerges(data).map(m=>[m.code,m.members]));
    const groups = new Map(teachingGroups(data).map(g=>[g.Code,g]));
    const subjects = new Map(data.subjects.map(s=>[s.CourseCode,periodLimits(s.Periods)]));
    const programmes=new Map((data.programmes??[]).map(p=>[p.Code,p]));
    const blocks=splitElectiveBlocks(data);
    const paired=new Set<string>();
    const byMode = new Map<string,number[]>();
    const rows = new Map<string,Set<string>>();
    const lessons:Lesson[] = [];
    for (const a of data.allocations) {
        const key = JSON.stringify([a.Class,a.Subject]);
        const set = rows.get(key) ?? new Set<string>();
        set.add(a.Teacher);
        rows.set(key,set);
    }
    for (const [key,set] of [...rows].sort(([a],[b])=>a<b?-1:a>b?1:0)) {
        const [group,subject] = JSON.parse(key) as [string,string];
        if(paired.has(key)) continue;
        const row=groups.get(group);
        const mode = row?.Mode;
        if (!mode || subjects.get(subject)?.get(mode) === 0 || (isSelfPaced(mode) && !subjects.get(subject)?.get(mode))) continue;
        const choices = byMode.get(mode) ?? choicesFor(mode,rules);
        byMode.set(mode,choices);
        const count = subjects.get(subject)?.get(mode) ?? 0;
        if (!count || count>250 || lessons.length+count>20000) throw Error('Check weekly subject periods in Academic Setup.');
        const elective=data.electiveGroups?.length && row ? classElectives(data,classSubjects(row,programmes.get(row.Programme))).get(subject) : undefined;
        let parts:Lesson['parts'];
        const block=blocks.get(key);
        if(block) {
            parts=block.keys.map(partKey=>{
                paired.add(partKey);
                const [group,subject]=JSON.parse(partKey);
                return {group,subject,teachers:[...(rows.get(partKey)??[])].sort()};
            });
        } else if(elective) {
            parts=elective.options.map(({code})=>{
                const partKey=JSON.stringify([group,code]);
                paired.add(partKey);
                return {subject:code,teachers:[...(rows.get(partKey)??[])].sort()};
            });
        }
        const teachers = parts ? [...new Set(parts.flatMap(p=>p.teachers))].sort() : [...set].sort();
        for (let occurrence=1;occurrence<=count;occurrence++) lessons.push({group,subject,teachers,choices,occurrence,members:block?.members??members.get(group),...(parts?{parts}:{})});
    }
    return lessons;
}

export function reservations(lessons:Lesson[], times:number[]):Bookings {
    const busy = new Map<string,number[]>();
    lessons.forEach((l,i)=>{
        if (times[i]>=0) for (const t of l.teachers) {
            const slots = busy.get(t) ?? [];
            slots.push(times[i]);
            busy.set(t,slots);
        }
    });
    return [...busy];
}

// Convert shared reservations to the phase's bell times without exposing other classes.
export function blockedSlots(lessons:Lesson[], external:Bookings, rules:PhaseRules):Bookings {
    const outside=new Map(external);
    const result=new Map<string,Set<number>>();
    const visited=new Map<string,Set<number>>();
    for(const lesson of lessons) for(const teacher of lesson.teachers) {
        if(!visited.has(teacher)) { visited.set(teacher,new Set()); result.set(teacher,new Set()); }
        const seen=visited.get(teacher)!;
        for(const t of lesson.choices) {
            if(seen.has(t)) continue;
            seen.add(t);
            if(unavailableAt(rules,[teacher],t) || outside.get(teacher)?.some(v=>overlaps(v,t))) result.get(teacher)!.add(t);
        }
    }
    return [...result].filter(([,times])=>times.size).map(([code,times])=>[code,[...times]]);
}

export type LessonMove = [lesson:number, from:number, to:number];

export function suggestFix(lessons:Lesson[], schedule:PhaseSchedule, target:number):LessonMove[] {
    if (!schedule.generated || schedule.times[target] !== -1 || !lessons[target]) return [];
    return plan(lessons,schedule.times,schedule.blocked,false,false,schedule.pinned,target).fix;
}

export function suggestAllFixes(lessons:Lesson[], schedule:PhaseSchedule):LessonMove[] {
    if (!schedule.generated || schedule.times.length!==lessons.length) return [];
    return plan(lessons,schedule.times,schedule.blocked,false,false,schedule.pinned,'all').fix;
}

export function timetable(lessons:Lesson[], existing:number[], blocked:Bookings, fill=false, optimise=false, pinned:number[]=[]) {
    const {times,conflicts,missing}=plan(lessons,existing,blocked,fill,optimise,pinned);
    return {times,conflicts,missing};
}

function plan(lessons:Lesson[], existing:number[], blocked:Bookings, fill:boolean, optimise:boolean, pinned:number[], target?:number|'all') {
    const unavailable=new Map(blocked.map(([code,times])=>[code,new Set(times)]));
    const locked=new Set(pinned);
    const choices=lessons.map(l=>l.choices.filter(t=>!l.teachers.some(code=>unavailable.get(code)?.has(t))));
    const resources=lessons.map(l=>[...(l.members??[l.group]).map(c=>'g'+c),...l.teachers.map(t=>'t'+t)]);
    const demand=new Map<string,number>();
    for(const list of resources) for(const key of list) demand.set(key,(demand.get(key)??0)+1);
    const loads=resources.map(list=>Math.max(...list.map(key=>demand.get(key)!)));
    const occupied=new Map<string,Set<number>>();
    const times=lessons.map(()=>-1);
    const conflicts:number[]=[];
    function place(i:number,t:number) {
        for(const key of resources[i]) {
            if(!occupied.has(key)) occupied.set(key,new Set());
            if(t<0) occupied.get(key)!.delete(i);
            else occupied.get(key)!.add(i);
        }
        times[i]=t;
    }
    function blockers(i:number,t:number) {
        const result=new Set<number>();
        for(const key of resources[i]) for(const j of occupied.get(key)??[]) {
            if(i!==j && overlaps(times[j],t)) result.add(j);
        }
        return [...result];
    }
    function cost(i:number,t:number) {
        let penalty=startOf(t)/1440 + dayOf(t)/100;
        for(const key of resources[i]) {
            let count=0, nearest=1440;
            for(const j of occupied.get(key)??[]) {
                if(dayOf(times[j])!==dayOf(t) || i===j) continue;
                count++;
                if(key.startsWith('g') && lessons[i].subject===lessons[j].subject) penalty+=100;
                nearest=Math.min(nearest,Math.abs(startOf(t)-startOf(times[j])));
            }
            penalty+=count*4;
            if(count && key.startsWith('t')) penalty+=nearest/120;
        }
        return penalty;
    }
    existing.forEach((t,i)=>{
        if(t===-1 || !lessons[i]) return;
        if(!choices[i].includes(t) || blockers(i,t).length) conflicts.push(i);
        else place(i,t);
    });
    const bestFree=(i:number)=>{
        let best=-1,score=Infinity;
        for(const t of choices[i]) {
            if(blockers(i,t).length) continue;
            const value=cost(i,t);
            if(value<score) {best=t;score=value;}
        }
        return best;
    };
    // Trial moves must restore the working week, including earlier accepted fixes.
    function repair(target:number):LessonMove[] {
        let fix:LessonMove[]=[];
        const direct=bestFree(target);
        if(direct>=0) fix=[[target,-1,direct]];
        else {
            let bestScore=Infinity;
            for(const t of choices[target]) {
                const displaced=blockers(target,t);
                if(displaced.length>2 || displaced.some(j=>locked.has(j))) continue;
                if(fix.length && displaced.length+1>fix.length) continue;
                const before=new Map(displaced.map(j=>[j,times[j]]));
                const orders=displaced.length===2 ? [displaced,[...displaced].reverse()] : [displaced];
                for(const order of orders) {
                    const trial:LessonMove[]=[[target,-1,t]];
                    displaced.forEach(j=>place(j,-1));
                    place(target,t);
                    let score=cost(target,t);
                    for(const j of order) {
                        const to=bestFree(j);
                        if(to<0) break;
                        score+=cost(j,to);
                        trial.push([j,before.get(j)!,to]);
                        place(j,to);
                    }
                    if(trial.length===order.length+1 && (!fix.length || trial.length<fix.length || score<bestScore)) {
                        fix=trial;
                        bestScore=score;
                    }
                    place(target,-1);
                    displaced.forEach(j=>place(j,before.get(j)!));
                }
            }
        }
        return fix;
    }
    let fix:LessonMove[]=[];
    if (target==='all' && !conflicts.length) {
        // Schedule the least flexible gaps first. Retry skipped gaps after a relocation.
        const gaps=times.flatMap((t,i)=>t<0?[i]:[])
            .sort((a,b)=>choices[a].length-choices[b].length || loads[b]-loads[a]);
        let progress;
        do {
            progress=false;
            for (const i of gaps) {
                if (times[i]>=0) continue;
                const moves=repair(i);
                if (!moves.length) continue;
                for (const [j,,to] of moves) place(j,to);
                progress=true;
            }
        } while (progress && gaps.some(i=>times[i]<0));
        // Only preview the final destination, even if a lesson moved more than once.
        times.forEach((to,i)=>{if(to!==existing[i]) fix.push([i,existing[i],to]);});
    } else if (typeof target==='number' && !conflicts.length) {
        fix=repair(target);
    }
    const original=[...times];
    if(fill) {
        if(optimise) times.forEach((t,i)=>{if(t>=0 && !locked.has(i)) place(i,-1);});
        const queue=lessons.map((_,i)=>i).filter(i=>times[i]<0)
            .sort((a,b)=>choices[a].length-choices[b].length || loads[b]-loads[a] || lessons[a].occurrence-lessons[b].occurrence);
        for(const i of queue) {
            const t=bestFree(i);
            if(t>=0) place(i,t);
        }
        if(optimise) {
            // Repair a gap by relocating the lessons occupying its candidate period.
            // Roll back the entire move if any displaced lesson cannot be placed.
            let attempts=2000;
            for(const i of queue) {
                if(times[i]>=0 || attempts<=0) continue;
                for(const t of choices[i]) {
                    if(--attempts<0) break;
                    const others=blockers(i,t);
                    if(others.some(j=>locked.has(j))) continue;
                    const before=others.map(j=>times[j]);
                    others.forEach(j=>place(j,-1));
                    place(i,t);
                    if(others.every(j=>{
                        const target=bestFree(j);
                        if(target<0) return false;
                        place(j,target);
                        return true;
                    })) break;
                    place(i,-1);
                    others.forEach((j,k)=>place(j,before[k]));
                }
            }
            if(times.filter(t=>t<0).length>original.filter(t=>t<0).length) times.splice(0,times.length,...original);
        }
    }
    return {fix,times,conflicts,missing:times.filter(t=>t<0).length};
}
