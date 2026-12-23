import { useCallback, useEffect, useRef, useState } from 'react';
import { useSaveFeedback } from '../components/SaveFeedback';
import { academicSetupPath, type AcademicSetup, type SavedAcademicSetup } from './academicSetup';

async function readSetup(response: Response): Promise<SavedAcademicSetup> {
    if (response.redirected || response.status === 401) throw new Error('Sign in to SMT again to use the shared academic setup.');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'The shared academic setup is unavailable.');
    return data;
}

export function useAcademicSetup(enabled: boolean, applySetup: (settings: AcademicSetup) => void) {
    const announceSave = useSaveFeedback();
    const [saved, setSaved] = useState<SavedAcademicSetup>();
    const [busy, setBusy] = useState(enabled);
    const [error, setError] = useState('');
    const saving = useRef(false);
    const lastSavedDraft = useRef('');

    const load = useCallback(async (signal?: AbortSignal) => {
        setBusy(true);
        setError('');
        try {
            const data = await readSetup(await fetch(academicSetupPath, { cache: 'no-store', signal }));
            if (signal?.aborted) return;
            lastSavedDraft.current = '';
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

    const save = useCallback(async (setup: AcademicSetup) => {
        if (!saved || busy || saving.current) return;
        saving.current = true;
        announceSave('Senior Phase Settings', 'saving', 'Saving 2026 Senior Phase Settings.');
        setBusy(true);
        setError('');
        try {
            const data = await readSetup(await fetch(academicSetupPath, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ version: saved.version, setup }),
            }));
            lastSavedDraft.current = JSON.stringify(setup);
            setSaved(data);
            announceSave('Senior Phase Settings', 'saved', '2026 Senior Phase Settings saved.');
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Could not save the academic setup.';
            setError(message);
            announceSave('Senior Phase Settings', 'error', message);
        } finally {
            saving.current = false;
            setBusy(false);
        }
    }, [saved, busy, announceSave]);

    return { saved, busy, error, load, save, lastSavedDraft };
}
