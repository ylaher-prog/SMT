import { z } from 'zod';

const label = z.string().trim().min(1).max(160);
const count = z.number().int().min(0).max(999999);
const cohort = z.object({ curriculum: label, grade: label, mode: label });
export const historicYearSchema = z.number().int().min(2000).max(2199);
export const term3RowSchema = cohort.extend({ id: label, group: z.string().trim().max(160), learners: count.nullable(), year: historicYearSchema.optional() });
export type Term3Row = z.infer<typeof term3RowSchema>;
const snapshot = cohort.extend({ learners: count, destination: cohort.nullable().optional() });
const growth = z.number().min(-100).max(10000);
const fee = z.number().min(0).max(99999999);
export const learnerFee = cohort.extend({ fee });
export type LearnerFee = z.infer<typeof learnerFee>;
const yearKey = z.string().regex(/^2[01]\d{2}$/);
const annualInput = z.object({
    units: count.optional(),
    fee: fee.optional(),
    rollover: count.optional(),
    growth: growth.optional(),
});
export type AnnualInput = z.infer<typeof annualInput>;
export const assumption = cohort.extend({
    growth, entrants: count, manual: count.optional(), fee: fee.optional(),
    annual: z.record(yearKey, annualInput).optional(),
});
export const projectionSchema = z.object({
    sourceYear: historicYearSchema,
    projectionYear: historicYearSchema.optional(),
    baseline: z.array(snapshot).max(1000),
    term3: z.array(term3RowSchema).max(3000).optional(),
    assumptions: z.array(assumption).max(1000),
    feeSchedules: z.record(yearKey, z.array(learnerFee).max(1000)).optional(),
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
    confirmAllocation: z.literal(true).optional(),
});

export const applyGrowthSchema = saveProjectionSchema.extend({
    sourceId: z.string(),
    sourceVersion: z.number().int().nonnegative(),
});
export type ApplyGrowth = z.infer<typeof applyGrowthSchema>;
