import {
    cloudWorkspaceLimit, workspaceCloudPath, type CloudSections, type CloudVersions, type WorkspaceSection,
} from './workspaceCloud';

export class WorkspaceCloudError extends Error {
    constructor(message: string, readonly status: number, readonly conflicts: WorkspaceSection[] = []) {
        super(message);
    }
}

async function requestWorkspace<Result>(setupId?: string, init?: RequestInit): Promise<Result> {
    const path = setupId ? `${workspaceCloudPath}?setup=${encodeURIComponent(setupId)}` : workspaceCloudPath;
    const response = await fetch(path, {
        ...init, cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(15_000),
    });
    if (response.type === 'opaqueredirect' || response.status === 401) {
        throw new WorkspaceCloudError('Sign in to SMT again to sync your workspace.', 401);
    }
    const result = await response.json().catch(() => undefined);
    if (!response.ok || !result) {
        throw new WorkspaceCloudError(result?.error || 'Cloudflare could not sync the workspace.', response.status, result?.conflicts);
    }
    return result;
}

export async function openCloudWorkspace(setupId?: string) {
    const result = await requestWorkspace<{ sections: CloudSections }>(setupId);
    return result.sections;
}

export async function updateCloudWorkspace(sections: CloudSections, setupId?: string) {
    const body = JSON.stringify({ sections });
    if (new TextEncoder().encode(body).length > cloudWorkspaceLimit) {
        throw new WorkspaceCloudError('These changes exceed the cloud sync limit. Remove large attachments and try again.', 413);
    }
    const result = await requestWorkspace<{ versions: CloudVersions }>(setupId, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body,
    });
    return result.versions;
}

function base64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

export async function encodeWorkspaceSection(value: unknown): Promise<string> {
    const attachments = new Map<Blob, string>();
    JSON.stringify(value, (_key, item: unknown) => {
        if (item instanceof Blob) attachments.set(item, '');
        return item;
    });
    let bytes = 0;
    for (const blob of attachments.keys()) bytes += blob.size;
    if (Math.ceil(bytes / 3) * 4 > cloudWorkspaceLimit) {
        throw new WorkspaceCloudError('These attachments exceed the cloud sync limit. Remove large files and try again.', 413);
    }
    for (const blob of attachments.keys()) attachments.set(blob, await base64(blob));
    return JSON.stringify(value, (key, item: unknown) => {
        if (item instanceof Blob) return { smtAttachment: attachments.get(item), mime: item.type };
        if (key === 'passwordHash') return undefined;
        if (key === 'url' && typeof item === 'string' && item.startsWith('blob:')) return '';
        return item;
    });
}

export function decodeWorkspaceSection(content: string): unknown {
    return JSON.parse(content, (_key, item) => {
        if (item && typeof item === 'object' && typeof item.smtAttachment === 'string' && typeof item.mime === 'string') {
            const bytes = Uint8Array.from(atob(item.smtAttachment), char => char.charCodeAt(0));
            const safeMime = /^(?:application\/pdf|text\/plain|image\/(?:png|jpeg|gif|webp)|video\/mp4)$/i.test(item.mime);
            return new Blob([bytes], { type: safeMime ? item.mime : 'application/octet-stream' });
        }
        return item;
    });
}
