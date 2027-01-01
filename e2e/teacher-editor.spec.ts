import {test,expect} from '@playwright/test';
import {SeniorPhasePlan} from '../worker';
import {configuredSetupYear,emptySetup,initialSetup2027,setup2027Path,setupSavePayload,teachingOptions} from '../utils/academicSetup2027';
import {defaultSetupId,setupStorageKey} from '../utils/setupCatalogue';

test('a single teacher edit in a large setup uses a small versioned request',async()=>{
    const teachers=Array.from({length:900},(_,i)=>({Code:'T'+i,Name:'Teacher '+i,Position:'T',
        Email:'teacher'+i+'@example.org',Phases:'',Departments:'',TeachingSubjects:'',MaxPeriods:'',
        MaxLearners:'0-100',Gender:'',HeadDepartments:'',JoinDate:'',DateOfBirth:'',Programmes:''}));
    const data={...emptySetup,teachers,positions:[{Code:'T',Name:'Teacher'}]};
    const record={...initialSetup2027,data,version:4};
    const changed=teachers.slice();
    changed[5]={...teachers[5],Name:'Updated'};
    const body=JSON.stringify(setupSavePayload(record,{...data,teachers:changed},false));
    expect(JSON.stringify(data).length).toBeGreaterThan(192*1024);
    expect(body.length).toBeLessThan(1024);
    const db=new Map<string,unknown>([[setupStorageKey(defaultSetupId),record]]);
    const storage={get:(k:string)=>db.get(k),put:(k:string,v:unknown)=>db.set(k,v),
        transaction:(fn:(tx:unknown)=>unknown)=>fn(storage)};
    const plan=new SeniorPhasePlan({storage} as never,{} as never);
    const send=()=>plan.fetch(new Request('https://example.org'+setup2027Path,{method:'PUT',body}) as never);
    const res=await send();
    expect(res.status,res.ok?'':await res.text()).toBe(200);
    expect((await res.json()).data.teachers).toEqual(changed);
    expect((await send()).status).toBe(409);
});

test('subject choices intersect selected phases and departments',()=>{
    const data={...emptySetup,phases:[{Code:'IP',Programmes:'P'},{Code:'SP',Programmes:'Q'}],
        programmes:['P','Q'].map((Code,i)=>({Code,AcademicYear:configuredSetupYear(emptySetup),SubjectCodes:i?'AF7;AR7':'AF4;MA4'})),
        departments:[{Code:'AF',Subjects:'AF4;AF7'},{Code:'AR',Subjects:'AR7'},{Code:'MA',Subjects:'MA4'}]};
    expect(teachingOptions(data,{}).departments).toHaveLength(0);
    const ip=teachingOptions(data,{Phases:'IP',Departments:'AF'});
    expect(ip.departments.map(d=>d.Code)).toEqual(['AF','MA']);
    expect([...ip.subjects]).toEqual(['AF4']);
    expect([...teachingOptions(data,{Phases:'IP;SP',Departments:'AF'}).subjects]).toEqual(['AF4','AF7']);
});
