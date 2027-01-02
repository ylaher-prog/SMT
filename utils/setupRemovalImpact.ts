import { baseItemRemovalBlockers, gradeReferences, removeCurriculum, removeGrade, splitValues, type CollectionName, type SetupData, type SetupRow } from './academicSetup2027';

export function setupEntryRemoval(data: SetupData, collection: CollectionName, row: SetupRow, replacement?: string) {
    const label = row.Name || row.CourseSubjectName || row.ProgramName || row.CurriculumName || row.Grade || row.Mode || row.Year || row.Code;
    const removed = [label];
    const linked: string[] = [];
    let blocked = '';
    const count = (name: string, rows: SetupRow[], matches: (record: SetupRow) => boolean, effect = '') => {
        const total = rows.filter(matches).length;
        if (total) linked.push(`${name} (${total})${effect ? ` · ${effect}` : ''}`);
    };
    function blockLinked() {
        if (linked.length) blocked = 'Update the listed links before removing this entry.';
    }
    switch (collection) {
        case 'curricula':
            count('Programmes', data.programmes, item => item.Curriculum === row.CurriculumName, 'reassign first');
            count('Subjects', data.subjects, item => splitValues(item.Curricula).includes(row.CurriculumName), 'curriculum link removed');
            count('Phases', data.phases, item => splitValues(item.Curricula).includes(row.CurriculumName), 'curriculum link removed');
            count('Programme rules', (data.programmeRules ?? []).map(rule => ({ ID: rule.curriculumId })), rule => rule.ID === row.ID, 'removed');
            try { removeCurriculum(data, row.ID); }
            catch (error) { blocked = (error as Error).message; }
            break;
        case 'grades':
            linked.push(...gradeReferences(data, row.Grade).map(reference => `${reference}${replacement ? ` · move to ${replacement}` : ''}`));
            try { removeGrade(data, row.Grade, replacement); }
            catch (error) { blocked = (error as Error).message; }
            break;
        case 'modes':
        case 'years':
            linked.push(...baseItemRemovalBlockers(data, collection, [row]));
            blockLinked();
            break;
        case 'programmes':
            count('Class groups', data.groups, item => item.Programme === row.Code, 'reassign first');
            count('Phases', data.phases, item => splitValues(item.Programmes).includes(row.Code), 'reassign first');
            count('Teachers', data.teachers, item => splitValues(item.Programmes).includes(row.Code), 'reassign first');
            blockLinked();
            if (row.SubjectCodes) linked.push(`Subject links (${splitValues(row.SubjectCodes).length}) · removed with the programme`);
            break;
        case 'subjects':
            count('Programmes', data.programmes, item => splitValues(item.SubjectCodes).includes(row.CourseCode), 'unlink first');
            count('Groups', data.groups, item => splitValues(item.Subjects).includes(row.CourseCode), 'unlink first');
            count('Teachers', data.teachers, item => [item.TeachingSubjects, item.LeadSubjects].some(value => splitValues(value).includes(row.CourseCode)), 'unlink first');
            count('Allocations', data.allocations, item => item.Subject === row.CourseCode, 'reassign first');
            blockLinked();
            count('Subject departments', data.departments, item => splitValues(item.Subjects).includes(row.CourseCode), 'subject link removed');
            break;
        case 'departments':
            count('Teachers', data.teachers, item => splitValues(item.Departments).includes(row.Code), 'membership removed');
            count('Department head assignments', data.teachers, item => splitValues(item.HeadDepartments).includes(row.Code), 'assignment cleared');
            if (row.Subjects) linked.push(`Subject links (${splitValues(row.Subjects).length}) · removed with the department`);
            break;
        case 'groups':
            count('Allocations', data.allocations, item => item.Class === row.Code, 'reassign first');
            blockLinked();
            if (row.Programme) linked.push(`Programme ${row.Programme} · group link removed`);
            break;
        case 'positions':
            count('Teachers', data.teachers, item => item.Position === row.Code, 'reassign first');
            count('Reporting positions', data.positions, item => item.Manager === row.Code, 'reassign first');
            blockLinked();
            break;
        case 'phases':
            count('Teachers', data.teachers, item => splitValues(item.Phases).includes(row.Code), 'reassign first');
            blockLinked();
            if (row.Lead) linked.push(`Phase Head assignment · removed with the phase`);
            if (row.Programmes) linked.push(`Programme links (${splitValues(row.Programmes).length}) · removed with the phase`);
            break;
        case 'teachers':
            count('Allocations', data.allocations, item => item.Teacher === row.Code, 'reassign first');
            count('Phase Head assignments', data.phases, item => item.Lead === row.Code, 'reassign first');
            blockLinked();
            if (row.Departments || row.HeadDepartments) linked.push('Subject department memberships and head assignments · removed with the teacher');
            break;
    }
    return { label, removed, linked, blocked };
}

const subjectFields = {
    programmes: ['SubjectCodes'],
    groups: ['Subjects'],
    teachers: ['TeachingSubjects','LeadSubjects'],
    departments: ['Subjects'],
} as const;
const labels = {programmes:'Programmes',groups:'Groups',teachers:'Teachers',departments:'Subject departments'};
type LinkTable = keyof typeof subjectFields;

export function subjectLinks(data:SetupData, code:string|Set<string>) {
    const codes=typeof code==='string'?new Set([code]):code;
    return (Object.keys(subjectFields) as LinkTable[]).flatMap(table=>{
        const fields:readonly string[]=subjectFields[table];
        const records=data[table].flatMap((row,index)=>fields.some(field=>splitValues(row[field]).some(c=>codes.has(c)))
            ? [{row,id:table+'-'+index}] : []);
        return records.length ? [{table,label:labels[table],records,fields}] : [];
    });
}

export function subjectRemovalBlockers(data:SetupData,code:string) {
    const allocations=data.allocations.filter(a=>a.Subject===code);
    const merges=data.groupMerges?.filter(m=>m.subjects.includes(code))??[];
    const electives=data.electiveGroups?.filter(g=>g.options.some(o=>o.code===code))??[];
    return [
        ...(allocations.length ? ['Unassign in Allocations · '+allocations.length] : []),
        ...merges.map(m=>'Unlink in Merged Groups · '+m.name),
        ...electives.map(g=>'Unlink in Elective Groups · '+g.name),
    ];
}

export function unlinkSubject(data:SetupData,subject:SetupRow,ids:string[],remove:boolean) {
    return unlinkSubjects(data,[subject],ids,remove);
}

export function unlinkSubjects(data:SetupData, subjects:SetupRow[],ids:string[],remove:boolean) {
    const codes=new Set(subjects.map(s=>s.CourseCode));
    const rows=new Set(data.subjects);
    if(!codes.size || codes.size!==subjects.length || subjects.some(s=>!s.CourseCode || !rows.has(s)) ||
        data.subjects.filter(s=>codes.has(s.CourseCode)).length!==codes.size)
        throw Error('Check the subject codes and reopen the selection.');
    for(const code of codes) {
        const blockers=subjectRemovalBlockers(data,code);
        if(blockers.length) throw Error(blockers.join(' · '));
    }
    const next={...data};
    const selected=new Set(ids);
    const names=new Map(data.subjects.map(s=>[s.CourseCode,s.CourseSubjectName]));
    for(const {table,fields,records} of subjectLinks(data,codes)) {
        const targets=new Set(records.filter(r=>selected.delete(r.id)).map(r=>r.row));
        if(remove && targets.size!==records.length) throw Error('Review all links before removal.');
        if(!targets.size) continue;
        next[table]=data[table].map(row=>{
            if(!targets.has(row)) return row;
            const updated={...row};
            for(const field of fields) {
                const values=splitValues(row[field]);
                if(!values.some(c=>codes.has(c))) continue;
                const remaining=values.filter(value=>!codes.has(value));
                updated[field]=remaining.join(';');
                if(field==='SubjectCodes') updated.SubjectNames=remaining.map(c=>names.get(c)??c).join(';');
            }
            return updated;
        });
    }
    if(selected.size) throw Error('Links changed. Reopen this subject.');
    if(remove) next.subjects=data.subjects.filter(s=>!codes.has(s.CourseCode));
    return next;
}
