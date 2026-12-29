import { defaultSetupId } from '../utils/setupCatalogue';
import type { DurableObjectStorage, Request as WorkerRequest } from '@cloudflare/workers-types';
import { z } from 'zod';
import { cloudWorkspaceLimit, workspaceSections, type CloudSections, type CloudVersions, type WorkspaceSection } from '../utils/workspaceCloud';

const patchSchema = z.object({
    sections: z.partialRecord(z.enum(workspaceSections), z.object({
        version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1),
        content: z.string().min(1),
    })).refine(sections => Object.keys(sections).length > 0),
});
const encoder = new TextEncoder();
const respond = (data: unknown, status = 200) => Response.json(data, {
    status, headers: { 'Cache-Control': 'private, no-store' },
});
const chunkLength = 32 * 1024;

export async function workspaceRequest(storage: DurableObjectStorage, request: WorkerRequest) {
    const sql = storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS workspace_sections (name TEXT PRIMARY KEY, version INTEGER NOT NULL, bytes INTEGER NOT NULL)');
    sql.exec('CREATE TABLE IF NOT EXISTS workspace_chunks (name TEXT NOT NULL, ordinal INTEGER NOT NULL, content TEXT NOT NULL, PRIMARY KEY (name, ordinal))');
    sql.exec('CREATE TABLE IF NOT EXISTS workspace_history (day TEXT, name TEXT, version INTEGER, ordinal INTEGER, content TEXT, PRIMARY KEY(day,name,ordinal))');
    const readSection = (name: string) =>
        sql.exec<{ content: string }>('SELECT content FROM workspace_chunks WHERE name = ? ORDER BY ordinal', name)
            .toArray().map(row => row.content).join('');
    const metadata = () => sql.exec<{ name: WorkspaceSection; version: number; bytes: number }>(
        'SELECT name, version, bytes FROM workspace_sections').toArray();

    if (request.method === 'GET') {
        const sections: CloudSections = {};
        const query = new URL(request.url).searchParams;
        const setupId = query.get('setup') || defaultSetupId;
        const date = query.get('checkpoint');
        if (date === 'list') return respond({ days: sql.exec<{day:string}>(
            'SELECT DISTINCT day FROM workspace_history ORDER BY day DESC').toArray().map(row => row.day) });
        if (date !== null) {
            for (const row of sql.exec<{name:WorkspaceSection; version:number; content:string}>(
                'SELECT name, version, content FROM workspace_history WHERE day = ? ORDER BY name, ordinal', date).toArray()) {
                const section = sections[row.name] ??= { version:row.version, content:'' };
                section.content += row.content;
            }
            return Object.keys(sections).length ? respond({setupId, date, sections}) : respond({error:'Checkpoint unavailable.'},404);
        }
        for (const row of metadata()) sections[row.name] = { version: row.version, content: readSection(row.name) };
        return respond({ setupId, sections });
    }
    const reader = request.body?.getReader();
    if (!reader) return respond({ error: 'Workspace changes are required.' }, 400);
    let total = 0;
    const decoder = new TextDecoder();
    const parts: string[] = [];
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > cloudWorkspaceLimit) {
            await reader.cancel();
            return respond({ error: 'These workspace changes are too large to sync.' }, 413);
        }
        parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    let payload: unknown;
    try { payload = JSON.parse(parts.join('')); } catch { return respond({ error: 'The workspace changes could not be read.' }, 400); }
    const parsed = patchSchema.safeParse(payload);
    if (!parsed.success) return respond({ error: 'The workspace changes could not be read.' }, 400);
    const changes = Object.entries(parsed.data.sections).map(([name, value]) => ({
        name: name as WorkspaceSection, ...value, bytes: encoder.encode(value.content).length,
    }));
    for (const change of changes) {
        let data: unknown;
        try { data = JSON.parse(change.content); } catch { return respond({ error: 'The workspace changes could not be read.' }, 400); }
        const valid = change.name === 'allAcademicStructure'
            ? data && typeof data === 'object' && !Array.isArray(data)
            : Array.isArray(data);
        if (!valid) return respond({ error: 'The workspace changes have an invalid format.' }, 400);
    }

    return storage.transactionSync(() => {
        const current = new Map(metadata().map(row => [row.name, row]));
        const conflicts: WorkspaceSection[] = [];
        const versions: CloudVersions = {};
        const updates = changes.filter(change => {
            const version = current.get(change.name)?.version ?? 0;
            if (version > 0 && current.get(change.name)?.bytes === change.bytes && readSection(change.name) === change.content) {
                versions[change.name] = version;
                return false;
            }
            if (change.version === version) return true;
            conflicts.push(change.name);
            return false;
        });
        if (conflicts.length) return respond({ error: 'Another device saved one or more of these sections.', conflicts }, 409);
        const size = [...current.values()].reduce((sum, row) => sum + row.bytes, 0) +
            updates.reduce((sum, change) => sum + change.bytes - (current.get(change.name)?.bytes ?? 0), 0);
        if (size > cloudWorkspaceLimit) return respond({ error: 'Cloud workspace storage is full. Remove large attachments to resume sync.' }, 413);
        // A single consistent pre-edit snapshot per UTC editing day. A failed save rolls it back too.
        if (updates.length && current.size) {
            const day = new Date().toISOString().slice(0, 10);
            if (!sql.exec('SELECT 1 FROM workspace_history WHERE day = ? LIMIT 1', day).toArray().length) {
                sql.exec('INSERT INTO workspace_history SELECT ?, s.name, s.version, c.ordinal, c.content FROM workspace_sections s JOIN workspace_chunks c ON s.name = c.name', day);
                sql.exec('DELETE FROM workspace_history WHERE day NOT IN (SELECT DISTINCT day FROM workspace_history ORDER BY day DESC LIMIT 7)');
            }
        }
        for (const change of updates) {
            const version = change.version + 1;
            sql.exec('DELETE FROM workspace_chunks WHERE name = ?', change.name);
            for (let start = 0, ordinal = 0; start < change.content.length; ordinal++) {
                let end = Math.min(start + chunkLength, change.content.length);
                const unit = change.content.charCodeAt(end - 1);
                if (end < change.content.length && unit >= 0xD800 && unit <= 0xDBFF) end--;
                sql.exec('INSERT INTO workspace_chunks (name, ordinal, content) VALUES (?, ?, ?)',
                    change.name, ordinal, change.content.slice(start, end));
                start = end;
            }
            sql.exec('INSERT OR REPLACE INTO workspace_sections (name, version, bytes) VALUES (?, ?, ?)',
                change.name, version, change.bytes);
            versions[change.name] = version;
        }
        return respond({ versions });
    });
}
