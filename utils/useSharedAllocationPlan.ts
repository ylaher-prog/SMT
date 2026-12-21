import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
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
            if (data.version > 0 || resetDraft) {
                setAllocations(previous => [
                    ...previous.filter(allocation => !groupIds.has(allocation.classGroupId)),
                    ...data.allocations,
                ]);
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

    async function save(allocations: TeacherAllocation[]): Promise<boolean> {
        if (!plan || status !== 'ready') return false;
        setStatus('saving');
        setError('');
        try {
            const response = await fetch(sharedPlanPath, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ version: plan.version, settingsVersion: plan.settingsVersion, allocations }),
            });
            if (response.status === 409) {
                setStatus('conflict');
                const result = await response.json();
                setError(result.error || 'Someone saved a newer plan. Open the latest plan before saving again.');
                return false;
            }
            setPlan(await readPlan(response));
            setStatus('ready');
            setDirty(false);
            return true;
        } catch (cause) {
            setStatus('ready');
            setError(cause instanceof Error && !(cause instanceof TypeError)
                ? cause.message : 'The shared plan could not be saved. Check your connection and sign-in, then try again.');
            return false;
        }
    }

    return { plan, status, error, dirty, markChanged: () => setDirty(true), load, save };
}
