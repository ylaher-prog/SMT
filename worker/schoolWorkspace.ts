import type { DurableObjectStorage } from '@cloudflare/workers-types';
import { defaultSetupId } from '../utils/setupCatalogue';
import { seniorPlanScope } from '../utils/sharedAllocationPlan';

// Pin the existing administrator's object once. This preserves versions, attachments
// and unsynced browser edits without copying data across Durable Objects.
export function schoolWorkspace(storage: DurableObjectStorage, setup: string, adminEmail: string) {
    const key = 'school-workspace:' + JSON.stringify([seniorPlanScope.tenantId, setup]);
    return storage.transaction(async tx => {
        const existing = await tx.get<string>(key);
        if (existing) return existing;
        const legacy = ['personal-workspace', adminEmail, 'admin'];
        if (setup !== defaultSetupId) legacy.push(setup);
        const scope = JSON.stringify(legacy);
        await tx.put(key, scope);
        return scope;
    });
}
