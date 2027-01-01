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

test('repairs a stranded subject and fills both weekly limits without modifying existing assignments',()=>{
    const data=fixture();
    data.groups=['1','2','3','4'].map((Code,i)=>({Code,Mode:'Live',Programme:'P',Learners:'10',Subjects:i<2?'M':'S'}));
    data.subjects[1].Periods='Live:2';
    data.teachers=['A','B'].map((Code,i)=>({Code,Name:Code,Phases:'A',Departments:'D',
        TeachingSubjects:'M;S',MaxPeriods:i?'Live:4':'Live:6'}));
    const model=academicAllocationModel(data);
    const plan=allocateProgrammes(data,model,new Set(model.slots.map(s=>s.key)));
    expect(plan.blockers).toEqual([]);
    expect(plan.additions).toHaveLength(4);
    expect(plan.coveredPeriods).toBe(10);
    expect(plan.full).toBe(2);
    expect(data.allocations).toEqual([]);
});
test('keeps specialist available when another teacher can cover the flexible opening',()=>{
    const data=fixture();
    data.groups=[{Code:'1',Mode:'Live',Programme:'P',Learners:'10'}];
    data.teachers=[
        {Code:'A',Name:'A',Phases:'A',Departments:'D',TeachingSubjects:'M;S',MaxPeriods:'Live:3'},
        {Code:'B',Name:'B',Phases:'A',Departments:'D',TeachingSubjects:'M',MaxPeriods:'Live:3'},
        {Code:'C',Name:'C',Phases:'A',Departments:'D',TeachingSubjects:'S',MaxPeriods:'Live:1'}];
    const model=academicAllocationModel(data);
    const plan=allocateProgrammes(data,model,new Set(model.slots.map(s=>s.key)));
    expect(plan.additions.find(a=>a.Subject==='S')?.Teacher).toBe('A');
    expect(plan.additions.find(a=>a.Subject==='M')?.Teacher).toBe('B');
});

test('Self-Paced is opt-in for learner allocations and never books a timetable slot',async()=>{
    const {lessonsFor}=await import('../utils/phaseTimetable');
    const {applyAcademicAllocations}=await import('../utils/allocation2027');
    const data=fixture();
    data.groups=[{Code:'1',Mode:'Self-Paced',Programme:'P',Learners:'35'}];
    expect(academicAllocationModel(data).slots).toEqual([]);
    data.subjects[0].Periods+=';Self-Paced:0';
    const counts=new Map([['1',30]]);
    const model=academicAllocationModel(data,counts);
    expect(model.slots.map(s=>s.subject.CourseCode)).toEqual(['M']);
    const plan=allocateProgrammes(data,model,new Set(model.slots.map(s=>s.key)));
    expect(plan.additions).toEqual([{Class:'1',Subject:'M',Teacher:'Specialist'}]);
    const assigned=applyAcademicAllocations(data,plan.additions);
    expect(lessonsFor(assigned)).toEqual([]);
    const teacher=academicAllocationModel(assigned,counts).teachers.get('Specialist')!;
    expect(teacher.learners).toBe(30);
    expect(teacher.byMode.get('Self-Paced')).toBe(0);
    data.subjects[0].Periods='Live:3';
    expect(academicAllocationModel(assigned).slots[0].eligible).toEqual([]);
    const removed=applyAcademicAllocations(assigned,[{Class:'1',Subject:'M',Teacher:''}]);
    expect(academicAllocationModel(removed).slots).toEqual([]);
});
