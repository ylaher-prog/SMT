import {mergeIssues,periodLimits,splitValues,type GroupMerge,type SetupData} from './academicSetup2027';
import {readUploadCsv} from './readCsv';
import {writeCsvRows} from './subjectPeriods2027';

const columns=['Merge name','Group names','Subject codes'];

export function groupMergeCsv(merges:GroupMerge[],groups:SetupData['groups']) {
    const names=new Map(groups.map(g=>[g.Code,g.Name]));
    return writeCsvRows([columns,...merges.map(m=>[m.name,m.members.map(id=>names.get(id)).join(';'),m.subjects.join(';')])]);
}

export function previewGroupMerges(text:string,data:SetupData) {
    const [header,...rows]=readUploadCsv(text);
    if(!rows.length || header.length!==columns.length || columns.some((c,i)=>header[i].toLowerCase()!==c.toLowerCase()))
        throw Error('Use the merged groups template with one row per merge.');
    const current=new Map((data.groupMerges??[]).map(m=>[m.name.trim().toLowerCase(),m]));
    const incoming=new Map<string,GroupMerge>();
    const assigned=new Set(data.allocations.map(a=>a.Class));
    const groups=new Map(data.groups.map(g=>[g.Code,g]));
    const byName=new Map<string,string[]>();
    for(const g of data.groups) {
        const key=g.Name.trim().toLowerCase();
        byName.set(key,[...(byName.get(key)??[]),g.Code]);
    }
    const periods=new Map(data.subjects.map(s=>[s.CourseCode,periodLimits(s.Periods)]));
    let updated=0;
    for(const [i,row] of rows.entries()) {
        const [name,classes,courses]=row;
        const members=splitValues(classes).map(label=>{
            const ids=byName.get(label.toLowerCase());
            if(!ids) throw Error('Row '+(i+2)+' · Unknown group “'+label+'”.');
            if(ids.length>1) throw Error('Row '+(i+2)+' · Multiple groups named “'+label+'”. Give each group a unique name.');
            return ids[0];
        });
        const subjects=splitValues(courses);
        const key=name.toLowerCase();
        if(row.length!==3 || !name || members.length<2 || !subjects.length)
            throw Error('Row '+(i+2)+' needs a name, two or more group names and at least one subject code.');
        if(incoming.has(key)) throw Error('Use a single row for '+name+'.');
        const existing=current.get(key);
        if(existing && assigned.has(existing.code) && (existing.members.join(';')!==members.join(';') ||
            existing.subjects.join(';')!==subjects.join(';')))
            throw Error('Unassign the merged lessons for '+name+' before changing its groups or subjects.');
        const mode=groups.get(members[0])?.Mode;
        if(!mode || subjects.some(c=>!periods.get(c)?.get(mode)))
            throw Error('Check the group names and scheduled subjects for '+name+'.');
        if(existing) updated++;
        incoming.set(key,{name,members,subjects,code:existing?.code??'merge-'+crypto.randomUUID()});
    }
    const merges=[...new Map([...current,...incoming]).values()];
    const issue=mergeIssues({...data,groupMerges:merges})[0];
    if(issue) throw Error(issue);
    return {merges,preview:[...incoming.values()],updated};
}
