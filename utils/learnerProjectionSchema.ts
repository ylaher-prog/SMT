import { z } from 'zod';

const label = z.string().trim().min(1).max(160);
const count = z.number().int().min(0).max(999999);
const cohort = z.object({ curriculum: label, grade: label, mode: label });
const snapshot = cohort.extend({ learners: count, destination: cohort.nullable().optional() });
export const assumption = cohort.extend({ growth: z.number().min(-100).max(10000), entrants: count, manual: count.optional() });
export const projectionSchema = z.object({
    sourceYear: z.number().int().min(2000).max(2199),
    baseline: z.array(snapshot).max(1000),
    assumptions: z.array(assumption).max(1000),
    useManual: z.boolean(),
    stage: z.enum(['draft', 'tentative', 'confirmed']),
});
export type LearnerProjection = z.infer<typeof projectionSchema>;
export type Cohort = z.infer<typeof cohort>;
export type Snapshot = z.infer<typeof snapshot>;
export type Assumption = z.infer<typeof assumption>;

export const saveProjectionSchema = z.object({
    version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1),
    projection: projectionSchema,
});
