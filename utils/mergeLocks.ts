import {mergeLessons,type SetupData,type GroupMerge} from './academicSetup2027';

// A parent merge ID may carry several independently staffed subjects.
export function allocationLocks(data:SetupData) {
    const names=new Map(data.teachers.map(t=>[t.Code,t.Name]));
    const locks=new Map<string,Map<string,string[]>>();
    for(const {Class,Subject,Teacher} of data.allocations) {
        const byClass=locks.get(Subject)??new Map<string,string[]>();
        const team=byClass.get(Class)??[];
        team.push(names.get(Teacher)||Teacher);
        byClass.set(Class,team);
        locks.set(Subject,byClass);
    }
    return locks;
}

export function checkLockedSets(before:GroupMerge,after:GroupMerge|undefined,locks:ReturnType<typeof allocationLocks>) {
    const next=new Map(after?mergeLessons(after).map(l=>[l.code,l]):[]);
    for(const lesson of mergeLessons(before)) for(const subject of lesson.subjects) {
        const team=locks.get(subject)?.get(lesson.code);
        if(!team) continue;
        const saved=next.get(lesson.code);
        if(!saved?.subjects.includes(subject) || saved.members.length!==lesson.members.length ||
            !lesson.members.every(id=>saved.members.includes(id)))
            return 'Unassign '+team.join(', ')+' from '+subject+' in Allocations before changing this set.';
    }
}
