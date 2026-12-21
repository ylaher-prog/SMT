import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { DurableObjectNamespace, DurableObjectState, Fetcher, Request as WorkerRequest } from '@cloudflare/workers-types';
import { MOCK_ALLOCATIONS } from '../constants';
import { isSampleAllocation } from '../utils/allocationPlan';
import { seniorPlanGroupIds, sharedPlanPath, type SharedAllocationPlan } from '../utils/sharedAllocationPlan';
import type { TeacherAllocation } from '../types';
import { adminAssetsPath, sandboxSessionPath, type SandboxIdentity } from '../utils/sandboxAccess';

interface Env {
    ASSETS: Fetcher;
    SENIOR_PLAN: DurableObjectNamespace;
    ACCESS_ISSUER: string;
    ACCESS_AUDIENCE: string;
    SUPERADMIN_EMAIL?: string;
}

const jsonHeaders = { 'Cache-Control': 'no-store' };
const respond = (data: unknown, status = 200) => Response.json(data, { status, headers: jsonHeaders });
const maximumBodyBytes = 8192;
const seededAllocations = MOCK_ALLOCATIONS.filter(allocation => seniorPlanGroupIds.has(allocation.classGroupId));

let keyset: ReturnType<typeof createRemoteJWKSet> | undefined;
let keysetIssuer: string | undefined;

async function getIdentity(request: WorkerRequest, env: Env): Promise<SandboxIdentity | undefined> {
    const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!assertion || !env.ACCESS_ISSUER || !env.ACCESS_AUDIENCE) return;
    try {
        if (!keyset || keysetIssuer !== env.ACCESS_ISSUER) {
            keyset = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', env.ACCESS_ISSUER));
            keysetIssuer = env.ACCESS_ISSUER;
        }
        const { payload } = await jwtVerify(assertion, keyset, {
            issuer: env.ACCESS_ISSUER,
            audience: env.ACCESS_AUDIENCE,
            algorithms: ['RS256'],
            requiredClaims: ['exp', 'sub', 'email'],
        });
        if (typeof payload.email !== 'string' || !payload.email.trim()) return;
        const email = payload.email.trim().toLowerCase();
        return { email, isSuperAdmin: email === env.SUPERADMIN_EMAIL?.trim().toLowerCase() };
    } catch {
        return;
    }
}

function validAllocation(value: unknown): value is TeacherAllocation {
    return isSampleAllocation(value) &&
        seniorPlanGroupIds.has(value.classGroupId) &&
        (value.id === `alloc-${value.classGroupId}-${value.subjectId}` ||
            seededAllocations.some(allocation =>
                allocation.id === value.id && allocation.classGroupId === value.classGroupId && allocation.subjectId === value.subjectId));
}

interface SaveRequest {
    version: number;
    allocations: TeacherAllocation[];
}

function parseSaveRequest(raw: string): SaveRequest | undefined {
    try {
        const value = JSON.parse(raw) as Partial<SaveRequest> | null;
        if (!value || typeof value.version !== 'number' || !Number.isSafeInteger(value.version) ||
            value.version < 0 || !Array.isArray(value.allocations) || !value.allocations.every(validAllocation)) return;
        const slots = new Set(value.allocations.map(record => `${record.classGroupId}/${record.subjectId}`));
        if (slots.size !== value.allocations.length) return;

        return {
            version: value.version,
            allocations: value.allocations.map(({ id, classGroupId, subjectId, teacherId, role, tenantId }) =>
                ({ id, classGroupId, subjectId, teacherId, role, tenantId })),
        };
    } catch {
        return;
    }
}

const initialPlan: SharedAllocationPlan = { version: 0, savedAt: null, allocations: seededAllocations };
const storageKey = 'plan';

export class SeniorPhasePlan {
    constructor(private readonly state: DurableObjectState) {}

    async fetch(request: WorkerRequest): Promise<Response> {
        if (request.method === 'GET') {
            return respond(await this.state.storage.get<SharedAllocationPlan>(storageKey) ?? initialPlan);
        }

        const input = parseSaveRequest(await request.text());
        if (!input) return respond({ error: 'Use the built-in Senior Phase sample classes and teachers for the shared plan.' }, 400);
        const saved = await this.state.storage.transaction(async transaction => {
            const current = await transaction.get<SharedAllocationPlan>(storageKey) ?? initialPlan;
            if (input.version !== current.version) return null;

            const updated: SharedAllocationPlan = {
                version: current.version + 1,
                savedAt: new Date().toISOString(),
                allocations: input.allocations,
            };
            await transaction.put(storageKey, updated);
            return updated;
        });
        return saved ? respond(saved) : respond({ error: 'Someone saved a newer plan. Open the latest version before saving again.' }, 409);
    }
}

export default {
    async fetch(request: WorkerRequest, env: Env) {
        const url = new URL(request.url);
        const sessionRequest = url.pathname === sandboxSessionPath;
        const sharedPlanRequest = url.pathname === sharedPlanPath;
        const settingsAsset = url.pathname.startsWith(adminAssetsPath);
        if (!sessionRequest && !sharedPlanRequest && !settingsAsset) return env.ASSETS.fetch(request);

        const identity = await getIdentity(request, env);
        if (!identity) {
            return respond({ error: 'Sign in to SMT with Cloudflare Access.' }, 401);
        }

        if (settingsAsset) {
            if (!identity.isSuperAdmin) return respond({ error: 'Settings require Super Admin access.' }, 403);
            const asset = await env.ASSETS.fetch(request);
            const headers = new Headers(Object.fromEntries(asset.headers));
            headers.set('Cache-Control', 'private, no-store');
            return new Response(asset.body as unknown as BodyInit, { status: asset.status, headers });
        }

        if (sessionRequest) {
            if (request.method === 'GET') return respond(identity);
            return new Response(null, { status: 405, headers: { Allow: 'GET', ...jsonHeaders } });
        }

        if (request.method !== 'GET' && request.method !== 'PUT') {
            return new Response(null, { status: 405, headers: { Allow: 'GET, PUT', ...jsonHeaders } });
        }
        if (request.method === 'PUT' && !identity.isSuperAdmin) {
            return respond({ error: 'Only a Super Admin can save the shared plan.' }, 403);
        }
        const plan = env.SENIOR_PLAN.get(env.SENIOR_PLAN.idFromName('senior-phase-2026'));
        if (request.method === 'PUT') {
            if (request.headers.get('Origin') !== url.origin) {
                return respond({ error: 'Save the plan from the SMT sandbox.' }, 403);
            }
            if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') {
                return respond({ error: 'The plan must be submitted as JSON.' }, 415);
            }
            if (Number(request.headers.get('Content-Length')) > maximumBodyBytes) {
                return respond({ error: 'The plan is too large.' }, 413);
            }
            const body = await request.text();
            if (new TextEncoder().encode(body).length > maximumBodyBytes) {
                return respond({ error: 'The plan is too large.' }, 413);
            }
            return plan.fetch(request.url, { method: 'PUT', body });
        }

        return plan.fetch(request);
    },
};
