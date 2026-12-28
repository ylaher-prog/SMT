import { DEFAULT_TIME_GRIDS } from '../constants';
import { periodLimits, usesScheduledPeriods, type SetupData } from './academicSetup2027';

export const days = ['Monday','Tuesday','Wednesday','Thursday','Friday'];
// One index per half hour, shared by all grids so overlapping modes clash.
export function timeLabel(slot:number) {
    const clock = (n:number) => String(Math.floor(n/2)).padStart(2,'0') + (n%2 ? ':30' : ':00');
    return clock(slot%48) + '–' + clock(slot%48+1);
}
export const slotLabel = (slot:number) => days[Math.floor(slot/48)] + ' ' + timeLabel(slot);
const grids = DEFAULT_TIME_GRIDS.map(grid => ({
    mode:grid.name.toLowerCase(),
    times:grid.days.flatMap(day => grid.periods.filter(p=>p.type==='Lesson').map(p=>{
        const [hour,minute] = p.startTime.split(':').map(Number);
        return days.indexOf(day)*48 + hour*2 + minute/30;
    })),
}));
function allowed(mode:string) {
    const key = mode.toLowerCase().replace(/\b(classes|learning)\b/g,'').trim().replace(/\s+/g,' ');
    const matching = grids.filter(g=>g.mode===key || (key==='flipped' && g.mode.startsWith('flipped ')));
    return [...new Set(matching.flatMap(g=>g.times))].sort((a,b)=>a-b);
}

export type Lesson = { group:string; subject:string; teachers:string[]; choices:number[]; occurrence:number };
export type Bookings = [string,number[]][];
export type PhaseSchedule = { times:number[]; blocked:Bookings; generated:boolean };
export function lessonsFor(data:SetupData) {
    const groups = new Map(data.groups.map(g=>[g.Code,g]));
    const subjects = new Map(data.subjects.map(s=>[s.CourseCode,periodLimits(s.Periods)]));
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
        const mode = groups.get(group)?.Mode;
        if (!mode || !usesScheduledPeriods(mode)) continue;
        const choices = allowed(mode);
        const count = subjects.get(subject)?.get(mode) ?? 0;
        if (!count || count>250 || lessons.length+count>20000) throw Error('Check weekly subject periods in Academic Setup.');
        const teachers = [...set].sort();
        for (let occurrence=1;occurrence<=count;occurrence++) lessons.push({group,subject,teachers,choices,occurrence});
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

export function timetable(lessons:Lesson[], existing:number[], blocked:Bookings, fill=false) {
    const staff = new Map(blocked.map(([code,times])=>[code,new Set(times)]));
    const groups = new Map<string,Set<number>>();
    const times = lessons.map(()=>-1);
    const conflicts:number[] = [];
    const daily = new Map<string,number>();
    const sameSubject = (lesson:Lesson,slot:number)=>JSON.stringify([lesson.group,lesson.subject,Math.floor(slot/48)]);
    function free(l:Lesson,t:number) {
        return !groups.get(l.group)?.has(t) && !l.teachers.some(code=>staff.get(code)?.has(t));
    }
    function place(i:number,t:number) {
        const l=lessons[i];
        times[i]=t;
        groups.set(l.group,(groups.get(l.group) ?? new Set<number>()).add(t));
        for(const code of l.teachers) staff.set(code,(staff.get(code) ?? new Set<number>()).add(t));
        const key=sameSubject(l,t);
        daily.set(key,(daily.get(key) ?? 0)+1);
    }
    lessons.forEach((l,i)=>{
        const t=existing[i] ?? -1;
        if(t===-1) return;
        if(!l.choices.includes(t) || !free(l,t)) conflicts.push(i);
        else place(i,t);
    });
    if(fill) {
        const demand = new Map<string,number>();
        for(const l of lessons) for(const t of l.teachers) demand.set(t,(demand.get(t) ?? 0)+1);
        const queue=lessons.map((l,i)=>({i,l,load:Math.max(...l.teachers.map(t=>demand.get(t)!))}))
            .filter(({i})=>times[i]<0).sort((a,b)=>a.l.choices.length-b.l.choices.length || b.load-a.load || a.l.occurrence-b.l.occurrence);
        for(const {i,l} of queue) {
            let best=-1, score=Infinity;
            for(const t of l.choices) {
                if(!free(l,t)) continue;
                const value=(daily.get(sameSubject(l,t)) ?? 0)*1000 + (t%48)*5 + Math.floor(t/48);
                if(value<score) { best=t; score=value; }
            }
            if(best>=0) place(i,best);
        }
    }
    return {times,conflicts,missing:times.filter(t=>t<0).length};
}
