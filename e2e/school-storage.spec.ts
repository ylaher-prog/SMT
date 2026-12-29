import { test, expect } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { workspaceRequest } from '../worker/workspace';
import { schoolWorkspace } from '../worker/schoolWorkspace';

function workspace() {
    const db = new DatabaseSync(':memory:');
    const storage = {
        sql: {exec(query:string,...values:(number|string)[]) {
            const rows = db.prepare(query).all(...values);
            return {toArray:()=>rows};
        }},
        transactionSync<T>(fn:()=>T) {
            db.exec('BEGIN');
            try { const value=fn(); db.exec('COMMIT'); return value; }
            catch (error) { db.exec('ROLLBACK'); throw error; }
        },
    };
    return (query='', sections?:unknown) => workspaceRequest(storage as never,
        new Request('https://school.example/api/workspace'+query, sections ?
            {method:'PUT',body:JSON.stringify({sections})} : {}) as never);
}

test('administrator succession keeps the school workspace and separates academic setups', async () => {
    const store = new Map<string,string>();
    const tx={get:async (key:string)=>store.get(key),put:async(key:string,value:string)=>store.set(key,value)};
    const storage={transaction:(fn:(data:typeof tx)=>Promise<string>)=>fn(tx)};
    const route=(year:string,email:string)=>schoolWorkspace(storage as never,year,email);
    const first=await route('2027','first@example.org');
    expect(first).toBe(JSON.stringify(['personal-workspace','first@example.org','admin']));
    expect(await route('2027','next@example.org')).toBe(first);
    expect(await route('another','next@example.org')).not.toBe(first);
});

test('workspace conflict, partial save and isolated recovery preserve the original records',async()=>{
    const live=workspace();
    const original={allTeachers:{version:0,content:JSON.stringify(['a'.repeat(32767),'📚'])},
        allTaskBoards:{version:0,content:'[1]'}};
    expect((await live('',original)).status).toBe(200);
    const saved=await (await live()).json();
    expect((await live('',{allTaskBoards:{version:1,content:'[2]'}})).status).toBe(200);
    expect((await live('',{allTaskBoards:{version:1,content:'[3]'}})).status).toBe(409);
    expect((await live('',{unknown:{version:1,content:'[]'}})).status).toBe(400);
    const {days}=await (await live('?checkpoint=list')).json();
    expect(days).toHaveLength(1);
    const snapshot=await (await live('?checkpoint='+days[0])).json();
    expect(snapshot.sections).toEqual(saved.sections);
    const recovery=workspace();
    for(const value of Object.values(snapshot.sections) as {version:number}[]) value.version=0;
    expect((await recovery('',snapshot.sections)).status).toBe(200);
    expect(await (await recovery()).json()).toEqual(saved);
    expect((await (await live()).json()).sections.allTaskBoards.content).toBe('[2]');
});
