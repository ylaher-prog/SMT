import { publishedWeek } from '../worker/publishedWeek';
import {allocationKey} from '../utils/allocation2027';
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
    const editSubjects=(code:string,subjects:string[])=>send('head','teacherSubjects',0,'tentative','A',{teacherEdit:{code,subjects}});
    const initial=new Map(db);
    expect((await editSubjects('other',['M'])).status).toBe(403);
    expect((await editSubjects('teacher',['M'])).status).toBe(403);
    expect((await editSubjects('sh',['outside'])).status).toBe(403);
    for (const departments of [[], ['outside']]) {
        expect((await send('head','teacherSubjects',0,'tentative','A',{teacherEdit:{code:'head',subjects:['M'],departments}})).status).toBe(403);
    }
    expect((await editSubjects('sh',['M'])).status).toBe(200);
    expect((await (await send('head')).json()).setup.data.teachers[2].TeachingSubjects).toBe('M');
    db.clear();
    initial.forEach((value,key)=>db.set(key,value));
    const original = globalThis.fetch;
    const batches: string[] = [];
    globalThis.fetch = async (_,init) => {
        batches.push(String(init?.body));
        return Response.json({data:[{id:'test'},{id:'sh'}]});
    };
    try {
        const rules={...view.schedule.rules,days:[0,1,2,3]};
        const removed = data.allocations.pop()!;
        const incomplete = await (await send('head')).json();
        expect(incomplete.open).toBe(1);
        expect(incomplete.outstanding.open).toEqual([allocationKey('Z','M')]);
        expect((await send('head','configure',0,'tentative','A',{rules})).status).toBe(403);
        expect((await send('head','generate',0)).status).toBe(403);
        data.allocations.push(removed);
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
        const {suggestFix,lessonsFor}=await import('../utils/phaseTimetable');
        const gap = await (await send('head')).json();
        const fix = suggestFix(lessonsFor(gap.setup.data,gap.schedule.rules),gap.schedule,0);
        expect(fix).toHaveLength(1);
        const apply = (moves:number[][])=>send('head','fix',4,'tentative','A',{lesson:0,fix:moves});
        expect((await apply([[0,-1,18]])).status).toBe(409);
        const snapshot = new Map(db);
        const batch=(moves:number[][])=>send('head','fixAll',4,'tentative','A',{fix:moves});
        expect((await batch([[0,-1,18]])).status).toBe(409);
        expect((await batch(fix)).status).toBe(200);
        expect((await (await send('head')).json()).schedule.times).toEqual([fix[0][2],...gap.schedule.times.slice(1)]);
        expect((await batch(fix)).status).toBe(409);
        db.clear();
        snapshot.forEach((value,key)=>db.set(key,value));
        expect((await apply(fix)).status).toBe(200);
        expect((await (await send('head')).json()).schedule.times).toEqual([fix[0][2],...gap.schedule.times.slice(1)]);
        expect((await apply(fix)).status).toBe(409);
        // Resume the manual placement scenario at the same revision.
        db.clear();
        snapshot.forEach((value,key)=>db.set(key,value));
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
        const personalWeek = (day:string, email='updated@example.org') => publishedWeek(tx as never, data,
            {code:'teacher', name:'Test', phaseHead:false, setupId:id}, email, day);
        expect(await personalWeek('2027-03-31')).toEqual([]);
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
        const {publishedSetup}=await import('../worker/phaseChanges');
        const released = async (day:string)=> {
            const source = db.get(setupStorageKey(id)) as typeof initialSetup2027;
            const plan=await publishedSetup(tx as unknown as Parameters<typeof publishedSetup>[0],id,source,day);
            return plan.data.allocations.find(a=>a.Class==='C')?.Teacher;
        };
        const change={reason:'Maternity leave',original:'teacher',replacement:'head',start:'2027-04-01',end:'2027-06-30'};
        const start=(revision:number,details=change)=>send('head','startChange',revision,'final','A',{change:details});
        const edit=(action:string,revision:number,extra={})=>send('head',action,revision,'change','A',extra);
        expect((await start(16,{...change,replacement:'other'})).status).toBe(403);
        expect((await start(16,{...change,end:'2027-03-31'})).status).toBe(400);
        expect((await start(16)).status).toBe(200);
        expect(await released(change.start)).toBe('teacher');
        const proposed=await (await send('smt')).json();
        expect(proposed.stage).toBe('change');
        expect(proposed.recipients.sort()).toEqual(['head','teacher']);
        expect(proposed.setup.data.allocations.find(a=>a.Class==='C').Teacher).toBe('head');
        expect((await edit('send',17)).status).toBe(403);
        expect((await edit('move',17,{lesson:0,slot:19})).status).toBe(200);
        expect((await edit('request',18)).status).toBe(200);
        expect((await edit('approve',19)).status).toBe(403);
        expect((await edit('send',19)).status).toBe(403);
        expect((await send('smt','return',19,'change','A',{note:'Check cover'})).status).toBe(200);
        expect((await edit('send',20)).status).toBe(403);
        expect((await edit('request',20)).status).toBe(200);
        expect((await send('smt','approve',21,'change')).status).toBe(200);
        expect((await edit('move',22,{lesson:0,slot:16})).status).toBe(403);
        expect(await released(change.start)).toBe('teacher');
        expect((await edit('send',22)).status).toBe(200);
        expect((await edit('send',22)).status).toBe(409);
        expect(batches).toHaveLength(3);
        const notices=JSON.parse(batches[2]);
        expect(notices.map((m:{to:string[]})=>m.to[0]).sort()).toEqual(['head@example.org','updated@example.org']);
        expect(batches[2]).not.toContain('Maternity');
        expect(batches[2]).not.toContain('Second class');
        expect(batches[2]).toContain('Monday 09:30');
        expect(batches[2]).toContain('Removed');
        expect(batches[2]).toContain(change.end);
        expect(await personalWeek('2027-03-31', 'other@example.org')).toEqual([]);
        const published = await personalWeek('2027-03-31');
        expect(published.length).toBeGreaterThan(0);
        expect(published.every(row => row.group === 'Group' && row.subject === 'Maths')).toBe(true);
        expect(await personalWeek(change.start)).toEqual([]);
        expect(await personalWeek('2027-07-01')).toEqual(published);
        expect(await released('2027-03-31')).toBe('teacher');
        expect(await released(change.start)).toBe('head');
        expect(await released(change.end)).toBe('head');
        expect(await released('2027-07-01')).toBe('teacher');
        expect((await (await send('head')).json()).history).toHaveLength(1);
        expect((await start(23,{...change,reason:'Temporary replacement',start:'2027-08-01',end:'2027-08-10'})).status).toBe(200);
        expect((await edit('cancelChange',24)).status).toBe(200);
        expect((await start(25,{...change,reason:'Resignation',start:'2027-09-01',end:'2027-12-31'})).status).toBe(200);
        expect((await edit('request',26)).status).toBe(200);
        expect((await send('smt','approve',27,'change')).status).toBe(200);
        expect((await edit('send',28)).status).toBe(200);
        expect(await released('2027-12-31')).toBe('head');
        expect(await released('2027-07-01')).toBe('teacher');
        expect((await (await send('smt')).json()).history).toHaveLength(2);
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

test('targeted fixes prefer free periods and protect pinned and shared lessons', async ()=>{
    const {suggestFix}=await import('../utils/phaseTimetable');
    const {defaults}=await import('../utils/phaseRules');
    const lessons=[
        {group:'A',teachers:['T','U'],subject:'M',choices:[16,17],occurrence:1},
        {group:'A',teachers:['V'],subject:'S',choices:[16,18],occurrence:1},
        {group:'B',teachers:['U'],subject:'S',choices:[16,19],occurrence:1},
    ];
    const schedule={generated:true,rules:defaults,times:[-1,16,16],pinned:[],blocked:[]};
    expect(suggestFix(lessons,schedule,0)).toEqual([[0,-1,17]]);
    const shared={...schedule,blocked:[['U',[17]] as [string,number[]]]};
    expect(suggestFix(lessons,shared,0)).toEqual([[0,-1,16],[1,16,18],[2,16,19]]);
    expect(suggestFix(lessons,{...shared,pinned:[1]},0)).toEqual([]);
    expect(suggestFix(lessons,{...shared,blocked:[['U',[17,19]]]},0)).toEqual([]);
    expect(schedule.times).toEqual([-1,16,16]);
});

test('batch repairs share a working week and never move pinned lessons or double-book staff',async ()=>{
    const {suggestAllFixes,timetable}=await import('../utils/phaseTimetable');
    const {defaults}=await import('../utils/phaseRules');
    const lessons=[[16,17],[16],[17,18],[19,20],[19]].map((choices,i)=>({
        group:String(i),teachers:['shared'],subject:'M',choices,occurrence:1,
    }));
    const schedule={generated:true,rules:defaults,times:[16,-1,-1,19,-1],pinned:[3],blocked:[]};
    const moves=suggestAllFixes(lessons,schedule);
    expect(moves).toEqual([[0,16,17],[1,-1,16],[2,-1,18]]);
    const times=[...schedule.times];
    for(const [i,,to] of moves) times[i]=to;
    expect(timetable(lessons,times,[])).toEqual({times,missing:1,conflicts:[]});
    expect(suggestAllFixes(lessons,{...schedule,times})).toEqual([]);
    expect(schedule.times).toEqual([16,-1,-1,19,-1]);
});
