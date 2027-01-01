import {deskPath} from '../utils/staffDesk';
import {staffDesk} from './staffDesk';
import {runImport,saveTeacher} from './teacherImport';
import { academicArchive } from "./academicArchive";
import { publishedWeek } from './publishedWeek';
import { schoolWorkspace } from './schoolWorkspace';
import { teacherSession } from './teacherSession';
import { resolveStaff } from './staffAccess';
import type { StaffAccess } from '../utils/sandboxAccess';
import { publishedSetup } from './phaseChanges';
import { phaseWorkflow, phaseData, ledPhases, type MailConfig } from './phaseApprovals';
import { applyGrowthSchema, saveProjectionSchema } from '../utils/learnerProjectionSchema';
import { allocationLearnerCounts, applyLearnerGrowth, updateLearnerProjection } from '../utils/learnerProjections';
import { academicAllocationSave, applyAcademicAllocations } from '../utils/allocation2027';
import { academicYearForSetup, catalogueChangeSchema, catalogueStorageKey, changeCatalogue, createSetupRecord, defaultSetupId, initialCatalogue, setupStorageKey as catalogueSetupKey, sharedActiveSetup, setupDeletionImpact, type SetupCatalogue } from '../utils/setupCatalogue';
import type { DurableObjectNamespace, DurableObjectState, Fetcher, Request as WorkerRequest } from '@cloudflare/workers-types';
import { z } from 'zod';
import { MOCK_ALLOCATIONS, MOCK_TEACHERS, MOCK_TENANTS } from '../constants';
import { seniorPlanScope, sharedPlanPath, type SharedAllocationPlan } from '../utils/sharedAllocationPlan';
import { AllocationRole, type TeacherAllocation } from '../types';
import {
    academicSetupPath, academicSetupSaveSchema, findSetupProblem, initialAcademicSetup, seniorGroups,
    type AcademicSetup, type SavedAcademicSetup,
} from '../utils/academicSetup';
import { adminAssetsPath, sandboxSessionPath, type SandboxIdentity } from '../utils/sandboxAccess';

import { electiveIssues, manualSplit, checkSetup, initialSetup2027, normalizeAcademicSetup, setup2027Path, setup2027Save, synchronizeProgrammes, type Setup2027 } from '../utils/academicSetup2027';

import { academicColourChange, academicColourKey, academicColoursPath, type AcademicPalette } from '../utils/academicColours';

import { learnerAnalyticsAccessPath, learnerAnalyticsAdminPage, learnerAnalyticsAssets, learnerAnalyticsPage, learnerAnalyticsPath } from '../utils/learnerAnalytics';
import { LearnerAnalyticsService } from './learnerAnalytics';
import { cloudWorkspaceLimit, workspaceCloudPath } from '../utils/workspaceCloud';
import { workspaceRequest } from './workspace';

interface Env extends MailConfig {
    RELEASE_SHA?: string;
    AI?: { run(model: string, input: unknown): Promise<{ response?: string }> };
    ASSETS: Fetcher;
    SENIOR_PLAN: DurableObjectNamespace;
    SUPERADMIN_EMAIL?: string;
    LEARNER_ANALYTICS_GOOGLE_SERVICE_ACCOUNT?: string;
}

const jsonHeaders = { 'Cache-Control': 'no-store' };
const respond = (data: unknown, status = 200) => Response.json(data, { status, headers: jsonHeaders });
const maximumBodyBytes = 192 * 1024;
const sampleTeacherIds = new Set(MOCK_TEACHERS.filter(teacher =>
    teacher.tenantIds.includes(seniorPlanScope.tenantId)).map(teacher => teacher.id));

const planSaveSchema = z.object({
    version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    settingsVersion: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    allocations: z.array(z.object({
        id: z.string().max(220),
        classGroupId: z.string().max(100),
        subjectId: z.string().max(100),
        teacherId: z.string().max(100),
        role: z.nativeEnum(AllocationRole),
        tenantId: z.literal(seniorPlanScope.tenantId),
    })).max(1200),
});

function validAllocations(allocations: TeacherAllocation[], setup: AcademicSetup): boolean {
    const groups = new Map(seniorGroups(setup).map(group => [group.id, group]));
    const slots = new Set<string>();
    for (const allocation of allocations) {
        const { classGroupId, subjectId, teacherId, id } = allocation;
        const key = `${classGroupId}/${subjectId}`;
        if (slots.has(key) || !groups.get(classGroupId)?.subjectIds.includes(subjectId) ||
            !sampleTeacherIds.has(teacherId) || (id !== `alloc-${classGroupId}-${subjectId}` &&
                !MOCK_ALLOCATIONS.some(item => item.id === id && item.classGroupId === classGroupId && item.subjectId === subjectId))) return false;
        slots.add(key);
    }
    return true;
}

type StoredPlan = Omit<SharedAllocationPlan, 'settingsVersion'>;
const initialPlan: StoredPlan = { version: 0, savedAt: null, allocations: MOCK_ALLOCATIONS };
const storageKey = 'plan';
const setupStorageKey = 'academic-setup';

export class SeniorPhasePlan {
    private readonly learnerAnalytics: LearnerAnalyticsService;

    constructor(private readonly state: DurableObjectState, private readonly env: Env) {
        this.learnerAnalytics = new LearnerAnalyticsService(state.storage, env.LEARNER_ANALYTICS_GOOGLE_SERVICE_ACCOUNT);
    }

    async fetch(request: WorkerRequest): Promise<Response> {
        const url = new URL(request.url);
        const { pathname } = url;
        if (pathname === deskPath) return staffDesk(this.state.storage, request);
        if (pathname === learnerAnalyticsPath || pathname === learnerAnalyticsAccessPath) {
            const email = request.headers.get('X-Smt-Email');
            if (!email) return respond({ error: 'Sign in to SMT.' }, 401);
            return this.learnerAnalytics.fetch(url, request.method, {
                email, isSuperAdmin: request.headers.get('X-Smt-Admin') === '1',
            }, request.method === 'PUT' ? await request.text() : undefined);
        }
        // Internal Durable Object call only. The public router never forwards this path.
        if (pathname === '/internal/teacher-import' && request.method==='POST' && request.headers.get('X-Smt-Admin')==='1') {
            return new Response(await saveTeacher(this.state.storage, await request.json()));
        }
        if (pathname === '/internal/school-workspace') {
            const email = request.headers.get('X-Smt-Email');
            const setup = url.searchParams.get('setup') || defaultSetupId;
            if (!email || request.headers.get('X-Smt-Admin') !== '1') return respond({}, 403);
            const catalogue = await this.state.storage.get<SetupCatalogue>(catalogueStorageKey) ?? initialCatalogue;
            if (!catalogue.setups.some(entry => entry.id === setup)) return respond({error:'Setup unavailable.'}, 404);
            return respond({scope: await schoolWorkspace(this.state.storage, setup, email)});
        }
        if (pathname === workspaceCloudPath) return workspaceRequest(this.state.storage, request);
        if (pathname === academicColoursPath) return this.academicColours(request);
        if (pathname === setup2027Path) return this.academicSetup2027(request);
        const setupRequest = pathname === academicSetupPath;
        if (request.method === 'GET') {
            return this.state.storage.transaction(async transaction => {
                const setup = await transaction.get<SavedAcademicSetup>(setupStorageKey) ?? initialAcademicSetup;
                if (setupRequest) return respond(setup);
                const plan = await transaction.get<StoredPlan>(storageKey) ?? initialPlan;
                return respond({ ...plan, settingsVersion: setup.version });
            });
        }

        let body: unknown;
        try {
            body = await request.json();
        } catch {
            return respond({ error: 'The request must contain valid JSON.' }, 400);
        }
        if (setupRequest) {
            const input = academicSetupSaveSchema.safeParse(body);
            if (!input.success) {
                const issue = input.error.issues[0];
                return respond({ error: `Check ${issue.path.length ? issue.path.join('.') : 'the setup'}. ${issue.message}` }, 400);
            }
            const problem = findSetupProblem(input.data.setup);
            if (problem) return respond({ error: problem }, 400);
            return this.state.storage.transaction(async transaction => {
                const current = await transaction.get<SavedAcademicSetup>(setupStorageKey) ?? initialAcademicSetup;
                if (current.version !== input.data.version) {
                    return respond({ error: 'Someone saved newer academic settings. Refresh SMT before saving again.' }, 409);
                }
                const plan = await transaction.get<StoredPlan>(storageKey) ?? initialPlan;
                if (!validAllocations(plan.allocations, input.data.setup)) {
                    return respond({ error: 'This change would remove classes or subjects used in the shared plan. Clear the affected assignments and save the plan first.' }, 409);
                }
                const updated = { version: current.version + 1, savedAt: new Date().toISOString(), setup: input.data.setup };
                await transaction.put(setupStorageKey, updated);
                return respond(updated);
            });
        }

        const input = planSaveSchema.safeParse(body);
        if (!input.success) return respond({ error: 'The shared allocation plan is invalid.' }, 400);
        const allocations = input.data.allocations as TeacherAllocation[];
        return this.state.storage.transaction(async transaction => {
            const setup = await transaction.get<SavedAcademicSetup>(setupStorageKey) ?? initialAcademicSetup;
            if (setup.version !== input.data.settingsVersion) {
                return respond({ error: 'Academic Settings changed. Reload SMT before saving a plan.' }, 409);
            }
            const current = await transaction.get<StoredPlan>(storageKey) ?? initialPlan;
            if (input.data.version !== current.version) {
                return respond({ error: 'Someone saved a newer plan. Open the latest version before saving again.' }, 409);
            }
            if (!validAllocations(allocations, setup.setup)) {
                return respond({ error: 'Use classes in the saved Senior Phase setup and the built-in sandbox teachers.' }, 400);
            }

            const updated = { version: current.version + 1, savedAt: new Date().toISOString(), allocations };
            await transaction.put(storageKey, updated);
            return respond({ ...updated, settingsVersion: setup.version });
        });
    }

    private async academicColours(request: WorkerRequest) {
        const key = 'academic-colours';
        if (request.method === 'GET') return respond(await this.state.storage.get<AcademicPalette>(key) ?? {});
        const input = academicColourChange.safeParse(await request.json().catch(() => undefined));
        if (!input.success) return respond({ error: 'Choose a valid curriculum, delivery mode, or phase and hex colour.' }, 400);
        const entry = academicColourKey(input.data.kind, input.data.value);
        const colour = input.data.colour;
        return this.state.storage.transaction(async transaction => {
            const palette = await transaction.get<AcademicPalette>(key) ?? {};
            if (colour) {
                if (!Object.hasOwn(palette, entry) && Object.keys(palette).length >= 512) {
                    return respond({ error: 'Remove an unused colour before adding another.' }, 409);
                }
                palette[entry] = colour;
            } else delete palette[entry];
            await transaction.put(key, palette);
            return respond(palette);
        });
    }

    private async academicSetup2027(request: WorkerRequest) {
        const query = new URL(request.url).searchParams;
        const view = query.get('view');
        if (view === 'phase-workflow') return phaseWorkflow(this.state.storage, request, this.env);
        const id = query.get('id') ?? defaultSetupId;
        const catalogue = await this.state.storage.get<SetupCatalogue>(catalogueStorageKey) ?? initialCatalogue;
        if (request.method === 'GET') {
            if (view === 'archive') {
                if (request.headers.get('X-Smt-Admin') !== '1') return respond({},403);
                return academicArchive(this.state.storage, id);
            }
            if (view === 'staff-session') {
                const email = request.headers.get('X-Smt-Email');
                if (!email || !catalogue.setups.some(row => row.id === catalogue.activeId)) return respond(null);
                const record = await this.state.storage.get<Setup2027>(catalogueSetupKey(catalogue.activeId));
                if (!record) return respond(null);
                const data = normalizeAcademicSetup(record).data;
                const staff = resolveStaff(data, catalogue.activeId, email);
                if (staff && query.get('week') === '1') {
                    staff.week = await publishedWeek(this.state.storage, data, staff, email);
                }
                return respond(staff);
            }
            if (view === 'catalogue') return respond(catalogue);
            const metadata = catalogue.setups.find(setup => setup.id === (view === 'active' ? catalogue.activeId : id));
            if (!metadata) return respond({ error: 'This academic setup could not be found.' }, 404);
            const raw = await this.state.storage.get<Setup2027>(catalogueSetupKey(metadata.id)) ?? initialSetup2027;
            const record = view==='active' ? await publishedSetup(this.state.storage,metadata.id,normalizeAcademicSetup(raw)) : raw;
            if (view === 'delete-impact') return respond(setupDeletionImpact(metadata, record, catalogue.activeId));
            if (view === 'active' && request.headers.get('X-Smt-Admin') !== '1') {
                const normalized = normalizeAcademicSetup(record);
                const phases = ledPhases(normalized.data, request.headers.get('X-Smt-Email') || '');
                return respond(phaseData(metadata, normalized, phases.map(p => p.Code)));
            }
            return respond(view === 'active' ? sharedActiveSetup(metadata, record, true, true) : normalizeAcademicSetup(record));
        }
        const body = await request.json().catch(() => undefined);
        if (view === 'apply-growth') {
            const input = applyGrowthSchema.safeParse(body);
            if (!input.success) return respond({ error: 'Check the learner growth projection.' }, 400);
            return this.state.storage.transaction(async transaction => {
                const latest = await transaction.get<SetupCatalogue>(catalogueStorageKey) ?? initialCatalogue;
                const source = latest.setups.find(setup => setup.id === input.data.sourceId && setup.id === latest.activeId);
                const destination = latest.setups.find(setup => setup.id === id);
                if (!source || !destination) return respond({ error: 'Review the source and destination setups.' }, 409);
                const key = catalogueSetupKey(id);
                const current = normalizeAcademicSetup(await transaction.get<Setup2027>(key) ?? initialSetup2027);
                const sourceVersion = (await transaction.get<Setup2027>(catalogueSetupKey(source.id)) ?? initialSetup2027).version;
                if (current.version !== input.data.version || sourceVersion !== input.data.sourceVersion) {
                    return respond({ error: 'An academic setup changed. Refresh and review the projection.' }, 409);
                }
                try {
                    const data = applyLearnerGrowth(current.data, input.data.projection, Number(destination.startDate.slice(0, 4)), source.id !== id);
                    const version = current.version + 1;
                    const updated: Setup2027 = { ...current, data, version,
                        audit: [{ version, at: new Date().toISOString(), action: 'Saved' as const }, ...current.audit].slice(0, 25) };
                    await transaction.put(key, updated);
                    return respond(sharedActiveSetup(destination, updated, true, true));
                } catch (error) {
                    return respond({ error: error instanceof Error ? error.message : 'Could not apply learner growth.' }, 400);
                }
            });
        }
        if (view === 'allocations' || view === 'projections') {
            const input = view === 'projections' ? saveProjectionSchema.safeParse(body) : academicAllocationSave.safeParse(body);
            if (!input.success) return respond({ error: 'Check the allocation or projection inputs and try again.' }, 400);
            return this.state.storage.transaction(async transaction => {
                const latestCatalogue = await transaction.get<SetupCatalogue>(catalogueStorageKey) ?? initialCatalogue;
                const metadata = latestCatalogue.setups.find(setup => setup.id === id && id === latestCatalogue.activeId);
                if (!metadata) return respond({ error: 'The active setup changed. Review the latest allocations.' }, 409);
                const key = catalogueSetupKey(id);
                const current = normalizeAcademicSetup(await transaction.get<Setup2027>(key) ?? initialSetup2027);
                if (current.version !== input.data.version) {
                    return respond({ error: 'This setup changed. Review the latest plan and try again.' }, 409);
                }
                try {
                    const version = current.version + 1;
                    const at = new Date().toISOString();
                    const changes = input.data;
                    let data: Setup2027['data'];
                    if ('projection' in changes && changes.projection) data = updateLearnerProjection(current.data, changes.projection, changes.confirmAllocation);
                    else if ('changes' in changes && changes.changes) data = applyAcademicAllocations(current.data, changes.changes);
                    else return respond({ error: 'No allocation or projection changes were supplied.' }, 400);
                    const updated: Setup2027 = {
                        ...current, version, data,
                        audit: [{ version, at, action: 'Saved' as const }, ...current.audit].slice(0, 25),
                    };
                    await transaction.put(key, updated);
                    return respond(sharedActiveSetup(metadata, updated, true, true));
                } catch (cause) {
                    return respond({ error: cause instanceof Error ? cause.message : 'The allocations could not be saved.' }, 400);
                }
            });
        }
        if (view === 'catalogue') {
            const input = catalogueChangeSchema.safeParse(body);
            if (!input.success) return respond({ error: input.error.issues[0].message }, 400);
            try {
                return await this.state.storage.transaction(async transaction => {
                    const current = await transaction.get<SetupCatalogue>(catalogueStorageKey) ?? initialCatalogue;
                    const result = changeCatalogue(current, input.data);
                    if (input.data.action === 'create' && result.created) {
                        const source = input.data.copyFrom ? await transaction.get<Setup2027>(catalogueSetupKey(input.data.copyFrom)) : undefined;
                        await transaction.put(catalogueSetupKey(result.created.id), createSetupRecord(result.created.name, source, input.data.copySections));
                    }
                    if (input.data.action === 'delete') {
                        const { id: deletedId } = input.data;
                        const target = current.setups.find(setup => setup.id === deletedId)!;
                        const key = catalogueSetupKey(target.id);
                        const record = await transaction.get<Setup2027>(key) ?? initialSetup2027;
                        if (setupDeletionImpact(target, record, current.activeId).reviewed !== input.data.reviewed) {
                            return respond({ error: 'The setup changed. Review the current deletion details.' }, 409);
                        }
                        await transaction.delete(key);
                    }
                    await transaction.put(catalogueStorageKey, result.catalogue);
                    return respond(result);
                });
            } catch (error) {
                return respond({ error: error instanceof Error ? error.message : 'Could not update academic setups.' }, 400);
            }
        }
        const metadata = catalogue.setups.find(setup => setup.id === id);
        if (!metadata) return respond({ error: 'This academic setup could not be found.' }, 404);
        const patch = z.object({
            version:z.number().int().nonnegative(), complete:z.boolean(),
            teacherPatch:z.object({index:z.number().int().nonnegative(), row:z.record(z.string(),z.string())})
        }).strict().safeParse(body);
        let payload = body;
        if (patch.success) {
            const {version,complete,teacherPatch:{index,row}} = patch.data;
            const current = normalizeAcademicSetup(await this.state.storage.get<Setup2027>(catalogueSetupKey(id)) ?? initialSetup2027);
            if (version !== current.version || !current.data.teachers[index])
                return respond({ error: 'The setup changed. Reopen this teacher and try again.' },409);
            const teachers = current.data.teachers.slice();
            teachers[index] = row;
            payload = { version, complete, data:{...current.data,teachers} };
        }
        const input = setup2027Save.safeParse(payload);
        if (!input.success) return respond({ error: 'Check the academic setup fields and file size.' }, 400);
        const { version, complete } = input.data;
        const data = synchronizeProgrammes({ ...input.data.data, academicYear: metadata.id === defaultSetupId ? undefined : academicYearForSetup(metadata) });
        const firstIssue = Object.values(checkSetup(data, complete)).flat()[0] ??
            (data.electiveGroups?.some(manualSplit) ? electiveIssues(data,allocationLearnerCounts(data))[0] : undefined);
        if (firstIssue) return respond({ error: firstIssue }, 400);

        return this.state.storage.transaction(async transaction => {
            const latestCatalogue = await transaction.get<SetupCatalogue>(catalogueStorageKey) ?? initialCatalogue;
            if (!latestCatalogue.setups.some(setup => setup.id === id)) return respond({ error: 'This academic setup was deleted.' }, 404);
            const key = catalogueSetupKey(id);
            const current = await transaction.get<Setup2027>(key) ?? initialSetup2027;
            if (version !== current.version) {
                return respond({ error: 'A newer version of this setup was saved. Refresh SMT before saving again.' }, 409);
            }
            const at = new Date().toISOString();
            const nextVersion = version + 1;
            const action: Setup2027['audit'][number]['action'] = complete ? 'Completed' : 'Saved';
            const updated: Setup2027 = {
                version: nextVersion,
                data,
                completedAt: complete ? at : null,
                audit: [{ version: nextVersion, at, action }, ...current.audit].slice(0, 25),
            };
            await transaction.put(key, updated);
            return respond(updated);
        });
    }
}

function learnerRequest(env: Env, url: URL, identity: SandboxIdentity, method = 'GET', body?: string) {
    const analytics = env.SENIOR_PLAN.get(env.SENIOR_PLAN.idFromName('learner-analytics-2027'));
    return analytics.fetch(url.href, {
        method, body, headers: { 'X-Smt-Email': identity.email, 'X-Smt-Admin': identity.isSuperAdmin ? '1' : '0' },
    });
}

function privateAsset(asset: Awaited<ReturnType<Fetcher['fetch']>>) {
    const headers = new Headers(Object.fromEntries(asset.headers));
    headers.set('Cache-Control', 'private, no-store');
    return new Response(asset.body as unknown as BodyInit, { status: asset.status, headers });
}

const figure = z.number().finite().min(-1e16).max(1e16);
const count = z.number().int().nonnegative().max(1000000);
const planningFacts = z.union([
    z.object({ missingFees: count, missingProjections: count, pendingRollover: z.union([z.literal(0), z.literal(1)]) }).strict(),
    z.object({ priorZAR: figure, currentZAR: figure, learnerEffect: figure, feeEffect: figure, unmatchedEffect: figure }).strict(),
    z.object({ eligibleSuggestions: count, noEligibleTeacher: count, capacityBlocked: count, missingCounts: count }).strict(),
]);

async function explainPlanning(request: WorkerRequest, env: Env) {
    if (request.method !== 'POST') return respond({}, 405);
    if (request.headers.get('Origin') !== new URL(request.url).origin) return respond({}, 403);
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return respond({}, 415);
    if (Number(request.headers.get('Content-Length')) > 1024) return respond({}, 413);
    const facts = planningFacts.safeParse(await request.json().catch(() => null));
    if (!facts.success) return respond({}, 400);
    if (!env.AI) return respond({}, 503);
    try {
        const output = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', {
            messages: [
                { role: 'system', content: 'Explain this school planning summary in two short plain English sentences. Give the main driver and one practical next check. Use only the supplied facts. Do not repeat numbers, speculate or use markdown. For missing fees, projections or pending rollover, explain why revenue comparison is incomplete and how to complete it. Revenue effects are signed rand contributions to projected change. Unmatched cohorts lack comparable data. Allocation counts are visible open slots after tentative suggestions. A zero count is not a blocker. Suggest reviewing teacher links for eligibility, workloads for capacity or projections for missing counts.' },
                { role: 'user', content: JSON.stringify(facts.data) },
            ], temperature: 0, max_tokens: 150,
        });
        if (output.response?.trim()) return respond({ explanation: output.response.trim() });
    } catch { /* Calculations remain available if inference fails. */ }
    return respond({}, 503);
}

export default {
    async fetch(request: WorkerRequest, env: Env) {
        const url = new URL(request.url);
        const insights = url.pathname === '/api/planning-insights';
        const workspace = url.pathname === workspaceCloudPath;
        const sessionRequest = url.pathname === sandboxSessionPath;
        const sharedPlanRequest = url.pathname === sharedPlanPath;
        const setupRequest = url.pathname === academicSetupPath;
        const setup2027Request = url.pathname === setup2027Path;
        const coloursRequest = url.pathname === academicColoursPath;
        const settingsAsset = url.pathname.startsWith(adminAssetsPath);
        const learnerAPI = url.pathname === learnerAnalyticsPath || url.pathname === learnerAnalyticsAccessPath;
        const learnerPage = url.pathname.replace(/\/$/, '') === learnerAnalyticsPage;
        const learnerAdminPage = url.pathname.replace(/\/$/, '') === learnerAnalyticsAdminPage;
        const learnerAsset = url.pathname.startsWith(learnerAnalyticsAssets);
        const desk = url.pathname === deskPath;
        if (!desk && !insights && !workspace && !learnerAPI && !learnerAdminPage && !learnerPage && !learnerAsset && !sessionRequest && !sharedPlanRequest && !setupRequest && !setup2027Request && !coloursRequest && !settingsAsset) {
            return env.ASSETS.fetch(request);
        }

        const identity = await teacherSession(request, sessionRequest, env.SUPERADMIN_EMAIL);
        if (identity instanceof Response) {
            if (sessionRequest && request.method==='POST' && identity.ok && url.hostname==='smt.ylaher.workers.dev'
                && (await identity.clone().json()).admin===true) {
                await runImport(request.headers.get('X-SMT-Session')!, async body=>{
                    const roster = env.SENIOR_PLAN.get(env.SENIOR_PLAN.idFromName('academic-setup-2027'));
                    const result = await roster.fetch(new URL('/internal/teacher-import',url).href,
                        {method:'POST',headers:{'X-Smt-Admin':'1'},body});
                    if (!result.ok) throw new Error('Import failed');
                    return result.text();
                }).catch(()=>console.warn('Sandbox teacher import deferred'));
            }
            return identity;
        }

        if (desk) {
            const headers = {'X-Smt-Email':identity.email,'X-Smt-Admin':identity.isSuperAdmin?'1':'0'};
            const roster = env.SENIOR_PLAN.get(env.SENIOR_PLAN.idFromName('academic-setup-2027'));
            if (request.method === 'GET') return roster.fetch(request.url,{headers});
            if (request.method !== 'PUT') return respond({},405);
            if (request.headers.get('Origin') !== url.origin || request.headers.get('Content-Type') !== 'application/json') return respond({},403);
            if (Number(request.headers.get('Content-Length'))>8192) return respond({},413);
            const body=await request.text();
            if(body.length>8192) return respond({},413);
            return roster.fetch(request.url,{method:'PUT',body,headers});
        }
        const phaseRequest = setup2027Request && url.searchParams.get('view') === 'phase-workflow';
        let staff: StaffAccess | undefined;
        if (!identity.isSuperAdmin) {
            // The management workspace contains school-wide records. Never trust a browser role.
            if (!(sessionRequest || learnerAPI || learnerPage || learnerAsset || phaseRequest)) {
                return respond({ error: 'Management access required.' }, 403);
            }
            const roster = env.SENIOR_PLAN.get(env.SENIOR_PLAN.idFromName('academic-setup-2027'));
            const lookup = await roster.fetch(new URL(setup2027Path + '?view=staff-session' + (sessionRequest ? '&week=1' : ''), url).href, {
                headers: { 'X-Smt-Email': identity.email },
            });
            if (!lookup.ok) return respond({ error: 'Staff verification unavailable.' }, 503);
            staff = await lookup.json<StaffAccess | undefined>();
            if (!staff || (phaseRequest && !staff.phaseHead)) {
                return respond({ error: 'Ask SMT to check your active staff record and role.' }, 403);
            }
        }

        if (insights) return explainPlanning(request, env);
        if (workspace) {
            if (request.method !== 'GET' && request.method !== 'PUT') {
                return new Response(null, { status: 405, headers: { Allow: 'GET, PUT', ...jsonHeaders } });
            }
            if (request.method === 'PUT') {
                if (request.headers.get('Origin') !== url.origin) return respond({ error: 'Save changes from SMT.' }, 403);
                if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return respond({ error: 'Submit workspace changes as JSON.' }, 415);
                if (Number(request.headers.get('Content-Length')) > cloudWorkspaceLimit) {
                    return respond({ error: 'These workspace changes are too large to sync.' }, 413);
                }
            }
            const catalogue = env.SENIOR_PLAN.get(env.SENIOR_PLAN.idFromName('academic-setup-2027'));
            const target = new URL('/internal/school-workspace', url);
            target.searchParams.set('setup', url.searchParams.get('setup') || defaultSetupId);
            const binding = await catalogue.fetch(target.href, {
                headers: { 'X-Smt-Email': identity.email, 'X-Smt-Admin': identity.isSuperAdmin ? '1' : '0' },
            });
            if (!binding.ok) return binding;
            const { scope } = await binding.json<{scope:string}>();
            const object = env.SENIOR_PLAN.get(env.SENIOR_PLAN.idFromName(scope));
            return object.fetch(request);
        }

        if (learnerAPI) {
            if (request.method === 'GET') return learnerRequest(env, url, identity);
            const canWrite = url.pathname === learnerAnalyticsAccessPath;
            if (!canWrite || request.method !== 'PUT') {
                return new Response(null, { status: 405, headers: { Allow: canWrite ? 'GET, PUT' : 'GET', ...jsonHeaders } });
            }
            if (!identity.isSuperAdmin) return respond({ error: 'Only Super Admin can manage learner analytics access.' }, 403);
            if (request.headers.get('Origin') !== url.origin) return respond({ error: 'Manage access from SMT.' }, 403);
            if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return respond({ error: 'Submit changes as JSON.' }, 415);
            if (Number(request.headers.get('Content-Length')) > 8192) return respond({ error: 'The request is too large.' }, 413);
            const body = await request.text();
            if (new TextEncoder().encode(body).length > 8192) return respond({ error: 'The request is too large.' }, 413);
            return learnerRequest(env, url, identity, 'PUT', body);
        }
        if (learnerAsset || learnerPage || learnerAdminPage) {
            if (request.method !== 'GET' && request.method !== 'HEAD') {
                return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', ...jsonHeaders } });
            }
            if (learnerAdminPage && !identity.isSuperAdmin) return respond({ error: 'Only Super Admin can manage learner analytics access.' }, 403);
            const access = await learnerRequest(env, new URL(learnerAnalyticsPath + '?access=check', url), identity);
            if (!access.ok) return access;
            const assetPath = learnerPage ? learnerAnalyticsAssets + 'dashboard/' : learnerAdminPage ? '/' : undefined;
            const assetRequest = assetPath
                ? new Request(new URL(assetPath, url), { method: request.method }) as unknown as WorkerRequest
                : request;
            const asset = privateAsset(await env.ASSETS.fetch(assetRequest));
            if (learnerPage || url.pathname.startsWith(learnerAnalyticsAssets + 'dashboard/')) {
                asset.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
                asset.headers.set('Referrer-Policy', 'no-referrer');
            }
            return asset;
        }

        if (setup2027Request && !phaseRequest && !identity.isSuperAdmin && !(request.method === 'GET' && url.searchParams.get('view') === 'active')) {
            return respond({ error: 'Academic Setup requires Super Admin access.' }, 403);
        }
        if (settingsAsset) {
            if (!identity.isSuperAdmin) return respond({ error: 'Settings require Super Admin access.' }, 403);
            return privateAsset(await env.ASSETS.fetch(request));
        }

        if (sessionRequest) {
            if (request.method === 'GET') {
                const permission = await learnerRequest(env, new URL(learnerAnalyticsPath + '?access=check', url), identity).catch(() => undefined);
                return respond({ ...identity, release:env.RELEASE_SHA, staff, canViewLearnerAnalytics: permission?.ok === true });
            }
            return new Response(null, { status: 405, headers: { Allow: 'GET', ...jsonHeaders } });
        }

        if (request.method !== 'GET' && request.method !== 'PUT') {
            return new Response(null, { status: 405, headers: { Allow: 'GET, PUT', ...jsonHeaders } });
        }
        if (request.method === 'PUT' && !identity.isSuperAdmin && !phaseRequest) {
            return respond({ error: coloursRequest ? 'Only a Super Admin can change academic colours.' :
                setupRequest ? 'Only a Super Admin can save Academic Setup.' : 'Only a Super Admin can save the shared plan.' }, 403);
        }
        const tenant = url.searchParams.get('tenant');
        if (coloursRequest && !MOCK_TENANTS.some(school => school.id === tenant)) {
            return respond({ error: 'Choose a school to view its academic colours.' }, 400);
        }
        const scope = coloursRequest ? `academic-colours-${tenant}` : setup2027Request ? 'academic-setup-2027' : 'senior-phase-2026';
        const plan = env.SENIOR_PLAN.get(env.SENIOR_PLAN.idFromName(scope));
        const headers = { 'X-Smt-Email': identity.email, 'X-Smt-Admin': identity.isSuperAdmin ? '1' : '0' };
        if (request.method === 'PUT') {
            if (request.headers.get('Origin') !== url.origin) {
                return respond({ error: 'Save changes from the SMT sandbox.' }, 403);
            }
            if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') {
                return respond({ error: 'Submit changes as JSON.' }, 415);
            }
            const limit = setup2027Request && !phaseRequest && identity.isSuperAdmin ? 2 * 1024 * 1024 : maximumBodyBytes;
            if (Number(request.headers.get('Content-Length')) > limit) {
                return respond({ error: 'The request is too large.' }, 413);
            }
            const body = await request.text();
            if (new TextEncoder().encode(body).length > limit) {
                return respond({ error: 'The request is too large.' }, 413);
            }
            return plan.fetch(request.url, { method: 'PUT', body, headers });
        }

        return setup2027Request ? plan.fetch(request.url, { headers }) : plan.fetch(request);
    },
};
