import { test, expect } from '@playwright/test';
import { teacherSession } from '../worker/teacherSession';

const origin = 'https://smt.ylaher.workers.dev';
const admin = 'admin@example.org';
const exchange = (source = origin) => new Request(origin+'/api/session', {
    method:'POST', headers:{Origin:source, 'X-SMT-Session':'test.only.token'}
});

test('Supabase alone identifies approved users and revocation is immediate', async () => {
    const original = globalThis.fetch;
    let approval: object = {email:admin,admin:true};
    globalThis.fetch = async (_,init) => {
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test.only.token');
        return Response.json(approval);
    };
    try {
        const api = new Request(origin+'/api/workspace',{headers:{'Cf-Access-Jwt-Assertion':'ignored'}});
        expect(await teacherSession(api,false,admin)).toMatchObject({status:401});
        expect(await teacherSession(exchange('https://other.example.org'),true,admin)).toMatchObject({status:403});
        const result = await teacherSession(exchange(),true,admin);
        if (!(result instanceof Response)) throw new Error('Missing session response');
        expect(await result.json()).toEqual({ok:true,admin:true});
        const cookie = result.headers.get('Set-Cookie')!;
        expect(cookie).toContain('HttpOnly; Secure; SameSite=Strict');
        api.headers.set('Cookie', cookie.split(';')[0]);
        expect(await teacherSession(api,false,admin)).toEqual({email:admin,isSuperAdmin:true});
        expect(await teacherSession(api,false)).toMatchObject({isSuperAdmin:false});
        approval = {email:'teacher@example.org',admin:false};
        expect(await teacherSession(api,false,admin)).toEqual({email:'teacher@example.org',isSuperAdmin:false});
        approval = {email:admin,admin:false};
        expect(await teacherSession(api,false,admin)).toMatchObject({isSuperAdmin:false});
        approval = {error:'revoked'};
        expect(await teacherSession(api,false,admin)).toMatchObject({status:403});
        globalThis.fetch = async () => { throw Error('offline') };
        expect(await teacherSession(api,false,admin)).toMatchObject({status:503});
        const logout = await teacherSession(new Request(origin+'/api/session',{method:'DELETE',headers:{Origin:origin}}),true,admin);
        expect(logout instanceof Response && logout.headers.get('set-cookie')).toContain('Max-Age=0');
    } finally { globalThis.fetch = original; }
});
