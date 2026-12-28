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
    data.groups.push({Code:'Z',Name:'Second class',Programme:'P',Mode:'Live',Learners:'30'});
    data.allocations.push({Class:'Z',Subject:'M',Teacher:'sh'});
    data.teachers[1].Phases = 'A;B';
    const db = new Map<string,unknown>();
    db.set(catalogueStorageKey,initialCatalogue);
    db.set(setupStorageKey(id),{...initialSetup2027,data});
    const tx = {delete:async(k:string)=>db.delete(k),get:async (k:string)=>db.get(k),put:async(k:string,v:unknown)=>{db.set(k,v);}};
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
        return Response.json({data:[{id:'test'},{id:'sh'}]});
    };
    try {
        const save = {changes:[{Class:'C',Subject:'M',Teacher:'teacher'}]};
        expect((await send('head','save',0,'tentative','A',save)).status).toBe(200);
        version++;
        expect((await send('head','send',1)).status).toBe(403);
        expect((await send('head','request',1)).status).toBe(403);
        expect((await send('head','generate',1)).status).toBe(200);
        const week = (await (await send('head')).json()).schedule;
        expect(week.times).toHaveLength(8);
        expect(new Set(week.times.slice(0,4)).size).toBe(4);
        db.set('phase-week:'+JSON.stringify([id,'B']), {busy:[['teacher',[18]],['other',[19]]]});
        const blocked = (await (await send('head')).json()).schedule.blocked;
        expect(blocked).toEqual([['teacher',[18]]]);
        const move = (revision:number,slot:number)=>send('head','move',revision,'tentative','A',{lesson:0,slot});
        expect((await move(2,week.times[1])).status).toBe(409);
        expect((await move(2,18)).status).toBe(409);
        expect((await move(2,20)).status).toBe(409);
        expect((await move(2,-1)).status).toBe(200);
        expect((await send('head','request',3)).status).toBe(403);
        expect((await move(3,17)).status).toBe(200);
        expect((await (await send('smt')).json()).schedule.times[0]).toBe(17);
        expect((await send('head','request',4)).status).toBe(200);
        expect((await send('head','approve',5)).status).toBe(403);
        expect((await send('head','save',5,'tentative','A',save)).status).toBe(403);
        expect((await send('smt','approve',4)).status).toBe(409);
        expect((await send('smt','return',5,'tentative','A',{note:'Check the group'})).status).toBe(200);
        expect((await send('head','send',6)).status).toBe(403);
        expect((await send('head','request',6)).status).toBe(200);
        expect((await send('smt','approve',7)).status).toBe(200);
        const record = db.get(setupStorageKey(id)) as {data:SetupData};
        record.data.teachers[1].Email = 'updated@example.org';
        expect((await send('head','send',8)).status).toBe(403);
        expect((await send('head','request',8)).status).toBe(200);
        expect((await send('smt','approve',9)).status).toBe(200);
        expect((await send('head','send',10)).status).toBe(200);
        expect((await send('head','startFinal',11)).status).toBe(200);
        expect((await send('head','send',12,'final')).status).toBe(403);
        expect((await send('head','request',12,'final')).status).toBe(200);
        expect((await send('smt','approve',13,'final')).status).toBe(200);
        expect((await send('head','send',14,'final')).status).toBe(200);
        expect((await send('head','send',15,'final')).status).toBe(403);
        expect((await send('head','move',15,'final','A',{lesson:0,slot:-1})).status).toBe(403);
        const messages = JSON.parse(batches[0]);
        const personal = messages.find((m:{to:string[]})=>m.to[0]==='updated@example.org');
        expect(personal.html).toContain('Monday 08:30');
        expect(personal.html).not.toContain('Second class');
        expect(messages.find((m:{to:string[]})=>m.to[0]==='sh@example.org').html).toContain('Second class');
        expect(batches[1]).toContain('Weekly timetable');
        expect(batches).toHaveLength(2);
        expect(personal).toMatchObject({to:['updated@example.org'],cc:['head@example.org','sh@example.org']});
        expect(batches[1]).toContain('Final allocations');
    } finally { globalThis.fetch = original; }
});

test('shared teachers, group limits, co-teaching and unscheduled modes', async () => {
    const {lessonsFor, timetable, reservations} = await import('../utils/phaseTimetable');
    const data = {
        ...initialSetup2027.data,
        groups:[{Code:'A',Mode:'Live'},{Code:'B',Mode:'Flipped'},{Code:'C',Mode:'Self-Paced'}],
        subjects:[{CourseCode:'X',Periods:'Live:2;Flipped:1'},{CourseCode:'Y',Periods:'Live:1'}],
        allocations:[
            {Class:'A',Subject:'X',Teacher:'one'}, {Class:'A',Subject:'X',Teacher:'two'},
            {Class:'A',Subject:'Y',Teacher:'three'}, {Class:'B',Subject:'X',Teacher:'two'},
            {Class:'C',Subject:'X',Teacher:'one'},
        ],
    };
    const lessons = lessonsFor(data);
    expect(lessons).toHaveLength(4);
    expect(lessons[0].teachers).toEqual(['one','two']);
    // Monday 10:30 is available on both grids, but the same teacher cannot occupy both.
    expect(timetable(lessons,[21,22,22,21],[]).conflicts).toEqual([2,3]);
    const otherPhase = reservations(lessons,[21,-1,-1,-1]);
    expect(timetable(lessons,[-1,-1,-1,21],otherPhase).conflicts).toEqual([3]);
    const result = timetable(lessons,[17,-1,-1,-1],otherPhase,true);
    expect(result.missing).toBe(0);
    expect(result.times[0]).toBe(17);
    expect(result.times[3]).not.toBe(21);
    expect(timetable(lessons,result.times,otherPhase).conflicts).toEqual([]);
    expect(timetable(lessons,[],[['two',lessons[3].choices]],true).missing).toBe(1);
});
