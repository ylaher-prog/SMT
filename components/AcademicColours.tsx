import React, { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSaveFeedback } from './SaveFeedback';
import { academicColourKey, academicColourPattern, academicColoursPath, displayColour, type AcademicColourKind, type AcademicPalette } from '../utils/academicColours';

const emptyPalette: AcademicPalette = {};
const PaletteContext = createContext({
    palette: emptyPalette,
    available: false,
    curriculumAliases: {} as Record<string, string>,
    save: async (_kind: AcademicColourKind, _value: string, _colour: string | null) => {},
});

export const AcademicColoursProvider: React.FC<{ tenant: string; children: ReactNode; curriculumAliases?: Record<string, string> }> = ({ tenant, children, curriculumAliases = {} }) => {
    const announceSave = useSaveFeedback();
    const hosted = import.meta.env.PROD;
    const localKey = `smt-academic-colours:${tenant}`;
    const url = `${academicColoursPath}?tenant=${encodeURIComponent(tenant)}`;
    const [palette, setPalette] = useState<AcademicPalette>(() => {
        if (hosted) return emptyPalette;
        try { return JSON.parse(localStorage.getItem(localKey) ?? '{}') ?? {}; } catch { return emptyPalette; }
    });
    const [available, setAvailable] = useState(!hosted);
    const revision = useRef(0);
    useEffect(() => {
        if (!hosted) return;
        const controller = new AbortController();
        async function refresh() {
            const started = revision.current;
            try {
                const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
                if (!response.ok || response.redirected) return;
                const saved = await response.json();
                if (controller.signal.aborted || started !== revision.current) return;
                setPalette(saved);
                setAvailable(true);
            } catch {
                // The portal remains usable with uncoloured labels if the palette is temporarily unavailable.
            }
        }
        void refresh();
        window.addEventListener('focus', refresh);
        return () => {
            window.removeEventListener('focus', refresh);
            controller.abort();
        };
    }, [hosted, url]);

    async function save(kind: AcademicColourKind, value: string, colour: string | null) {
        try {
            announceSave('Academic colours', 'saving', 'Saving the academic colour.');
            if (!value.trim() || (colour && !academicColourPattern.test(colour))) throw new Error('Enter a valid six-digit hex colour.');
            if (!hosted) {
                const next = { ...palette };
                const key = academicColourKey(kind, value);
                if (colour) next[key] = colour;
                else delete next[key];
                localStorage.setItem(localKey, JSON.stringify(next));
                setPalette(next);
                announceSave('Academic colours', 'saved', 'Academic colour saved.');
                return;
            }
            revision.current++;
            const response = await fetch(url, {
                method: 'PUT', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ kind, value, colour }),
            });
            if (response.redirected || response.status === 401) throw new Error('Sign in again to save the colour.');
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'The colour could not be saved.');
            revision.current++;
            setPalette(result);
            announceSave('Academic colours', 'saved', 'Academic colour saved.');
        } catch (cause) {
            announceSave('Academic colours', 'error', cause instanceof Error ? cause.message : 'The academic colour could not be saved.');
            throw cause;
        }
    }

    return <PaletteContext.Provider value={{ palette, available, save, curriculumAliases }}>{children}</PaletteContext.Provider>;
};

export const useAcademicPalette = () => useContext(PaletteContext);

export function useAcademicColour(kind: AcademicColourKind, value: string) {
    const { palette, curriculumAliases } = useAcademicPalette();
    return displayColour(palette, kind, kind === 'curriculum' ? curriculumAliases[value] ?? value : value);
}

/** Use for curriculum, delivery mode, and phase labels so new views inherit the school palette. */
export function AcademicColourLabel({ kind, value, children, fallback }: { kind: AcademicColourKind; value: string; children: ReactNode; fallback?: string }) {
    const colour = useAcademicColour(kind, value) ?? fallback;
    if (!colour) return <>{children}</>;
    return <span data-academic-colour={colour} className="inline-flex max-w-full items-center gap-1.5 rounded-md border px-1.5 py-0.5 align-middle"
        style={{ borderColor: `color-mix(in srgb, ${colour} 40%, transparent)`, backgroundColor: `color-mix(in srgb, ${colour} 12%, transparent)` }}>
        <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/30" style={{ backgroundColor: colour }} />
        <span className="min-w-0 break-words">{children}</span>
    </span>;
}
