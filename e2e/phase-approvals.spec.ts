import { test, expect } from '@playwright/test';
import { phaseWorkflow } from '../worker/phaseApprovals';
import { catalogueStorageKey, initialCatalogue, setupStorageKey } from '../utils/setupCatalogue';
import { configuredSetupYear, initialSetup2027, type SetupData } from '../utils/academicSetup2027';

test('phase access, independent review and separate distribution gates', async () => {
    const id = initialCatalogue.activeId;
    const year = configuredSetupYear(initialSetup2027.data);
    const data: SetupData = {
        ...initialSetup2027.data,
        curricula:[{ID:'CUR',CurriculumName:'School'}], grades:[{Grade:'5'}], modes:[{Mode:'Live'}],
        programmes:[{Code:'P',ProgramName:'Grade 5',AcademicYear:year,Curriculum:'School',Grade:'5',SubjectCodes:'M'}],
        programmeRules:[{curriculumId:'CUR',grades:[{grade:'5',modes:['Live']}]}],
        subjects:[{CourseCode:'M',CourseSubjectName:'Maths',Curricula:'School',Grades:'5',Periods:'Live:4'}],
        departments:[{Code:'D',Name:'Maths',Subjects:'M'}],
        groups:[{Code:'C',Name:'Group',Programme:'P',Mode:'Live',Learners:'30'}],
        positions:[{Code:'PH',CanHeadPhase:'Yes'},{Code:'T'}],
        phases:[{Code:'A',Name:'Alpha',Lead:'head',Programmes:'P'}, {Code:'B',Name:'Beta',Lead:'other',Programmes:'Q'}],
        teachers:['head','teacher','sh','other'].map(Code=>({Code,Name:Code,Email:Code+'@example.org',
            Position:['head','other'].includes(Code)?'PH':'T',Phases:Code==='other'?'B':'A',Departments:'D',
            HeadDepartments:Code==='sh'?'D':'',MaxPeriods:'Live:8',MaxLearners:'0-100'})),
        allocations:[{Class:'C',Subject:'M',Teacher:'teacher'}],
    };
    const db = new Map<string,unknown>();
    db.set(catalogueStorageKey,initialCatalogue);
    db.set(setupStorageKey(id),{...initialSetup2027,data});
    const tx = {get:async (k:string)=>db.get(k),put:async(k:string,v:unknown)=>{db.set(k,v);}};
    const storage = {transaction:async (fn:(t:typeof tx)=>Promise<unknown>)=>fn(tx)};
    let version = 0;
    const send = async (who:string, action='', revision=0, stage='tentative', phase='A', extra={}) => {
        const request = new Request('https://example.org/?'+new URLSearchParams({id,phase}),{
            method:action?'PUT':'GET',headers:{'X-Smt-Email':who+'@example.org','X-Smt-Admin':who==='smt'?'1':'0'},
            body:action?JSON.stringify({action,stage,version,revision,...extra}):undefined,
        });
        return phaseWorkflow(storage as unknown as Parameters<typeof phaseWorkflow>[0],
            request as unknown as Parameters<typeof phaseWorkflow>[1], {RESEND_API_KEY:'mock',ALLOCATION_FROM:'sender@example.org'});
    };
    const view = await (await send('head')).json();
    expect(view.setup.data.teachers.map((t:{Code:string})=>t.Code)).toEqual(['head','teacher','sh']);
    expect((await send('head','',0,'tentative','B')).status).toBe(403);
    expect((await send('teacher')).status).toBe(403);
    expect((await send('head','save',0,'tentative','A',{changes:[{Class:'C',Subject:'M',Teacher:'other'}]})).status).toBe(403);
    const original = globalThis.fetch;
    const batches: string[] = [];
    globalThis.fetch = async (_,init) => {
        batches.push(String(init?.body));
        return Response.json({data:[{id:'test'}]});
    };
    try {
        const save = {changes:[{Class:'C',Subject:'M',Teacher:'teacher'}]};
        expect((await send('head','save',0,'tentative','A',save)).status).toBe(200);
        version++;
        expect((await send('head','send',1)).status).toBe(403);
        expect((await send('head','request',1)).status).toBe(200);
        expect((await send('head','approve',2)).status).toBe(403);
        expect((await send('head','save',2,'tentative','A',save)).status).toBe(403);
        expect((await send('smt','approve',1)).status).toBe(409);
        expect((await send('smt','return',2,'tentative','A',{note:'Check the group'})).status).toBe(200);
        expect((await send('head','send',3)).status).toBe(403);
        expect((await send('head','request',3)).status).toBe(200);
        expect((await send('smt','approve',4)).status).toBe(200);
        const record = db.get(setupStorageKey(id)) as {data:SetupData};
        record.data.teachers[1].Email = 'updated@example.org';
        expect((await send('head','send',5)).status).toBe(403);
        expect((await send('head','request',5)).status).toBe(200);
        expect((await send('smt','approve',6)).status).toBe(200);
        expect((await send('head','send',7)).status).toBe(200);
        expect((await send('head','startFinal',8)).status).toBe(200);
        expect((await send('head','send',9,'final')).status).toBe(403);
        expect((await send('head','request',9,'final')).status).toBe(200);
        expect((await send('smt','approve',10,'final')).status).toBe(200);
        expect((await send('head','send',11,'final')).status).toBe(200);
        expect((await send('head','send',12,'final')).status).toBe(403);
        expect(batches).toHaveLength(2);
        expect(JSON.parse(batches[0])[0]).toMatchObject({to:['updated@example.org'],cc:['head@example.org','sh@example.org']});
        expect(batches[1]).toContain('Final allocations');
    } finally { globalThis.fetch = original; }
});
