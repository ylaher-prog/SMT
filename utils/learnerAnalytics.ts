export const learnerAnalyticsPage = '/learner-analytics';
export const learnerAnalyticsAdminPage = '/learner-analytics/access';
export const learnerAnalyticsPath = '/api/learner-analytics';
export const learnerAnalyticsAccessPath = `${learnerAnalyticsPath}/access`;
export const learnerAnalyticsAssets = '/learner-assets/';
export const learnerRefreshMs = 60_000;

export const curricula = [
    { name: 'Integrated Curriculum', short: 'Integrated', colour: '#cc0000', key: 'curr-ic' },
    { name: 'South African National Curriculum (CAPS)', short: 'CAPS', colour: '#6d9eeb', key: 'curr-caps' },
    { name: 'International Curriculum (British)', short: 'British', colour: '#674ea7', key: 'curr-brit' },
    { name: 'Islamic Studies', short: 'Islamic Studies', colour: '#6aa84f', key: 'curr-is' },
    { name: 'Quran Recitation', short: 'Quran Recitation', colour: '#93c47d', key: 'curr-qr' },
    { name: 'Alimiyya', short: 'Alimiyya', colour: '#ab8a3d', key: 'curr-alimiyya' },
    { name: 'Hifdh', short: 'Hifdh', colour: '#8d1d4b', key: 'curr-hifdh' },
];
export const phaseRows: [string, string[]][] = [
    ['Foundation Phase', ['RR/pre-K', 'R/K/Year 01', 'Grade 01/Year 02', 'Grade 02/Year 03', 'Grade 03/Year 04']],
    ['Intermediate Phase', ['Grade 04/Year 05', 'Grade 05/Year 06', 'Grade 06/Year 07']],
    ['Senior Phase', ['Grade 07/Year 08', 'Grade 08/Year 09', 'Grade 09']],
    ['FET', ['Grade 10', 'Grade 11', 'Grade 12']],
    ['IGCSE / AS', ['International GCSE Year 1', 'International GCSE Year 2', 'International AS Levels Year 1', 'International AS Levels Year 2']],
    ['Other', ['Year 01', 'Year 02', 'Year 03', 'Part Time', 'Full Time']],
];
export const modes = [
    { name: 'Live Classes', colour: '#0b2042' }, { name: 'Flipped Learning', colour: '#8d1d4b' },
    { name: 'Self-Paced', colour: '#ab8a3d' }, { name: 'Other', colour: '#a8b3c3' },
];
export const normalizeGrade = (value: unknown) => String(value ?? '').trim().replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ');
export const phaseOf = (grade: string) => phaseRows.find(([, grades]) => grades.includes(normalizeGrade(grade)))?.[0] ?? 'Other';
export const modeOf = (mode: string) => mode.startsWith('Flipped Learning') ? 'Flipped Learning' :
    mode === 'Live Classes' || mode === 'Self-Paced' ? mode : 'Other';

export interface LearnerGroup {
    id: string;
    group: string;
    curriculum: string;
    grade: string;
    mode: string;
    learners: number;
    male: number;
    female: number;
}

export interface LearnerSnapshot {
    rows: LearnerGroup[];
    lastSync: string;
    stale: boolean;
    scope: LearnerScope;
    quality?: { duplicateGroups: number; invalidRows: number };
}

export type LearnerScope = { role: 'smt' } | { role: 'phase'; phases: string[] };
export type LearnerGrant = LearnerScope & { email: string };
export const sumLearners = (rows: LearnerGroup[], field: 'learners' | 'male' | 'female' = 'learners') =>
    rows.reduce((sum, row) => sum + row[field], 0);

export function parseLearnerGroups(source: unknown[][]) {
    const groups = new Map<string, LearnerGroup>();
    let duplicateGroups = 0;
    let invalidRows = 0;
    const number = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
    for (const record of source) {
        if (!record.some(value => value !== '' && value != null)) continue;
        const [group, curriculum, grade, mode, learners, male, female, id] = record;
        if (!group || !curriculum || id === null || id === undefined || id === '') { invalidRows++; continue; }
        const key = String(id);
        if (groups.has(key)) { duplicateGroups++; continue; }
        groups.set(key, {
            id: key, group: String(group), curriculum: String(curriculum), grade: normalizeGrade(grade),
            mode: String(mode ?? ''), learners: number(learners), male: number(male), female: number(female),
        });
    }
    return { rows: [...groups.values()], quality: { duplicateGroups, invalidRows } };
}
