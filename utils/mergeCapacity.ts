import { electiveCounts, manualSplit, type ElectiveGroup, type SetupRow } from './academicSetup2027';

export function mergeCapacity(members:string[], subject:string, elective:ElectiveGroup,
    groups:Map<string,SetupRow>, projections:Map<string,number>) {
    const manual=manualSplit(elective);
    const rows=members.map(id=>{
        const max=Number(groups.get(id)?.Learners);
        const limit=Number.isSafeInteger(max) && max>0 ? max : undefined;
        const total=projections.get(id) ?? limit;
        const count=manual || total!==undefined ? electiveCounts(elective,total??0).get(subject) : undefined;
        return {id,limit,count,estimated:!manual && !projections.has(id)};
    });
    const byId=new Map(rows.map(row=>[row.id,row]));
    function measure(ids:string[]) {
        const selected=ids.map(id=>byId.get(id)!);
        const count=selected.some(r=>r.count===undefined)?undefined:selected.reduce((sum,r)=>sum+r.count!,0);
        const limit=selected.some(r=>!r.limit)?undefined:Math.min(...selected.map(r=>r.limit!));
        return {count,limit,estimated:selected.some(r=>r.estimated)};
    }
    // Best fit, trying both the largest loads and the tightest limits first.
    function pack(sorted:typeof rows) {
        const bins:{ids:string[],count:number,limit:number}[]=[];
        for(const {id,count,limit} of sorted) {
            if(count===undefined || !limit || count>limit) return;
            let best:typeof bins[number]|undefined;
            let spare=Infinity;
            for(const bin of bins) {
                const left=Math.min(limit,bin.limit)-bin.count-count;
                if(left>=0 && left<spare) {best=bin;spare=left;}
            }
            if(best) {
                best.ids.push(id);
                best.count+=count;
                best.limit=Math.min(limit,best.limit);
            } else bins.push({ids:[id],count,limit});
        }
        return bins.map(b=>b.ids);
    }
    const largest=pack([...rows].sort((a,b)=>b.count!-a.count!));
    const tightest=pack([...rows].sort((a,b)=>a.limit!-b.limit! || b.count!-a.count!));
    const suggestion=largest && tightest && (largest.length<=tightest.length?largest:tightest);
    return {measure,suggestion,byId,manual};
}
