import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { TeacherAllocation } from '../types';
import { sharedPlanPath, type SharedAllocationPlan } from './sharedAllocationPlan';

type PlanStatus = 'loading' | 'ready' | 'saving' | 'conflict' | 'error';

async function readPlan(response: Response): Promise<SharedAllocationPlan> {
    if (response.status === 401 || response.redirected) {
        throw new Error('Open SMT again and sign in before loading the shared plan.');
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'The shared plan is unavailable. Try again.');
    return result as SharedAllocationPlan;
}

export function useSharedAllocationPlan(
    enabled: boolean,
    groupIds: ReadonlySet<string>,
    settingsVersion: number | undefined,
    setAllocations: Dispatch<SetStateAction<TeacherAllocation[]>>,
) {
    const [plan, setPlan] = useState<SharedAllocationPlan>();
    const [status, setStatus] = useState<PlanStatus>(enabled ? 'loading' : 'ready');
    const [error, setError] = useState('');
    const [dirty, setDirty] = useState(false);
    const draft = useRef(false);
    const revision = useRef(0);
    const saving = useRef(false);
    const draftBase = useRef<SharedAllocationPlan>();
    const markChanged = () => {
        revision.current++;
        draft.current = true;
        setDirty(true);
        if (status !== 'conflict') setError('');
    };

    const load = useCallback(async ({ signal, resetDraft }: { signal?: AbortSignal; resetDraft?: boolean } = {}) => {
        setStatus('loading');
        setError('');
        try {
            const data = await readPlan(await fetch(sharedPlanPath, { cache: 'no-store', signal }));
            if (signal?.aborted) return;
            if (settingsVersion !== undefined && data.settingsVersion !== settingsVersion) {
                setStatus('error');
                setError('Academic Settings changed. Reload SMT to open the current plan.');
                return;
            }
            setPlan(data);
            if (draft.current && !resetDraft && draftBase.current?.version !== data.version) {
                setStatus('conflict');
                setError('Someone saved a newer plan. Your edits are still on this device. Open the latest plan before saving again.');
                return;
            }
            draftBase.current = data;
            if (!draft.current || resetDraft) {
                setAllocations(previous => [
                    ...previous.filter(allocation => !groupIds.has(allocation.classGroupId)),
                    ...data.allocations,
                ]);
                draft.current = false;
                setDirty(false);
            }
            setStatus('ready');
        } catch (cause) {
            if (signal?.aborted) return;
            setStatus('error');
            setError(cause instanceof Error && !(cause instanceof TypeError)
                ? cause.message : 'The shared plan could not be opened. Check your connection and sign-in, then try again.');
        }
    }, [groupIds, setAllocations, settingsVersion]);

    useEffect(() => {
        if (!enabled) return;
        const controller = new AbortController();
        void load({ signal: controller.signal });
        return () => controller.abort();
    }, [enabled, load]);

    const save = useCallback(async (allocations: TeacherAllocation[]): Promise<boolean> => {
        const base = draftBase.current;
        if (!base || status !== 'ready' || saving.current || base.settingsVersion !== settingsVersion) return false;
        saving.current = true;
        const submittedRevision = revision.current;
        setStatus('saving');
        setError('');
        try {
            const response = await fetch(sharedPlanPath, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ version: base.version, settingsVersion: base.settingsVersion, allocations }),
            });
            if (response.status === 409) {
                setStatus('conflict');
                const result = await response.json();
                setError(result.error || 'Someone saved a newer plan. Open the latest plan before saving again.');
                return false;
            }
            const saved = await readPlan(response);
            draftBase.current = saved;
            setPlan(saved);
            setStatus('ready');
            if (revision.current === submittedRevision) {
                draft.current = false;
                setDirty(false);
            }
            return true;
        } catch (cause) {
            setStatus('ready');
            setError(cause instanceof Error && !(cause instanceof TypeError)
                ? cause.message : 'The shared plan could not be saved. Check your connection and sign-in, then try again.');
            return false;
        } finally {
            saving.current = false;
        }
    }, [status, settingsVersion]);

    return { plan, status, error, dirty, markChanged, load, save };
}
