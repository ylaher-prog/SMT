import { z } from 'zod';

export const academicColoursPath = '/api/academic-colours';
const academicColourKinds = ['curriculum', 'mode', 'phase'] as const;
export type AcademicColourKind = typeof academicColourKinds[number];
export type AcademicPalette = Record<string, string>;

export const academicColourPattern = /^#[0-9a-f]{6}$/i;
export const academicColourChange = z.object({
    kind: z.enum(academicColourKinds),
    value: z.string().trim().min(1).max(160),
    colour: z.string().regex(academicColourPattern).nullable(),
});

export function academicColourKey(kind: AcademicColourKind, value: string) {
    return `${kind}:${value.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

export function displayColour(palette: AcademicPalette, kind: AcademicColourKind, value: string) {
    const colour = palette[academicColourKey(kind, value)];
    return colour && academicColourPattern.test(colour) ? colour : undefined;
}
