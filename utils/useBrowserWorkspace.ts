import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

const storeName = 'workspaces';
interface StoredWorkspace<State> {
    revision: number;
    data: Partial<State>;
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

function writeWorkspace<State>(db: IDBDatabase, account: string, revision: number,
    changes: Partial<State>): Promise<number> {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.get(account);
        let conflict = false;
        request.onsuccess = () => {
            const current = request.result as StoredWorkspace<State> | undefined;
            if ((current?.revision ?? 0) !== revision) {
                conflict = true;
                transaction.abort();
                return;
            }
            store.put({ revision: revision + 1, data: { ...current?.data, ...changes } }, account);
        };
        transaction.oncomplete = () => resolve(revision + 1);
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

export function useBrowserWorkspace<State extends Record<string, unknown>>(account: string | undefined,
    initialize: () => State, project: (state: State, changed: Partial<State>) => Partial<State>) {
    const [state, setState] = useState(initialize);
    const [readyAccount, setReadyAccount] = useState<string>();
    const [status, setStatus] = useState<'loading' | 'ready' | 'saving' | 'error'>('loading');
    const [error, setError] = useState('');
    const session = useRef<{ db: IDBDatabase; account: string; revision: number; confirmed: State; saving: boolean; failed: boolean }>(undefined);
    const latest = useRef(state);
    const initial = useRef(initialize);
    const projection = useRef(project);

    useEffect(() => {
        if (!account) return;
        let active = true;
        let db: IDBDatabase | undefined;
        setReadyAccount(undefined);
        setStatus('loading');
        setError('');
        (async () => {
            try {
                db = await openWorkspace();
                if (!active) { db.close(); return; }
                const stored = await readWorkspace<State>(db, account);
                if (!active) return;
                const data = { ...initial.current(), ...restoreAttachments(stored?.data) };
                session.current = { db, account, revision: stored?.revision ?? 0, confirmed: data, saving: false, failed: false };
                setState(data);
                setStatus('ready');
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
    }, [account]);

    const flush = useCallback(async () => {
        const current = session.current;
        if (!current || current.saving || current.failed) return;
        const update = latest.current;
        const changes = Object.fromEntries(Object.keys(update).filter(key => update[key] !== current.confirmed[key])
            .map(key => [key, update[key]])) as Partial<State>;
        if (!Object.keys(changes).length) return;
        const savedChanges = projection.current(update, changes);
        current.saving = true;
        setStatus('saving');
        try {
            current.revision = await writeWorkspace(current.db, current.account, current.revision, savedChanges);
            if (session.current !== current) return;
            current.confirmed = update;
            setStatus('ready');
        } catch (cause) {
            if (session.current !== current) return;
            current.failed = true;
            setStatus('error');
            setError(cause instanceof Error ? cause.message : 'This browser could not save the workspace.');
        } finally {
            current.saving = false;
        }
        if (session.current === current && latest.current !== update && !current.failed) void flush();
    }, []);

    useLayoutEffect(() => {
        latest.current = state;
        projection.current = project;
        if (account && readyAccount === account) void flush();
    }, [account, readyAccount, state, project, flush]);

    useEffect(() => {
        if (status !== 'saving' && status !== 'error') return;
        const warn = (event: BeforeUnloadEvent) => {
            if (!session.current || session.current.confirmed === latest.current) return;
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [status]);

    return { state, setState, status, error, ready: !account || readyAccount === account };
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
