import { test, expect } from '@playwright/test';
import { academicArchive } from '../worker/academicArchive';
import { defaultSetupId, setupStorageKey } from '../utils/setupCatalogue';

test('academic archive spans pages and excludes unrelated setups and identities', async () => {
    const id = defaultSetupId;
    const rows = new Map<string, unknown>([
        [setupStorageKey(id),{version:9,data:{teachers:[]}}],
        ['desk:'+JSON.stringify(id)+':staff:1',{kind:'leave'}],
        ['desk:'+JSON.stringify(id+'2')+':staff:1',{title:'private'}],
        ['learner-grants', ['private']],
        ['phase-review:["2028","X"]', {note:'private'}],
        ['school-workspace:["tenant-1","2027"]', 'private'],
    ]);
    for(let i=0;i<10;i++) rows.set('phase-review:'+JSON.stringify([id,String(i)])+':final',{index:i});
    const tx = {
        get: async (key:string) => rows.get(key),
        list: async ({prefix,limit,startAfter=''}:{prefix:string;limit:number;startAfter?:string}) =>
            new Map([...rows].filter(([key]) => key.startsWith(prefix) && key > startAfter).slice(0,limit)),
    };
    const storage = {transaction:(fn:(value:typeof tx)=>Promise<Response>)=>fn(tx)};
    const result = await academicArchive(storage as never,id);
    expect(result.headers.get('Cache-Control')).toContain('no-store');
    const archive = await result.json();
    expect(archive.record.version).toBe(9);
    expect(archive.entries).toHaveLength(11);
    expect(archive.entries.map(([,value]: [string,unknown]) => value)).toContainEqual({kind:'leave'});
    expect(JSON.stringify(archive)).not.toContain('private');
    expect((await academicArchive(storage as never,'unknown')).status).toBe(404);
});
