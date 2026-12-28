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
        const rules={...view.schedule.rules,days:[0,1,2,3]};
        expect((await send('head','configure',0,'tentative','A',{rules:{...rules,days:[]}})).status).toBe(400);
        expect((await send('head','configure',0,'tentative','A',{rules:{...rules,unavailable:[
            {teacher:'other',days:[0],start:'09:00',end:'10:00'},
        ]}})).status).toBe(400);
        expect((await send('teacher','configure',0,'tentative','A',{rules})).status).toBe(403);
        expect((await send('head','configure',0,'tentative','A',{rules})).status).toBe(200);
        const save = {changes:[{Class:'C',Subject:'M',Teacher:'teacher'}]};
        expect((await send('head','save',1,'tentative','A',save)).status).toBe(200);
        version++;
        expect((await send('head','send',2)).status).toBe(403);
        expect((await send('head','request',2)).status).toBe(403);
        expect((await send('head','generate',2)).status).toBe(200);
        const week = (await (await send('head')).json()).schedule;
        expect(week.rules.days).toEqual([0,1,2,3]);
        expect(week.times).toHaveLength(8);
        expect(new Set(week.times.slice(0,4)).size).toBe(4);
        db.set('phase-week:'+JSON.stringify([id,'B']), {busy:[['teacher',[18]],['other',[19]]]});
        const blocked = (await (await send('head')).json()).schedule.blocked;
        expect(blocked).toEqual([['teacher',[18]]]);
        const move = (revision:number,slot:number)=>send('head','move',revision,'tentative','A',{lesson:0,slot});
        expect((await move(3,week.times[1])).status).toBe(409);
        expect((await move(3,18)).status).toBe(409);
        expect((await move(3,20)).status).toBe(409);
        expect((await move(3,-1)).status).toBe(200);
        expect((await send('head','request',4)).status).toBe(403);
        expect((await move(4,17)).status).toBe(200);
        expect((await (await send('smt')).json()).schedule.times[0]).toBe(17);
        expect((await send('head','request',5)).status).toBe(200);
        expect((await send('head','configure',6,'tentative','A',{rules})).status).toBe(403);
        expect((await send('head','approve',6)).status).toBe(403);
        expect((await send('head','save',6,'tentative','A',save)).status).toBe(403);
        expect((await send('smt','approve',5)).status).toBe(409);
        expect((await send('smt','return',6,'tentative','A',{note:'Check the group'})).status).toBe(200);
        expect((await send('head','send',7)).status).toBe(403);
        expect((await send('head','request',7)).status).toBe(200);
        expect((await send('smt','approve',8)).status).toBe(200);
        const record = db.get(setupStorageKey(id)) as {data:SetupData};
        record.data.teachers[1].Email = 'updated@example.org';
        expect((await send('head','send',9)).status).toBe(403);
        expect((await send('head','request',9)).status).toBe(200);
        expect((await send('smt','approve',10)).status).toBe(200);
        expect((await send('head','send',11)).status).toBe(200);
        expect((await send('head','startFinal',12)).status).toBe(200);
        expect((await send('head','send',13,'final')).status).toBe(403);
        expect((await send('head','request',13,'final')).status).toBe(200);
        expect((await send('smt','approve',14,'final')).status).toBe(200);
        expect((await send('head','send',15,'final')).status).toBe(200);
        expect((await send('head','send',16,'final')).status).toBe(403);
        expect((await send('head','move',16,'final','A',{lesson:0,slot:-1})).status).toBe(403);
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

test('custom periods respect days, break overlaps, shared staff and co-teacher availability', async () => {
    const {choicesFor,encode,slotLabel,rulesProblem} = await import('../utils/phaseRules');
    const {blockedSlots,timetable} = await import('../utils/phaseTimetable');
    const rules = {
        days:[0,5],
        periods:[
            {days:[0,1,5],mode:'',start:'08:10',end:'08:55'},
            {days:[0,5],mode:'Live',start:'09:00',end:'09:45'},
        ],
        breaks:[{days:[0],start:'09:40',end:'10:15'}],
        unavailable:[{teacher:'second',days:[5],start:'08:54',end:'09:00'}],
    };
    expect(rulesProblem(rules,new Set(['first','second']))).toBe('');
    expect(rulesProblem(rules,new Set(['first']))).toContain('teacher');
    const choices=choicesFor('Live',rules);
    expect(choices.map(slotLabel)).toEqual(['Monday 08:10–08:55','Saturday 08:10–08:55','Saturday 09:00–09:45']);
    expect(choicesFor('Flipped',rules)).toHaveLength(2);
    const lessons=[{group:'G',subject:'X',teachers:['first','second'],choices,occurrence:1}];
    const blocked=blockedSlots(lessons,[['first',[17]]],rules);
    expect(timetable(lessons,[],blocked,true,true).times).toEqual([encode(5,540,585)]);
    expect(timetable(lessons,[choices[1]],blocked).conflicts).toEqual([0]);
    const overlap=[...lessons,{...lessons[0],choices:[16]}];
    expect(timetable(overlap,[choices[0],16],[]).conflicts).toEqual([1]);
});

test('optimisation frees a bottleneck without moving fixed lessons or introducing clashes', async ()=>{
    const {timetable}=await import('../utils/phaseTimetable');
    const lessons=[[16,17],[16,18],[16,18]].map((choices,i)=>({
        group:String(i),teachers:['shared'],subject:'M',choices,occurrence:1,
    }));
    const first=timetable(lessons,[],[],true);
    expect(first.missing).toBe(1);
    const repaired=timetable(lessons,first.times,[],true,true);
    expect(repaired.missing).toBe(0);
    expect(repaired.times[0]).toBe(17);
    expect(timetable(lessons,repaired.times,[]).conflicts).toEqual([]);
    const pinned=timetable(lessons,first.times,[],true,true,[0]);
    expect(pinned.times[0]).toBe(16);
    expect(pinned.missing).toBe(1);
});
