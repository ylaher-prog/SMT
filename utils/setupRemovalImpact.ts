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
