import {subjectLinks,unlinkSubjects} from "./setupRemovalImpact";
import {splitValues,classElectives, mergeLessons, mergeIssues, teachingGroups, type SetupData, type SetupRow} from './academicSetup2027';
import {planElectiveUpdate} from './electiveLinks';
import {allocationLearnerCounts} from './learnerProjections';

export function subjectRecordLinks(data:SetupData, code:string) {
    const classes=new Map(teachingGroups(data).map(g=>[g.Code,g.Name]));
    const teachers=new Map(data.teachers.map(t=>[t.Code,t.Name]));
    const subjects=new Map(data.subjects.map(s=>[s.CourseCode,s.CourseSubjectName]));
    const describe=(id:string)=>subjects.get(id)||id;
    const allocations=data.allocations.filter(a=>a.Subject===code).map(a=>({
        id:JSON.stringify(['allocation',a.Class,a.Teacher]),
        label:'Allocation · '+(classes.get(a.Class)||a.Class)+' · '+(teachers.get(a.Teacher)||a.Teacher)+' ('+a.Teacher+')',
        preview:()=>({
            details:['Unassign this teacher from this lesson only. Other teachers stay assigned.'],
            next:{...data,allocations:data.allocations.filter(row=>row!==a)},
        }),
    }));
    const merges=(data.groupMerges??[]).filter(m=>m.subjects.includes(code) &&
        (mergeLessons(m).some(l=>l.subjects.includes(code)) || !classElectives(data,m.subjects).has(code))).map(m=>({
        id:JSON.stringify(['merge',m.code]),
        label:'Merged group · '+m.name,
        preview:()=>{
            const lessons=mergeLessons(m).filter(l=>l.subjects.includes(code));
            if(lessons.some(l=>data.allocations.some(a=>a.Class===l.code && a.Subject===code)))
                throw Error('Unlink the teacher allocations for this merged subject first.');
            // Keep a complete paired block while making this subject separate in every class.
            const paired=classElectives(data,m.subjects).has(code);
            const layouts=m.layouts?.filter(l=>l.subject!==code)??[];
            if(paired) layouts.push({subject:code,sets:[]});
            const updated={...m,subjects:paired?m.subjects:m.subjects.filter(c=>c!==code),layouts};
            const keep=mergeLessons(updated).length>0;
            const next={...data,groupMerges:data.groupMerges!.flatMap(row=>row!==m?[row]:keep?[updated]:[])};
            const issue=mergeIssues(next)[0];
            if(issue) throw Error(issue);
            return {next,details:[
                ...lessons.map(l=>l.members.map(id=>classes.get(id)||id).join(' + ')),
                keep?'Return this subject to separate classes. Other merged subjects stay together.':'This removes the last merged lesson. The original classes are kept.',
            ]};
        },
    }));
    const electives=(data.electiveGroups??[]).filter(g=>g.options.some(o=>o.code===code)).map(g=>({
        id:JSON.stringify(['elective',g.name]),
        label:'Elective group · '+g.name,
        preview:()=>{
            const options=g.options.filter(o=>o.code!==code);
            const groups=data.electiveGroups!.flatMap(row=>row!==g?[row]:options.length>=2?[{...g,options}]:[]);
            const {updated,changes}=planElectiveUpdate(data,groups,undefined,allocationLearnerCounts(data));
            return {next:updated,details:[
                g.options.map(o=>describe(o.code)).join(' / '),
                options.length>=2?'The remaining subjects keep their splits.':'This dissolves the pairing. Both subjects stay in Subjects.',
                ...changes,
                ...(changes.length?['Teachers on split lessons return to the original classes.']:[]),
            ]};
        },
    }));
    return [...allocations,...merges,...electives];
}

// Generate the preview and the single save payload together. No intermediate edits.
export function planSubjectRemoval(data:SetupData, subject:SetupRow) {
    return planSubjectRemovals(data,[subject]);
}

export function planSubjectRemovals(data:SetupData, subjects:SetupRow[]) {
    const codes=new Set(subjects.map(s=>s.CourseCode));
    const selected=(code:string)=>codes.has(code);
    const retained=(code:string)=>!selected(code);
    const affected=(values:string[])=>[...new Set(values.filter(selected))].join(', ');
    const sections:{label:string;items:string[]}[]=[];
    const add=(label:string,items:string[])=>{if(items.length) sections.push({label,items});};
    if(subjects.length>1) add('Subjects · remove',subjects.map(s=>s.CourseSubjectName+' · '+s.CourseCode));
    const links=subjectLinks(data,codes);
    for(const link of links) add(link.label+' · unlink',link.records.map(({row})=>
        [row.ProgramName||row.Name,row.Code,affected(link.fields.flatMap(f=>splitValues(row[f])))].filter(Boolean).join(' · ')));

    const teachers=new Map(data.teachers.map(t=>[t.Code,t.Name]));
    const classes=new Map(teachingGroups(data).map(g=>[g.Code,g.Name]));
    const names=new Map(data.subjects.map(s=>[s.CourseCode,s.CourseSubjectName]));
    const describe=(a:SetupRow)=>[classes.get(a.Class)||a.Class,teachers.get(a.Teacher),a.Teacher].filter(Boolean).join(' · ');
    add('Allocations · remove',data.allocations.filter(a=>selected(a.Subject)).map(a=>a.Subject+' · '+describe(a)));

    const electives:string[]=[];
    const electiveGroups=(data.electiveGroups??[]).flatMap(group=>{
        const options=group.options.filter(o=>retained(o.code));
        if(options.length===group.options.length) return [group];
        const remaining=options.map(o=>names.get(o.code)||o.code).join(', ');
        electives.push(group.name+' · '+affected(group.options.map(o=>o.code))+' · '+(!options.length?'Remove group':options.length<2?'Dissolve pairing. Keep '+remaining:'Keep existing splits for '+remaining));
        return options.length<2?[]:[{...group,options}];
    });
    add('Elective groups',electives);

    // Detach standalone lessons first. The elective planner handles complete blocks,
    // including returning sibling assignments to the original classes when a pair ends.
    const groupMerges=data.groupMerges?.flatMap(m=>{
        if(!m.subjects.some(selected)) return [m];
        const paired=classElectives(data,m.subjects);
        const keep=(c:string)=>retained(c)||paired.has(c);
        if(m.subjects.every(keep)) return [m];
        const rest={...m,subjects:m.subjects.filter(keep),layouts:m.layouts?.filter(l=>keep(l.subject))};
        return mergeLessons(rest).length?[rest]:[];
    });
    const detached={...data,groupMerges,allocations:data.allocations.filter(a=>retained(a.Subject))};
    const updated=electives.length
        ? planElectiveUpdate(detached,electiveGroups,undefined,allocationLearnerCounts(data)).updated
        : detached;
    const remaining=new Map(updated.groupMerges?.map(m=>[m.code,m]));
    add('Merged groups',(data.groupMerges??[]).filter(m=>m.subjects.some(selected)).map(m=>{
        const kept=remaining.get(m.code);
        const returned=m.subjects.filter(c=>retained(c) && !kept?.subjects.includes(c));
        return [m.name,affected(m.subjects),kept?'Update merge':'Remove merge',m.members.map(id=>classes.get(id)||id).join(' + '),
            returned.length?'Return to separate classes · '+returned.map(c=>names.get(c)||c).join(', '):''].filter(Boolean).join(' · ');
    }));
    const before=new Set(data.allocations);
    add('Assignments restored to individual classes',updated.allocations.filter(a=>!before.has(a))
        .map(a=>(names.get(a.Subject)||a.Subject)+' · '+describe(a)));
    const next=unlinkSubjects(updated,subjects,links.flatMap(link=>link.records.map(r=>r.id)),true);
    const issue=mergeIssues(next)[0];
    if(issue) throw Error(issue);
    return {next,sections};
}
