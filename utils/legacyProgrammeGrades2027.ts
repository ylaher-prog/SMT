import { configuredSetupYear, type ProgrammeRule, type SetupData } from './academicSetup2027';

// QOA programme codes use the grade before Y27. Use the Grade side of a
// combined Grade/Year label, since the two numbers describe the same cohort.
const gradeToken = 'RR|0?R|0?1[0-3]|0?[1-9]';
const namedGrade = new RegExp(`\\bgrade\\s+(${gradeToken})\\b`, 'gi');
const codedGrade = new RegExp(`-(IG[12]|AS[12]|${gradeToken})-Y27(?:-\\d+)?$`, 'i');
const codedGradeLabel = new RegExp(`-GRADE-(${gradeToken})(?:-YEAR-\\d+|-PREK)?-Y27(?:-\\d+)?$`, 'i');
const codedLevel = /-INTERNATIONAL-(GCSE|AS-LEVELS?)-YEAR-([12])-Y27(?:-\d+)?$/i;
const level = /\b(?:international\s+)?(i?gcse|i?as\s+levels?)\s+year\s+([12])\b/i;
const shortLevel = /\b(?:IG|AS)[12]\b/gi;
const normalizeGrade = (grade: string) => grade.toUpperCase().replace(/^0/, '');

function describedGradeKeys(label: string) {
    const exam = level.exec(label);
    if (exam) return [`${/gcse/i.test(exam[1]) ? 'IG' : 'AS'}${exam[2]}`];
    const short = [...label.matchAll(shortLevel)].map(match => match[0].toUpperCase());
    if (short.length) return short;
    return [...label.matchAll(namedGrade)].map(match => normalizeGrade(match[1]));
}

export function restoreLegacyProgrammeGrades(data: SetupData, curriculum: string, rule: ProgrammeRule): SetupData {
    const gradesByKey = new Map<string, string[]>();
    for (const { Grade } of data.grades) {
        const described = describedGradeKeys(Grade);
        for (const key of new Set(described.length ? described : [normalizeGrade(Grade.trim())])) {
            gradesByKey.set(key, [...(gradesByKey.get(key) ?? []), Grade]);
        }
    }
    const programmes = data.programmes.filter(row => row.AcademicYear === configuredSetupYear(data) && row.Curriculum === curriculum);
    const occupied = new Set(programmes.map(row => row.Grade).filter(Boolean));
    const configuredGrades = new Set(rule.grades.map(row => row.grade));
    const programmesWithClasses = new Set(data.groups.map(row => row.Programme));
    const proposals = new Map<string, string>();
    const counts = new Map<string, number>();

    for (const row of programmes) {
        if (row.Grade) continue;
        const name = normalizeGrade(row.ProgramName.trim());
        const keys = new Set(gradesByKey.has(name) ? [name] : describedGradeKeys(row.ProgramName));
        for (const code of [row.SourceCode, row.Code]) {
            const exam = code && codedLevel.exec(code);
            if (exam) {
                keys.add(`${exam[1].toUpperCase() === 'GCSE' ? 'IG' : 'AS'}${exam[2]}`);
                continue;
            }
            const match = code && (codedGradeLabel.exec(code) ?? codedGrade.exec(code));
            if (match) keys.add(normalizeGrade(match[1]));
        }
        const grades = keys.size === 1 ? gradesByKey.get([...keys][0]) ?? [] : [];
        if (grades.length !== 1 || occupied.has(grades[0])) continue;
        const grade = grades[0];
        counts.set(grade, (counts.get(grade) ?? 0) + 1);
        if (configuredGrades.has(grade) || !programmesWithClasses.has(row.Code)) proposals.set(row.Code, grade);
    }

    const assignments = new Map([...proposals].filter(([, grade]) => counts.get(grade) === 1));
    return assignments.size ? { ...data, programmes: data.programmes.map(row => {
        const grade = assignments.get(row.Code);
        return grade ? { ...row, Grade: grade } : row;
    }) } : data;
}
