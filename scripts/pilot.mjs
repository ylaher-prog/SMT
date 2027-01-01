import { pilotBrowser } from './pilot-browser.mjs';
// Run the actual Worker and SQLite Durable Objects locally. Block outbound traffic
// except for a synthetic approval service, with no credentials or delivery provider.
import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
const bundle = await build({ entryPoints:[config.main], bundle:true, format:'esm', write:false, logLevel:'error' });
const storage = mkdtempSync(join(tmpdir(),'smt-pilot-'));
const users = new Set(['admin','teacher','lead','other','visitor']);
let queued = {id:crypto.randomUUID(),code:'TS',name:'Test Staff',email:'test@example.org'};
const outcomes=[];
const options = convertV4MiniflareOptions({
    modules:true, script:bundle.outputFiles[0].text,
    compatibilityDate:config.compatibility_date, compatibilityFlags:config.compatibility_flags,
    durableObjects:{SENIOR_PLAN:{className:'SeniorPhasePlan',useSQLite:true}},
    bindings:{SUPERADMIN_EMAIL:'admin@example.org'},
    outboundService:async req => {
        if (new URL(req.url).pathname === '/rest/v1/sandbox_teacher_import') {
            assert.equal(req.headers.get('authorization'),'Bearer pilot.admin.fixture');
            if(req.method==='PATCH') outcomes.push((await req.json()).outcome);
            return Response.json([queued]);
        }
        if (new URL(req.url).pathname !== '/functions/v1/teacher-access') return new Response(null,{status:503});
        const name = req.headers.get('authorization')?.split('.')[1];
        return Response.json(users.has(name) ? {email:name+'@example.org',admin:name==='admin'} : {error:'revoked'});
    },
});
options.resourcePersistencePath = storage;
let runtime = new Miniflare(options);
const origin = 'https://pilot.example.org';
const session = '/api/session';
const setup = '/api/academic-setup/2027';
const workspace = '/api/workspace';
const cookies = new Map();
async function call(user,path,status=200,body,method=body?'PUT':'GET') {
    const headers = {Origin:origin,'Content-Type':'application/json'};
    if (cookies.has(user)) headers.Cookie = cookies.get(user);
    if (method==='POST') headers['X-SMT-Session']='pilot.'+user+'.fixture';
    const response = await runtime.dispatchFetch(origin+path,{headers,method,body:JSON.stringify(body)});
    const result = await response.json();
    assert.equal(response.status,status,user+' '+method+' '+path+' '+JSON.stringify(result).slice(0,140));
    if (method==='POST') cookies.set(user,response.headers.get('set-cookie').split(';')[0]);
    if (method==='DELETE') {
        assert.match(response.headers.get('set-cookie'),/Max-Age=0/);
        cookies.delete(user);
    }
    return result;
}
const data = {
    years:[], curricula:[], grades:[], modes:[], programmes:[], subjects:[], groups:[], departments:[], allocations:[],
    positions:[{Code:'PH',Name:'Head',CanHeadPhase:'Yes'},{Code:'T',Name:'Teacher'}],
    phases:[{Code:'A',Name:'Alpha',Lead:'lead'},{Code:'B',Name:'Beta',Lead:'other'}],
    teachers:['teacher','lead','other'].map(Code=>({Code,Name:Code,Email:Code+'@example.org',
        Position:Code==='teacher'?'T':'PH',Phases:Code==='other'?'B':'A',Status:'Permanent'})),
};
try {
    await call('guest',session,401);
    for (const user of users) await call(user,session,200,undefined,'POST');
    assert.equal((await call('admin',session)).isSuperAdmin,true);
    await call('admin',setup,200,{version:0,data,complete:false});
    await call('visitor',session,403);
    const desk='/api/staff-desk';
    const write=(user,action,status=200)=>call(user,desk,status,{setup:'2027',account:user+'@example.org',action});
    await call('visitor',desk,403);
    await call('guest',desk,401);
    const leave={kind:'leave',title:'Annual',start:'2027-05-02',end:'2027-05-03'};
    const request=(await write('teacher',leave)).items[0];
    await write('teacher',leave,409);
    await write('teacher',{...leave,end:'2027-04-01'},400);
    const decision={kind:'update',id:request.id,status:'Approved'};
    await write('teacher',decision,403);
    await write('lead',decision,404);
    await write('admin',decision);
    assert.equal((await call('teacher',desk)).items[0].status,'Approved');
    const assignment={kind:'task',email:'teacher@example.org',code:'teacher',title:'Review lessons'};
    await write('lead',assignment,403);
    await write('admin',{...assignment,code:'other'},403);
    const task=(await write('admin',assignment)).items.find(i=>i.kind==='task');
    await write('other',{kind:'update',id:task.id,status:'Done'},404);
    await write('teacher',{kind:'update',id:task.id,status:'Done'});
    assert.equal((await call('admin',desk)).items.find(i=>i.id===task.id).status,'Done');
    await write('admin',{...assignment,kind:'notice',title:'Welcome'});
    assert.deepEqual((await call('other',desk)).items,[]);
    assert.deepEqual((await call('teacher',desk)).recipients,[]);
    console.log('Passed: private leave decisions, task assignment, notices and teacher isolation');
    assert.equal((await call('teacher',session)).staff.phaseHead,false);
    assert.equal((await call('lead',session)).staff.phaseHead,true);
    await call('teacher',workspace,403);
    await call('lead',setup+'?view=archive',403);
    const phase = setup+'?view=phase-workflow&id=2027&phase=A';
    await call('other',phase,403);
    await call('teacher',phase,403);
    const view = await call('lead',phase);
    assert.deepEqual(view.phases.map(p=>p.code),['A']);
    const archive = await call('admin',setup+'?view=archive');
    assert.equal(archive.record.data.teachers.length,3);
    const archivedDesk = archive.entries.filter(([key])=>key.startsWith('desk:')).map(([,item])=>item);
    const byId = (a,b)=>a.id.localeCompare(b.id);
    assert.deepEqual(archivedDesk.sort(byId),(await call('admin',desk)).items.sort(byId));
    await call('teacher',setup+'?view=archive',403);
    console.log('Passed: approved sessions, school roster, two phase heads, teacher and administrator isolation');
    const save = (version,value) => ({sections:{allTaskBoards:{version,content:JSON.stringify([value])}}});
    await call('admin',workspace,200,save(0,'initial'));
    const writes = await Promise.all(['one','two'].map(value => runtime.dispatchFetch(origin+workspace,{
        method:'PUT',headers:{Origin:origin,Cookie:cookies.get('admin'),'Content-Type':'application/json'},
        body:JSON.stringify(save(1,value)),
    })));
    assert.deepEqual(writes.map(r=>r.status).sort(),[200,409]);
    await Promise.all(writes.map(r=>r.text()));
    const saved = await call('admin',workspace);
    assert.equal(saved.sections.allTaskBoards.version,2);
    const {days} = await call('admin',workspace+'?checkpoint=list');
    assert.equal(days.length,1);
    assert.equal((await call('admin',workspace+'?checkpoint='+days[0])).sections.allTaskBoards.content,'["initial"]');
    await runtime.dispose();
    runtime = new Miniflare(options);
    assert.deepEqual(await call('admin',workspace),saved);
    console.log('Passed: concurrent edits, stale-write rejection, daily checkpoint and persistence across restart');
    const start = performance.now();
    await Promise.all(Array.from({length:20},()=>call('teacher',session)));
    console.log('20 concurrent local staff session reads completed in',Math.round(performance.now()-start),'ms');
    await pilotBrowser(runtime,origin);

    // A different storage root proves that the exported records can be reloaded
    // without any dependence on the old database or browser cache.
    await runtime.dispose();
    runtime = new Miniflare({...options,resourcePersistencePath:mkdtempSync(join(tmpdir(),'smt-recovery-'))});
    cookies.clear();
    for (const user of users) await call(user,session,200,undefined,'POST');
    assert.deepEqual((await call('admin',workspace)).sections,{});
    await call('teacher',session,403);
    assert.equal(saved.setupId,archive.setup.id);
    await call('admin',setup,200,{data:archive.record.data,version:0,complete:false});
    const sections = Object.fromEntries(Object.entries(saved.sections).map(([key,section])=>
        [key,{version:0,content:section.content}]));
    await call('admin',workspace,200,{sections});
    const recovered = await call('admin',workspace);
    for (const [key,section] of Object.entries(saved.sections)) {
        assert.equal(recovered.sections[key].content,section.content);
    }
    const restored = await call('admin',setup+'?view=archive');
    assert.deepEqual(restored.record.data,archive.record.data);
    assert.deepEqual((await call('lead',phase)).phases,view.phases);
    await call('other',phase,403);
    await call('teacher',workspace,403);
    assert.equal((await call('teacher',session)).staff.code,'teacher');
    console.log('Passed: fresh-store roster, phase permissions and workspace recovery');
    // Local Worker only. Exercise the sandbox-only path using synthetic auth and storage.
    const exchange = async role=>{
        const host='https://smt.ylaher.workers.dev';
        const result=await runtime.dispatchFetch(host+session,{method:'POST',headers:{Origin:host,'X-SMT-Session':'pilot.'+role+'.fixture'}});
        assert.equal(result.status,200);
        await result.text();
    };
    await exchange('teacher');
    assert.equal(outcomes.length,0);
    await exchange('admin');
    await exchange('admin');
    queued={...queued,id:crypto.randomUUID(),email:'elsewhere@example.org'};
    await exchange('admin');
    assert.deepEqual(outcomes,['saved','saved','conflict']);
    const active = await call('admin',setup+'?view=active');
    assert.deepEqual(active.data.teachers.filter(t=>t.Code==='TS').map(t=>t.Email),['test@example.org']);
    await call('lead',setup+'?view=active',403);
    console.log('Passed: admin-only roster import, retry, duplicate protection and private staff emails');
    users.delete('teacher');
    await call('teacher',desk,403);
    await call('teacher',session,403);
    await call('admin',session,200,undefined,'DELETE');
    await call('admin',workspace,401);
    console.log('Passed: approval revocation and logout');
} finally {
    await runtime.dispose();
}

// Local dispatch only. Verify the exact hostname and owner gates with synthetic sessions.
const owner='ylaher@qurtubaonline.co.za', aa='yl@qurtubaonline.co.za';
const sandbox='https://smt.ylaher.workers.dev';
const testRuntime=new Miniflare(convertV4MiniflareOptions({
    modules:true,script:bundle.outputFiles[0].text,compatibilityDate:config.compatibility_date,
    compatibilityFlags:config.compatibility_flags,bindings:{SUPERADMIN_EMAIL:owner},
    durableObjects:{SENIOR_PLAN:{className:'SeniorPhasePlan',useSQLite:true}},
    outboundService:async req=>{
        const admin=req.headers.get('authorization')==='Bearer pilot.owner.fixture';
        return Response.json({admin,email:admin?owner:aa});
    }
}));
try {
    const desk='/api/staff-desk';
    const request=(email,body,host=sandbox,path=desk)=>testRuntime.dispatchFetch(host+path,{
        method:body?'PUT':'GET',body:JSON.stringify(body),
        headers:{Origin:host,'Content-Type':'application/json',Cookie:'__Host-smt-session=pilot.'+(email===owner?'owner':'aa')+'.fixture'}
    });
    const roster={...data,teachers:[...data.teachers,{...data.teachers[0],Code:'AA',Email:aa,Name:'Aisha Ahmed'}]};
    assert.equal((await request(owner,{version:0,data:roster,complete:false},sandbox,setup)).status,200);
    const run=account=>({account,setup:'2027',action:{kind:'test-aisha'}});
    assert.equal((await (await request(aa)).json()).canTestAisha,false);
    assert.equal((await request(aa,run(aa))).status,403);
    assert.equal((await request(owner,run(owner),'https://smt-production.ylaher.workers.dev')).status,403);
    const results=await Promise.all([request(owner,run(owner)),request(owner,run(owner))]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    const view=await (await request(owner)).json();
    assert.equal(view.canTestAisha,true);
    const {items}=await (await request(aa)).json();
    assert.deepEqual(items.map(i=>i.status).sort(),['Open','Pending','Unread']);
    assert.ok(items.every(i=>i.sandboxTest && i.email===aa && i.code==='AA'));
    console.log('Passed: Aisha test owner and host checks, concurrent runs and teacher inbox');
} finally {
    await testRuntime.dispose();
}
