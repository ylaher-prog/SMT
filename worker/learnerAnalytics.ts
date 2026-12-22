import { importPKCS8, SignJWT } from 'jose';
import { z } from 'zod';
import type { DurableObjectStorage } from '@cloudflare/workers-types';
import {
    learnerAnalyticsAccessPath, learnerRefreshMs, parseLearnerGroups, phaseOf, phaseRows, type LearnerGrant, type LearnerScope,
} from '../utils/learnerAnalytics';
import type { SandboxIdentity } from '../utils/sandboxAccess';

const spreadsheetId = '1ebe0aBGu3GW4YaURPJbPehfoj12AnWcmcoFVy7hrftw';
const workbook = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`;
const tabIds = [[1997778684, 'FQ DATA 2027'], [369668097, 'Learner Numbers 2027'], [2027122201, 'Learner Dashboard 2027']] as const;
const oauthEndpoint = 'https://oauth2.googleapis.com/token';
const readOnlyScope = 'https://www.googleapis.com/auth/spreadsheets.readonly';
const privateHeaders = { 'Cache-Control': 'private, no-store' };
const respond = (data: unknown, status = 200) => Response.json(data, { status, headers: privateHeaders });

const serviceAccountSchema = z.object({ type: z.literal('service_account'), client_email: z.string().email(), private_key: z.string().min(1) });
const grantsSchema = z.object({
    email: z.string().trim().email().max(254).transform(email => email.toLowerCase()),
    role: z.enum(['smt', 'phase', 'none']),
    phases: z.array(z.string()).max(phaseRows.length).default([]),
});
const allowedPhases = new Set(phaseRows.map(([phase]) => phase));

export class LearnerAnalyticsService {
    private token?: { accessToken: string; expiresAt: number };
    private snapshot?: ReturnType<typeof parseLearnerGroups> & { syncedAt: number };
    private pending?: Promise<boolean>;
    private nextAttemptAt = 0;
    private failure: 'setup' | 'source' = 'source';

    constructor(private readonly storage: DurableObjectStorage, private readonly credential?: string) {}

    async scope(identity: SandboxIdentity): Promise<LearnerScope | undefined> {
        if (identity.isSuperAdmin) return { role: 'smt' };
        const grants = await this.storage.get<LearnerGrant[]>('learner-grants') ?? [];
        const grant = grants.find(row => row.email === identity.email);
        return grant?.role === 'phase' ? { role: 'phase', phases: grant.phases } :
            grant?.role === 'smt' ? { role: 'smt' } : undefined;
    }

    async fetch(url: URL, method: string, identity: SandboxIdentity, body?: string): Promise<Response> {
        if (url.pathname === learnerAnalyticsAccessPath) {
            if (!identity.isSuperAdmin) return respond({ error: 'Only Super Admin can manage learner analytics access.' }, 403);
            if (method === 'GET') return respond(await this.storage.get<LearnerGrant[]>('learner-grants') ?? []);
            let input: unknown;
            try { input = JSON.parse(body ?? ''); } catch { return respond({ error: 'Invalid access request.' }, 400); }
            const parsed = grantsSchema.safeParse(input);
            if (!parsed.success) return respond({ error: 'Enter a valid staff email and access level.' }, 400);
            const { email, role, phases } = parsed.data;
            if (role === 'phase' && (!phases.length || phases.some(phase => !allowedPhases.has(phase)))) {
                return respond({ error: 'Choose at least one valid phase.' }, 400);
            }
            return this.storage.transaction(async tx => {
                const grants = (await tx.get<LearnerGrant[]>('learner-grants') ?? []).filter(row => row.email !== email);
                if (role === 'smt') grants.push({ email, role });
                if (role === 'phase') grants.push({ email, role, phases: [...new Set(phases)] });
                if (grants.length > 500) return respond({ error: 'Remove an old grant before adding another.' }, 409);
                await tx.put('learner-grants', grants);
                return respond(grants);
            });
        }

        const scope = await this.scope(identity);
        if (!scope) return respond({ error: 'Ask Super Admin for learner analytics access.' }, 403);
        if (url.searchParams.get('access') === 'check') return respond(scope);
        if (!this.credential) return respond({ error: 'The read-only Google Sheet connection is awaiting setup.' }, 503);
        const now = Date.now();
        const maxAge = url.searchParams.get('refresh') === '1' ? 15_000 : learnerRefreshMs;
        const due = !this.snapshot || now - this.snapshot.syncedAt >= maxAge;
        let failed = false;
        if (this.pending || (due && now >= this.nextAttemptAt)) {
            if (!this.pending) this.pending = this.refresh().finally(() => { this.pending = undefined; });
            failed = !await this.pending;
        } else if (due) {
            failed = true;
        }
        const cached = this.snapshot;
        if (!cached || Date.now() - cached.syncedAt > 24 * 60 * learnerRefreshMs) {
            return respond({ error: this.failure === 'setup'
                ? 'The Google reader or workbook tabs could not be verified. Ask Super Admin to check the connection.'
                : 'Google Sheets is temporarily unavailable. Try refreshing again.' }, 503);
        }
        // Re-check access after any network wait so a revoked grant cannot receive a refreshed response.
        const currentScope = await this.scope(identity);
        if (!currentScope) return respond({ error: 'Learner analytics access was removed.' }, 403);
        const rows = currentScope.role === 'smt' ? cached.rows : cached.rows.filter(row => currentScope.phases.includes(phaseOf(row.grade)));
        return respond({
            rows, lastSync: new Date(cached.syncedAt).toISOString(), stale: failed, scope: currentScope,
            ...(currentScope.role === 'smt' && { quality: cached.quality }),
        });
    }

    private async authorization() {
        if (this.token && this.token.expiresAt > Date.now() + learnerRefreshMs) return this.token.accessToken;
        const credential = serviceAccountSchema.parse(JSON.parse(this.credential ?? ''));
        const key = await importPKCS8(credential.private_key, 'RS256');
        const assertion = await new SignJWT({ scope: readOnlyScope })
            .setProtectedHeader({ alg: 'RS256' }).setIssuer(credential.client_email).setAudience(oauthEndpoint)
            .setIssuedAt().setExpirationTime('1h').sign(key);
        const response = await fetch(oauthEndpoint, {
            method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
            signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) throw new Error('Google authentication failed.');
        const result = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() }).parse(await response.json());
        this.token = { accessToken: result.access_token, expiresAt: Date.now() + result.expires_in * 1000 };
        return this.token.accessToken;
    }

    private async refresh() {
        try {
            this.failure = 'setup';
            const accessToken = await this.authorization();
            const headers = { Authorization: `Bearer ${accessToken}` };
            if (!this.snapshot) {
                const response = await fetch(`${workbook}?fields=sheets(properties(sheetId,title))`, { headers, signal: AbortSignal.timeout(12_000) });
                if (!response.ok) throw new Error('Cannot open the workbook.');
                const metadata = z.object({ sheets: z.array(z.object({ properties: z.object({ sheetId: z.number(), title: z.string() }) })) }).parse(await response.json());
                if (tabIds.some(([id, name]) => !metadata.sheets.some(tab => tab.properties.sheetId === id && tab.properties.title === name))) {
                    throw new Error('Workbook tabs do not match.');
                }
            }
            this.failure = 'source';
            const range = encodeURIComponent("'Learner Dashboard 2027'!BA2:BH3000");
            const response = await fetch(`${workbook}/values/${range}?valueRenderOption=UNFORMATTED_VALUE`, { headers, signal: AbortSignal.timeout(12_000) });
            if ([401, 403].includes(response.status)) { this.token = undefined; this.failure = 'setup'; }
            if (!response.ok) throw new Error('Cannot read aggregate rows.');
            const result = z.object({ values: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()]))) }).parse(await response.json());
            const parsed = parseLearnerGroups(result.values);
            if (!parsed.rows.length) throw new Error('No live class groups.');
            this.snapshot = { ...parsed, syncedAt: Date.now() };
            this.nextAttemptAt = Date.now() + 15_000;
            return true;
        } catch {
            this.nextAttemptAt = Date.now() + learnerRefreshMs;
            return false;
        }
    }
}
