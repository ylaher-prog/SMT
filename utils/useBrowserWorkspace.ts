import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { useSaveFeedback } from '../components/SaveFeedback';
import { workspaceSections, type CloudSections, type CloudVersions, type WorkspaceSection } from './workspaceCloud';
import { decodeWorkspaceSection, encodeWorkspaceSection, openCloudWorkspace, updateCloudWorkspace, WorkspaceCloudError } from './workspaceCloudClient';

const storeName = 'workspaces';
interface StoredWorkspace<State> {
    revision: number;
    data: Partial<State>;
    versions?: CloudVersions;
    pending?: WorkspaceSection[];
}

type SaveStatus = 'loading' | 'ready' | 'saving' | 'offline' | 'error' | 'conflict';
interface WorkspaceSession<State> {
    db: IDBDatabase;
    account: string;
    setupId?: string;
    record: StoredWorkspace<State>;
    confirmed: State;
    saving: boolean;
    failed: boolean;
    blocked: boolean;
    sizeLimited: boolean;
}

function openWorkspace(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('smt-workspace', 1);
        request.onupgradeneeded = () => request.result.createObjectStore(storeName);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function readWorkspace<State>(db: IDBDatabase, account: string): Promise<StoredWorkspace<State> | undefined> {
    return new Promise((resolve, reject) => {
        const request = db.transaction(storeName).objectStore(storeName).get(account);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function writeWorkspace<State>(db: IDBDatabase, account: string, record: StoredWorkspace<State>): Promise<StoredWorkspace<State>> {
    const saved = { ...record, revision: record.revision + 1 };
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.get(account);
        let conflict = false;
        request.onsuccess = () => {
            const current = request.result as StoredWorkspace<State> | undefined;
            if ((current?.revision ?? 0) !== record.revision) {
                conflict = true;
                transaction.abort();
                return;
            }
            store.put(saved, account);
        };
        transaction.oncomplete = () => resolve(saved);
        transaction.onabort = () => reject(new Error(conflict
            ? 'Another tab saved changes. Reload to open its latest workspace.'
            : 'This browser could not save the workspace.'));
    });
}

/** Session object URLs expire on reload. Recreate them from the stored attachment. */
function restoreAttachments<Value>(value: Value): Value {
    if (Array.isArray(value)) return value.map(restoreAttachments) as Value;
    if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value;
    const fields = value as Record<string, unknown>;
    if (fields.blob instanceof Blob) return { ...value, url: URL.createObjectURL(fields.blob) };
    return Object.fromEntries(Object.entries(fields).map(([key, item]) => [key, restoreAttachments(item)])) as Value;
}

export function workspaceAttachment(file: File) {
    return { url: URL.createObjectURL(file), blob: file };
}

function mergeCloud<State>(record: StoredWorkspace<State>, sections: CloudSections):
    StoredWorkspace<State> & { versions: CloudVersions; pending: WorkspaceSection[] } {
    const versions: CloudVersions = { ...record.versions };
    const pending = record.pending ?? workspaceSections.filter(key => Object.hasOwn(record.data, key));
    const downloaded: Record<string, unknown> = {};
    for (const name of workspaceSections) {
        const section = sections[name];
        if (!section || pending.includes(name)) continue;
        downloaded[name] = decodeWorkspaceSection(section.content);
        versions[name] = section.version;
    }
    return { ...record, data: { ...record.data, ...downloaded as Partial<State> }, versions, pending };
}

export function useBrowserWorkspace<State extends Record<string, unknown>>(account: string | undefined,
    initialize: () => State, project: (state: State, changed: Partial<State>) => Partial<State>, cloud: boolean, setupId?: string) {
    const announceSave = useSaveFeedback();
    const [state, setState] = useState(initialize);
    const [readyAccount, setReadyAccount] = useState<string>();
    const [status, setStatus] = useState<SaveStatus>('loading');
    const [error, setError] = useState('');
    const [conflicts, setConflicts] = useState<WorkspaceSection[]>([]);
    const session = useRef<WorkspaceSession<State>>(undefined);
    const latest = useRef(state);
    const projection = useRef(project);

    useEffect(() => {
        if (!account) return;
        let active = true;
        let db: IDBDatabase | undefined;
        setReadyAccount(undefined);
        setStatus('loading');
        setError('');
        setConflicts([]);
        (async () => {
            try {
                db = await openWorkspace();
                if (!active) { db.close(); return; }
                const stored = await readWorkspace<State>(db, account);
                let record: StoredWorkspace<State> = stored ?? { revision: 0, data: {} };
                let offlineMessage = '';
                if (cloud) {
                    try {
                        const remote = await openCloudWorkspace(setupId);
                        if (!active) return;
                        const merged = mergeCloud<State>(record, remote);
                        // Save the cloud base and migration queue before allowing new local edits.
                        const downloaded = workspaceSections.some(key => merged.versions[key] !== record.versions?.[key]);
                        const migrated = !record.pending && merged.pending.length > 0;
                        record = downloaded || migrated ? await writeWorkspace<State>(db, account, merged) : merged;
                    } catch (cause) {
                        if (stored) record = { ...record, pending: record.pending ??
                            workspaceSections.filter(key => Object.hasOwn(record.data, key)) };
                        offlineMessage = cause instanceof Error ? cause.message : 'Cloudflare is unavailable.';
                    }
                }
                if (!active) return;
                const data = { ...initialize(), ...restoreAttachments(record.data) };
                session.current = { db, account, setupId, record, confirmed: data, saving: false, failed: false, blocked: false, sizeLimited: false };
                setState(data);
                setError(offlineMessage);
                setStatus(offlineMessage ? 'offline' : 'ready');
            } catch {
                if (!active) return;
                setError('This browser could not open saved workspace data. Reload or check site storage.');
                setStatus('error');
            } finally {
                if (active) setReadyAccount(account);
            }
        })();
        return () => {
            active = false;
            db?.close();
            if (session.current?.account === account) session.current = undefined;
        };
    }, [account, cloud, setupId, initialize]);

    const flush = useCallback(async () => {
        const current = session.current;
        if (!current || current.saving || current.failed) return;
        const update = latest.current;
        const changed = workspaceSections.filter(key => update[key] !== current.confirmed[key]);
        if (!changed.length && (!cloud || !current.record.pending?.length || current.blocked || current.sizeLimited)) return;
        current.saving = true;
        if (!current.blocked) announceSave('Workspace', 'saving', cloud ? 'Syncing your workspace to Cloudflare.' : 'Saving your workspace in this browser.');
        let phase: 'browser' | 'cloud' = 'browser';
        try {
            if (changed.length) {
                current.sizeLimited = false;
                const changes = Object.fromEntries(changed.map(key => [key, update[key]])) as Partial<State>;
                const data = { ...current.record.data, ...projection.current(update, changes) };
                const pending = cloud ? [...new Set([...(current.record.pending ?? []), ...changed])] : undefined;
                if (!current.blocked) setStatus('saving');
                current.record = await writeWorkspace(current.db, current.account, { ...current.record, data, pending });
                current.confirmed = update;
            }
            if (session.current !== current || current.blocked) return;
            const pending = current.record.pending ?? [];
            if (cloud && pending.length) {
                phase = 'cloud';
                setStatus('saving');
                const sections: CloudSections = {};
                for (const key of pending) {
                    sections[key] = { version: current.record.versions?.[key] ?? 0,
                        content: await encodeWorkspaceSection(current.record.data[key]) };
                }
                const versions = await updateCloudWorkspace(sections, current.setupId);
                phase = 'browser';
                current.record = await writeWorkspace(current.db, current.account, {
                    ...current.record, versions: { ...current.record.versions, ...versions }, pending: [],
                });
            }
            if (session.current === current) {
                setError('');
                setStatus('ready');
                if (current.confirmed === latest.current) {
                    announceSave('Workspace', 'saved', cloud ? 'Your workspace is synced to Cloudflare.' : 'Your workspace is saved in this browser.');
                }
            }
        } catch (cause) {
            if (session.current !== current) return;
            const message = cause instanceof Error ? cause.message : 'Unable to save workspace.';
            setError(message);
            announceSave('Workspace', phase === 'browser' ? 'error' : 'offline',
                phase === 'browser' ? message : `Your changes are still in this browser. ${message}`);
            if (phase === 'browser') {
                current.failed = true;
                setStatus('error');
            } else if (cause instanceof WorkspaceCloudError && cause.status === 409) {
                current.blocked = true;
                setConflicts(cause.conflicts);
                setStatus('conflict');
            } else {
                current.sizeLimited = cause instanceof WorkspaceCloudError && cause.status === 413;
                setStatus('offline');
            }
        } finally {
            current.saving = false;
            if (session.current === current && current.confirmed !== latest.current && !current.failed) void flush();
        }
    }, [cloud, announceSave]);

    useLayoutEffect(() => { projection.current = project; }, [project]);
    useLayoutEffect(() => {
        latest.current = state;
        if (account && readyAccount === account) void flush();
    }, [account, readyAccount, state, flush]);

    useEffect(() => {
        if (!cloud || !readyAccount) return;
        const retry = () => { if (document.visibilityState === 'visible') void flush(); };
        const timer = window.setInterval(retry, 15_000);
        window.addEventListener('online', retry);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener('online', retry);
        };
    }, [cloud, readyAccount, flush]);

    useEffect(() => {
        if (!['saving', 'error', 'offline', 'conflict'].includes(status)) return;
        const warn = (event: BeforeUnloadEvent) => {
            if (!session.current || session.current.confirmed === latest.current) return;
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [status]);

    async function resolveConflict(keepBrowser: boolean) {
        const current = session.current;
        if (!current || current.saving || current.failed || !conflicts.length) return;
        current.saving = true;
        setStatus('saving');
        try {
            const remote = await openCloudWorkspace(current.setupId);
            if (session.current !== current) return;
            if (latest.current !== current.confirmed) {
                setStatus('conflict');
                return;
            }
            const record = mergeCloud({
                ...current.record,
                pending: keepBrowser ? current.record.pending : current.record.pending?.filter(key => !conflicts.includes(key)),
            }, remote);
            if (keepBrowser) {
                for (const key of conflicts) record.versions[key] = remote[key]?.version ?? 0;
            }
            current.record = await writeWorkspace(current.db, current.account, record);
            if (session.current !== current) return;
            current.blocked = false;
            // Reload to reapply the authoritative shared academic settings as well.
            window.location.reload();
        } catch (cause) {
            if (session.current !== current) return;
            setError(cause instanceof Error ? cause.message : 'Unable to resolve workspace conflicts.');
            setStatus('conflict');
        } finally {
            current.saving = false;
            if (session.current === current && latest.current !== current.confirmed) void flush();
        }
    }

    return { state, setState, status, error, conflicts, resolveConflict, ready: !account || readyAccount === account };
}

export function useWorkspaceField<State, Key extends keyof State>(state: State,
    setState: Dispatch<SetStateAction<State>>, key: Key): [State[Key], Dispatch<SetStateAction<State[Key]>>] {
    const set = useCallback((action: SetStateAction<State[Key]>) => {
        setState(previous => {
            const value = typeof action === 'function' ? (action as (value: State[Key]) => State[Key])(previous[key]) : action;
            return Object.is(value, previous[key]) ? previous : { ...previous, [key]: value };
        });
    }, [key, setState]);
    return [state[key], set];
}

export async function clearBrowserWorkspace(account: string) {
    const db = await openWorkspace();
    try {
        await new Promise<void>((resolve, reject) => {
            const transaction = db.transaction(storeName, 'readwrite');
            transaction.objectStore(storeName).delete(account);
            transaction.oncomplete = () => resolve();
            transaction.onabort = () => reject(transaction.error);
        });
    } finally {
        db.close();
    }
}
