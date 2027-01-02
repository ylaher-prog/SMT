import { mergeLessons, classElectives, electiveIssues, mergeIssues, periodLimits, splitValues,
    type ElectiveGroup, type SetupData } from './academicSetup2027';

// Expand the previous complete elective blocks before replacing their options.
// This also recognises merges saved before the name-based CSV was introduced.
export function planElectiveUpdate(data: SetupData, electiveGroups: ElectiveGroup[], editedIndex?: number,
    counts?: ReadonlyMap<string, number>) {
    const byName = new Map(electiveGroups.map(g => [g.name.trim().toLowerCase(), g]));
    const edited = editedIndex === undefined ? undefined : data.electiveGroups?.[editedIndex];
    const subjects = new Map(data.subjects.map(s => [s.CourseCode, s]));
    const groups = new Map(data.groups.map(g => [g.Code, g]));
    const programmes = new Map(data.programmes.map(p => [p.Code, p]));
    const changes: string[] = [];
    let allocations = data.allocations;
    const additions: {id:string; name:string; members:string[]; subject:string}[] = [];

    const groupMerges = data.groupMerges?.flatMap(merge => {
        const linked = classElectives(data, merge.subjects);
        if (!linked.size) return [merge];
        const codes = new Set(merge.subjects.filter(c => !linked.has(c)));
        for (const previous of new Set(linked.values())) {
            const next = previous === edited && editedIndex !== undefined
                ? electiveGroups[editedIndex] : byName.get(previous.name.trim().toLowerCase());
            for (const option of next?.options ?? []) codes.add(option.code);
        }
        const added = [...codes].filter(c => !merge.subjects.includes(c));
        const removed = merge.subjects.filter(c => !codes.has(c));
        if (!added.length && !removed.length) return [merge];
        const first = groups.get(merge.members[0]);
        const grade = programmes.get(first?.Programme ?? '')?.Grade;
        for (const code of added) {
            const row = subjects.get(code);
            const grades = splitValues(row?.Grades);
            if (!first || !row || (grade && grades.length && !grades.includes(grade)) ||
                !periodLimits(row.Periods).get(first.Mode))
                throw Error(merge.name+' · Check the grade and scheduled periods for '+code+'.');
            additions.push({id:merge.code, name:merge.name, members:merge.members, subject:code});
        }
        if (removed.length) {
            // Restore the teacher team to each original class when a lesson splits.
            for (const lesson of mergeLessons(merge)) {
                allocations = allocations.flatMap(a => a.Class === lesson.code && removed.includes(a.Subject)
                    ? lesson.members.map(Class => ({...a, Class})) : [a]);
            }
        }
        changes.push([merge.name, added.length && 'Merge '+added.join(', '),
            removed.length && 'Return '+removed.join(', ')+' to '+merge.members.length+' classes'].filter(Boolean).join(' · '));
        const next={...merge,subjects:[...codes],layouts:merge.layouts?.filter(l=>codes.has(l.subject))};
        return codes.size && mergeLessons(next).length ? [next] : [];
    });

    // Do this after all splits so a CSV can move a subject between blocks atomically.
    for (const {id, name, members, subject} of additions) {
        const assigned = allocations.filter(a => a.Subject === subject && members.includes(a.Class));
        if (!assigned.length) continue;
        const team = (member:string) => assigned.filter(a => a.Class === member).map(a => a.Teacher).sort();
        const teachers = team(members[0]);
        if (members.some(member => JSON.stringify(team(member)) !== JSON.stringify(teachers)))
            throw Error(name+' · '+subject+' has different or incomplete assignments. Assign the same teachers to every class or unassign this subject first.');
        allocations = allocations.filter(a => a.Subject !== subject || !members.includes(a.Class));
        allocations.push(...assigned.filter(a => a.Class === members[0]).map(a => ({...a, Class:id})));
    }
    if (allocations.length > 1000) throw Error('Splitting these lessons would exceed 1,000 allocations.');
    const updated = {...data, electiveGroups, groupMerges, allocations};
    const issue = electiveIssues(updated, counts)[0] ?? mergeIssues(updated)[0];
    if (issue) throw Error(issue);
    return {updated, changes};
}
