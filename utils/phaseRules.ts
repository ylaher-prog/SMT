import { z } from 'zod';
import { DEFAULT_TIME_GRIDS } from '../constants';

export const days = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const dayList = z.array(z.number().int().min(0).max(6)).min(1).max(7);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const interval = z.object({ days:dayList, start:clock, end:clock }).strict();
export const rulesSchema = z.object({
    days:dayList,
    periods:z.array(interval.extend({mode:z.string().max(200)})).min(1).max(120),
    breaks:z.array(interval).max(100),
    unavailable:z.array(interval.extend({teacher:z.string().min(1).max(2400)})).max(1000),
}).strict();
export type PhaseRules = z.infer<typeof rulesSchema>;
export type WindowRule = z.infer<typeof interval>;
export const defaults:PhaseRules = {
    days:[0,1,2,3,4], breaks:[], unavailable:[],
    periods:DEFAULT_TIME_GRIDS.flatMap(grid=>grid.periods.filter(p=>p.type==='Lesson').map(p=>({
        days:grid.days.map(d=>days.indexOf(d)), start:p.startTime,end:p.endTime,mode:grid.name,
    }))),
};
const minute = (text:string)=> Number(text.slice(0,2))*60+Number(text.slice(3));
const format = (n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
// Keep the original half-hour identifiers so saved weeks remain readable.
// Custom times pack absolute start minute and end minute of day into one integer.
export function encode(day:number,start:number,end:number) {
    return start%30===0 && end-start===30 ? day*48+start/30 : 1000+(day*1440+start)*1440+end;
}
export const dayOf=(t:number)=>t<1000?Math.floor(t/48):Math.floor((t-1000)/2073600);
export const startOf=(t:number)=>t<1000?t%48*30:Math.floor((t-1000)/1440)%1440;
export const endOf=(t:number)=>t<1000?startOf(t)+30:(t-1000)%1440;
export const timeLabel=(t:number)=>format(startOf(t))+'–'+format(endOf(t));
export const slotLabel=(t:number)=>days[dayOf(t)]+' '+timeLabel(t);
export const order=(a:number,b:number)=>dayOf(a)-dayOf(b)||startOf(a)-startOf(b)||endOf(a)-endOf(b);
export const overlaps=(a:number,b:number)=>dayOf(a)===dayOf(b) && startOf(a)<endOf(b) && startOf(b)<endOf(a);
const normal=(s:string)=>s.toLowerCase().replace(/\b(classes|learning)\b/g,'').trim().replace(/\s+/g,' ');
function matches(mode:string,rule:string) {
    return !rule || normal(rule)===normal(mode) || (normal(mode)==='flipped' && normal(rule).startsWith('flipped '));
}
function covers(range:WindowRule,t:number) {
    return range.days.includes(dayOf(t)) && minute(range.start)<endOf(t) && minute(range.end)>startOf(t);
}
export function choicesFor(mode:string,rules:PhaseRules) {
    const result=new Set<number>();
    for(const p of rules.periods) if(matches(mode,p.mode)) for(const day of p.days) {
        if(!rules.days.includes(day)) continue;
        const t=encode(day,minute(p.start),minute(p.end));
        if(!rules.breaks.some(b=>covers(b,t))) result.add(t);
    }
    return [...result].sort(order);
}
export function unavailableAt(rules:PhaseRules,teachers:string[],t:number) {
    return rules.unavailable.find(row=>teachers.includes(row.teacher) && covers(row,t))?.teacher;
}
export function rulesProblem(rules:PhaseRules, staff:Set<string>) {
    if(!rulesSchema.safeParse(rules).success) return 'Select teaching days and enter valid times and days for every rule.';
    if(rules.unavailable.some(r=>!staff.has(r.teacher))) return 'Choose a teacher in this phase.';
    for(const r of [rules,...rules.periods,...rules.breaks,...rules.unavailable]) {
        if(new Set(r.days).size!==r.days.length) return 'Choose each day only once.';
        if('start' in r && r.start>=r.end) return 'Each end time must follow its start time.';
    }
    if(!rules.periods.some(p=>choicesFor(p.mode,rules).length)) return 'No teaching periods remain after applying days and breaks.';
    return '';
}
