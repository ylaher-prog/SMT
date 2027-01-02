import {mergeIssues,periodLimits,splitValues,type GroupMerge,type SetupData} from './academicSetup2027';
import {readUploadCsv} from './readCsv';
import {writeCsvRows} from './subjectPeriods2027';

const columns=['Merge name','Group names','Elective group names'];

export function groupMergeCsv(merges:GroupMerge[],data:SetupData) {
    const names=new Map(data.groups.map(g=>[g.Code,g.Name]));
    const bySubject=new Map((data.electiveGroups??[]).flatMap(group=>
        group.options.map(option=>[option.code,group] as const)));
    const includeSubject=!merges.length || merges.some(m=>m.subjectOnly);
    return writeCsvRows([includeSubject?[...columns,'Subject code']:columns,...merges.map(m=>{
        const classes=m.members.map(id=>names.get(id)).join(';');
        if(m.subjectOnly) return [m.name,classes,'',m.subjects[0]];
        const codes=new Set(m.subjects);
        const electives=new Set(m.subjects.map(code=>bySubject.get(code)));
        const labels=[...electives].map(group=>{
            if(!group || !group.options.every(o=>codes.has(o.code)))
                throw Error('Cannot export “'+m.name+'”. Every subject must belong to a complete elective group.');
            if(group.name.includes(';')) throw Error('Remove the semicolon from elective group “'+group.name+'” before exporting.');
            return group.name;
        });
        return [m.name,classes,labels.join(';'),...(includeSubject?['']:[])];
    })]);
}

export function previewGroupMerges(text:string,data:SetupData) {
    const [header,...rows]=readUploadCsv(text);
    const includeSubject=header?.length===4 && header[3].toLowerCase()==='subject code';
    if(!rows.length || (!includeSubject && header.length!==columns.length) || columns.some((c,i)=>header[i].toLowerCase()!==c.toLowerCase()))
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
    const electives=new Map<string,string[]>();
    for(const group of data.electiveGroups??[]) {
        const key=group.name.trim().toLowerCase();
        if(electives.has(key)) throw Error('Multiple elective groups named “'+group.name+'”. Give each a unique name.');
        electives.set(key,group.options.map(o=>o.code));
    }
    const grades=new Map(data.programmes.map(p=>[p.Code,p.Grade]));
    const subjectGrades=new Map(data.subjects.map(s=>[s.CourseCode,splitValues(s.Grades)]));
    const periods=new Map(data.subjects.map(s=>[s.CourseCode,periodLimits(s.Periods)]));
    let updated=0;
    for(const [i,row] of rows.entries()) {
        const [name,classes,labels,subject]=row;
        if(subject && labels) throw Error('Row '+(i+2)+' · Choose either elective groups or one subject.');
        const members=splitValues(classes).map(label=>{
            const ids=byName.get(label.toLowerCase());
            if(!ids) throw Error('Row '+(i+2)+' · Unknown group “'+label+'”.');
            if(ids.length>1) throw Error('Row '+(i+2)+' · Multiple groups named “'+label+'”. Give each group a unique name.');
            return ids[0];
        });
        const subjects=subject?[subject]:splitValues(labels).flatMap(label=>{
            const codes=electives.get(label.toLowerCase());
            if(!codes) throw Error('Row '+(i+2)+' · Unknown elective group “'+label+'”. Check Subjects → Elective Groups.');
            return codes;
        });
        if(new Set(subjects).size!==subjects.length) throw Error('Row '+(i+2)+' · List each elective group only once.');
        const key=name.toLowerCase();
        if(row.length!==header.length || !name || members.length<2 || !subjects.length)
            throw Error('Row '+(i+2)+' needs a name, two or more group names and an elective group name or subject code.');
        if(incoming.has(key)) throw Error('Use a single row for '+name+'.');
        const existing=current.get(key);
        // Preserve the stored order when a CSV simply reorders equivalent choices.
        if(existing && existing.subjects.length===subjects.length && subjects.every(c=>existing.subjects.includes(c)))
            subjects.splice(0,subjects.length,...existing.subjects);
        if(existing && assigned.has(existing.code) && (existing.members.join(';')!==members.join(';') ||
            existing.subjects.join(';')!==subjects.join(';')))
            throw Error('Unassign the merged lessons for '+name+' before changing its groups or subjects.');
        const first=groups.get(members[0]);
        const mode=first?.Mode;
        const grade=grades.get(first?.Programme??'');
        if(grade && subjects.some(c=>subjectGrades.get(c)?.length && !subjectGrades.get(c)?.includes(grade)))
            throw Error('Row '+(i+2)+' · Choose elective groups that apply to '+grade+'.');
        if(!mode || subjects.some(c=>!periods.get(c)?.get(mode)))
            throw Error('Check the group names and scheduled subjects for '+name+'.');
        if(existing) updated++;
        incoming.set(key,{name,members,subjects,...(subject?{subjectOnly:true as const}:{}),code:existing?.code??'merge-'+crypto.randomUUID()});
    }
    const merges=[...new Map([...current,...incoming]).values()];
    const issue=mergeIssues({...data,groupMerges:merges})[0];
    if(issue) throw Error(issue);
    return {merges,preview:[...incoming.values()],updated};
}
