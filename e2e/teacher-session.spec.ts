import { test, expect } from '@playwright/test';
import { teacherSession } from '../worker/teacherSession';

const origin = 'https://smt.ylaher.workers.dev';
const user = { email:'admin@example.org', isSuperAdmin:true };
const exchange = () => new Request(origin+'/api/session', {
    method:'POST', headers:{Origin:origin, 'X-SMT-Session':'test.only.token'}
});

test('requires matching approvals on sign-in and rechecks revocation on API requests', async () => {
    const original = globalThis.fetch;
    let approval: object = {email:user.email,admin:true};
    globalThis.fetch = async () => Response.json(approval);
    try {
        const api = new Request(origin+'/api/workspace');
        expect((await teacherSession(api,{...user},false))?.status).toBe(401);
        const result = await teacherSession(exchange(),{...user},true);
        expect(result?.status).toBe(200);
        const cookie = result!.headers.get('Set-Cookie')!;
        expect(cookie).toContain('HttpOnly; Secure; SameSite=Strict');
        api.headers.set('Cookie', cookie.split(';')[0]);
        expect(await teacherSession(api,{...user},false)).toBeUndefined();
        expect((await teacherSession(exchange(),{...user,email:'other@example.org'},true))?.status).toBe(403);
        const staff = {...user,isSuperAdmin:false};
        await teacherSession(api,staff,false);
        expect(staff.isSuperAdmin).toBe(false);
        approval = {email:user.email,admin:false};
        const limited = {...user};
        await teacherSession(api,limited,false);
        expect(limited.isSuperAdmin).toBe(false);
        approval = {error:'revoked'};
        expect((await teacherSession(api,{...user},false))?.status).toBe(403);
    } finally { globalThis.fetch = original; }
});
