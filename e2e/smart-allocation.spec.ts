import {test,expect} from '@playwright/test';
import {academicAllocationModel,allocateProgrammes,allocationKey} from '../utils/allocation2027';
import {emptySetup,configuredSetupYear,type SetupData} from '../utils/academicSetup2027';

function fixture():SetupData {
    return {...emptySetup,phases:[{Code:'A',Programmes:'P'}],
        programmes:[{Code:'P',AcademicYear:configuredSetupYear(emptySetup),SubjectCodes:'M;S'}],
        subjects:['M','S'].map(CourseCode=>({CourseCode,Periods:'Live:3'})),
        departments:[{Code:'D',Subjects:'M;S'}],
        groups:['1','2','3'].map(Code=>({Code,Mode:'Live',Programme:'P',Learners:'60'})),
        teachers:['General','Specialist','Science'].map((Code,i)=>({Code,Name:Code,Phases:'A',Departments:'D',
            MaxPeriods:'Live:9',MaxLearners:'0-100',TeachingSubjects:['','M','S'][i]}))};
}
test('pending counts use maxima, prioritise explicit subjects and reserve earlier suggestions',()=>{
    const data=fixture();
    const model=academicAllocationModel(data);
    expect(model.slots[0].learnerCount).toBeUndefined();
    const plan=allocateProgrammes(data,model,new Set(data.groups.map(g=>allocationKey(g.Code,'M'))));
    expect(plan.additions.map(a=>a.Teacher)).toEqual(['Specialist','General']);
    expect(plan.overCapacity).toBe(1);
    expect(plan.usesMaxima).toBe(true);
    expect(plan.reasons.get(allocationKey('1','M'))).toContain('60/100');
});
test('preserves assignments and accounts for shared loads, leave and missing sizes',()=>{
    const data=fixture();
    data.allocations=[{Class:'1',Subject:'M',Teacher:'Specialist'}];
    data.teachers[0].Status='On leave';
    data.groups[2].Learners='';
    const model=academicAllocationModel(data,new Map([['1',10],['2',20]]));
    const visible=new Set(data.groups.map(g=>allocationKey(g.Code,'M')));
    const plan=allocateProgrammes(data,model,visible);
    expect(plan.additions).toEqual([{Class:'2',Subject:'M',Teacher:'Specialist'}]);
    expect(plan.missingCounts).toBe(1);
    expect(allocateProgrammes(data,model,visible,[['Specialist',{learners:10,periods:[['Live',9]],missing:false,estimated:false}]]).additions).toEqual([]);
});
