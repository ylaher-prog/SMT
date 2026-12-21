import { useCallback, useEffect, useState } from 'react';
import { academicSetupPath, type AcademicSetup, type SavedAcademicSetup } from './academicSetup';

async function readSetup(response: Response): Promise<SavedAcademicSetup> {
    if (response.redirected || response.status === 401) throw new Error('Sign in to SMT again to use the shared academic setup.');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The shared academic setup is unavailable.');
    return data;
}

export function useAcademicSetup(enabled: boolean, applySetup: (settings: AcademicSetup) => void) {
    const [saved, setSaved] = useState<SavedAcademicSetup>();
    const [busy, setBusy] = useState(enabled);
    const [error, setError] = useState('');

    const load = useCallback(async (signal?: AbortSignal) => {
        setBusy(true);
        setError('');
        try {
            const data = await readSetup(await fetch(academicSetupPath, { cache: 'no-store', signal }));
            if (signal?.aborted) return;
            applySetup(data.setup);
            setSaved(data);
        } catch (cause) {
            if (!signal?.aborted) setError(cause instanceof Error ? cause.message : 'Could not open the academic setup.');
        } finally {
            if (!signal?.aborted) setBusy(false);
        }
    }, [applySetup]);

    useEffect(() => {
        if (!enabled) return;
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, [enabled, load]);

    async function save(setup: AcademicSetup) {
        if (!saved || busy) return;
        setBusy(true);
        setError('');
        try {
            const data = await readSetup(await fetch(academicSetupPath, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ version: saved.version, setup }),
            }));
            applySetup(data.setup);
            setSaved(data);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Could not save the academic setup.');
        } finally {
            setBusy(false);
        }
    }

    return { saved, busy, error, load, save };
}
