import {classElectives, mergeLessons, mergeIssues, teachingGroups, type SetupData} from './academicSetup2027';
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
