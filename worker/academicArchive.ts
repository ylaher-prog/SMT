import type { DurableObjectStorage } from '@cloudflare/workers-types';
import { catalogueStorageKey, initialCatalogue, setupStorageKey, type SetupCatalogue } from '../utils/setupCatalogue';
import { initialSetup2027, type Setup2027 } from '../utils/academicSetup2027';

// Read only one setup, in one transaction. Never include other schools, grants or workspace bindings.
export async function academicArchive(storage: DurableObjectStorage, id: string) {
    return storage.transaction(async tx => {
        const catalogue = await tx.get<SetupCatalogue>(catalogueStorageKey) ?? initialCatalogue;
        const setup = catalogue.setups.find(item => item.id === id);
        if (!setup) return new Response(null, {status:404});
        const record = await tx.get<Setup2027>(setupStorageKey(id)) ?? initialSetup2027;
        const entries: [string,unknown][] = [];
        let bytes = 0;
        const encoder = new TextEncoder();
        const prefixes = ['review','week','rules','changes'].map(kind => 'phase-' + kind + ':[' + JSON.stringify(id) + ',');
        prefixes.push('desk:' + JSON.stringify(id) + ':');
        for (const prefix of prefixes) {
            let cursor: string | undefined;
            for (;;) {
                const page = await tx.list({prefix, limit:8, ...(cursor ? {startAfter:cursor} : {})});
                for (const [key,value] of page) {
                    bytes += encoder.encode(JSON.stringify([key,value])).length;
                    if (bytes > 12 * 1024 * 1024) return Response.json({error:'Archive too large. Use platform recovery.'},{status:413});
                    entries.push([key,value]);
                    cursor = key;
                }
                if (page.size < 8) break;
            }
        }
        return Response.json({format:'smt-academic-v1', created:new Date().toISOString(), setup, record, entries},
            {headers:{'Cache-Control':'private, no-store','Content-Disposition':'attachment; filename="smt-academic.json"'}});
    });
}
