import { projectUrl, publishableKey } from '../utils/smtProject';
import type { SandboxIdentity } from '../utils/sandboxAccess';

const cookieName = '__Host-smt-session';
const cookie = (value: string, seconds: number) =>
    cookieName + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + seconds;

function response(body: unknown, status: number, session?: string) {
    const headers = new Headers({'Cache-Control':'no-store'});
    if (session !== undefined) headers.set('Set-Cookie', cookie(session, session ? 3600 : 0));
    return Response.json(body, {status, headers});
}

// Recheck the Supabase user and current approval for every protected request.
export async function teacherSession(request: Pick<Request,'method'|'url'|'headers'>, sessionRoute: boolean, adminEmail?: string): Promise<Response | SandboxIdentity> {
    const exchange = sessionRoute && request.method === 'POST';
    const logout = sessionRoute && request.method === 'DELETE';
    if ((exchange || logout) && request.headers.get('Origin') !== new URL(request.url).origin) {
        return response({error:'Invalid sign-in origin.'},403);
    }
    if (logout) return response({ok:true},200,'');
    const token = exchange ? request.headers.get('X-SMT-Session') :
        request.headers.get('Cookie')?.split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.slice(cookieName.length+1);
    if (!token || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return response({error:'Sign in to SMT.'},401);
    try {
        const result = await fetch(projectUrl + '/functions/v1/teacher-access', {
            method:'POST', redirect:'error',
            headers:{apikey:publishableKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},
            body:JSON.stringify({action:'identity'})
        });
        if (!result.ok) return response({error:'Unable to check teacher approval.'},503);
        const profile = await result.json() as {email?:string, admin?:boolean};
        const email = typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '';
        if (!email || !email.includes('@') || typeof profile.admin !== 'boolean') {
            return response({error:'An approved SMT account is required.'},403);
        }
        // Preserve the existing administrator allowlist independently of login.
        const isSuperAdmin = profile.admin && email === adminEmail?.trim().toLowerCase();
        if (exchange) return response({ok:true,admin:isSuperAdmin},200,token);
        return {email, isSuperAdmin};
    } catch {
        return response({error:'Unable to check teacher approval.'},503);
    }
}
