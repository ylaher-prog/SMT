import { classSubjects, periodLimits, programmeModes, setupYear, splitValues, type ProgrammeRule, type SetupData } from './academicSetup2027';

export function prefillProgrammeRules(data: SetupData, restoredCodes?: ReadonlySet<string>) {
    const curriculumIds = new Map(data.curricula.map(row => [row.CurriculumName, row.ID]));
    const knownGrades = new Set(data.grades.map(row => row.Grade));
    const rules = new Map((data.programmeRules ?? []).map(rule => [rule.curriculumId, rule]));
    const supportedModes = new Map(data.subjects.map(row => [row.CourseCode, periodLimits(row.Periods)]));
    const groupedModes = new Map<string, Map<string, string[]>>();
    const awaitingGrade = new Set(data.programmes.filter(row => row.AcademicYear === setupYear && !row.Grade).map(row => row.Curriculum));
    const duplicateCurricula = new Set<string>();
    const observedGrades = new Set<string>();
    for (const row of data.programmes) {
        if (row.AcademicYear !== setupYear || !row.Grade) continue;
        const key = JSON.stringify([row.Curriculum, row.Grade]);
        if (observedGrades.has(key)) duplicateCurricula.add(row.Curriculum);
        observedGrades.add(key);
    }
    const classesByProgramme = new Map<string, SetupData['groups']>();
    for (const group of data.groups) {
        const classes = classesByProgramme.get(group.Programme) ?? [];
        classes.push(group);
        classesByProgramme.set(group.Programme, classes);
    }

    let linkedProgrammes = 0;
    const programmes = data.programmes.map(programme => {
        if (programme.AcademicYear !== setupYear || !curriculumIds.has(programme.Curriculum) || !knownGrades.has(programme.Grade) ||
            splitValues(programme.SubjectCodes).length) return programme;
        const matches = data.subjects.filter(subject =>
            splitValues(subject.Curricula).includes(programme.Curriculum) && splitValues(subject.Grades).includes(programme.Grade),
        );
        if (!matches.length) return programme;
        linkedProgrammes++;
        return {
            ...programme, SubjectCodes: matches.map(row => row.CourseCode).join(';'),
            SubjectNames: matches.map(row => row.CourseSubjectName).join(';'),
        };
    });

    for (const programme of programmes) {
        if (programme.AcademicYear !== setupYear || !knownGrades.has(programme.Grade)) continue;
        const curriculumId = curriculumIds.get(programme.Curriculum);
        if (!curriculumId) continue;
        const existingRule = rules.get(curriculumId);
        if (existingRule && (!restoredCodes?.has(programme.Code) || existingRule.grades.some(row => row.grade === programme.Grade))) continue;
        if (!existingRule && (duplicateCurricula.has(programme.Curriculum) || (restoredCodes && awaitingGrade.has(programme.Curriculum)))) continue;
        const subjects = classSubjects(undefined, programme);
        const supported = data.modes.map(row => row.Mode).filter(mode =>
            subjects.length > 0 && subjects.every(code => (supportedModes.get(code)?.get(mode) ?? 0) > 0),
        );
        const classModes = (classesByProgramme.get(programme.Code) ?? []).map(group => group.Mode);
        // An existing class establishes its mode when the archive has no period evidence.
        // If periods are available but conflict with class choices, leave the rule for review.
        const hasPeriods = subjects.some(code => supportedModes.get(code)?.size);
        const available = restoredCodes && !hasPeriods ? [...new Set(classModes)] :
            classModes.every(mode => supported.includes(mode)) ? supported : [];
        const grades = groupedModes.get(curriculumId) ?? new Map<string, string[]>();
        const prior = grades.get(programme.Grade);
        grades.set(programme.Grade, prior ? prior.filter(mode => available.includes(mode)) : available);
        groupedModes.set(curriculumId, grades);
    }

    let filled = 0;
    let needsReview = 0;
    for (const [curriculumId, grades] of groupedModes) {
        const additions = [...grades].map(([grade, modes]) => {
            if (modes.length) filled++;
            else needsReview++;
            return { grade, modes };
        });
        rules.set(curriculumId, { curriculumId, grades: [...(rules.get(curriculumId)?.grades ?? []), ...additions] });
    }
    const next = groupedModes.size || linkedProgrammes
        ? { ...data, programmes, programmeRules: [...rules.values()] }
        : data;
    return { data: next, filled, needsReview, linkedProgrammes };
}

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

export function restoreProgrammeGrades(data: SetupData) {
    const gradesByKey = new Map<string, string[]>();
    for (const { Grade } of data.grades) {
        const described = describedGradeKeys(Grade);
        for (const key of new Set(described.length ? described : [normalizeGrade(Grade.trim())])) {
            gradesByKey.set(key, [...(gradesByKey.get(key) ?? []), Grade]);
        }
    }
    const existing = new Set(data.programmes.filter(row => row.AcademicYear === setupYear && row.Grade)
        .map(row => JSON.stringify([row.Curriculum, row.Grade])));
    const proposed = new Map<string, { grade: string; key: string }>();
    const counts = new Map<string, number>();
    const review: { code: string; reason: string }[] = [];

    for (const programme of data.programmes) {
        if (programme.AcademicYear !== setupYear || programme.Grade) continue;
        const name = normalizeGrade(programme.ProgramName.trim());
        const keys = new Set(gradesByKey.has(name) ? [name] : describedGradeKeys(programme.ProgramName));
        for (const code of [programme.SourceCode, programme.Code]) {
            const exam = code && codedLevel.exec(code);
            if (exam) {
                keys.add(`${exam[1].toUpperCase() === 'GCSE' ? 'IG' : 'AS'}${exam[2]}`);
                continue;
            }
            const match = code && (codedGradeLabel.exec(code) ?? codedGrade.exec(code));
            if (match) keys.add(normalizeGrade(match[1]));
        }
        const candidates = keys.size === 1 ? gradesByKey.get([...keys][0]) ?? [] : [];
        if (candidates.length !== 1) {
            review.push({ code: programme.Code, reason: keys.size > 1 || candidates.length > 1 ?
                'More than one possible grade' : 'No matching grade in Base Items' });
            continue;
        }
        const grade = candidates[0];
        const modes = programmeModes(data, { ...programme, Grade: grade });
        if (modes?.length && data.groups.some(group => group.Programme === programme.Code && !modes.includes(group.Mode))) {
            review.push({ code: programme.Code, reason: 'An existing class uses a mode outside the saved rule' });
            continue;
        }
        const key = JSON.stringify([programme.Curriculum, grade]);
        proposed.set(programme.Code, { grade, key });
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    const matches: { code: string; grade: string }[] = [];
    const programmes = data.programmes.map(programme => {
        const match = proposed.get(programme.Code);
        if (!match) return programme;
        if (existing.has(match.key) || counts.get(match.key) !== 1) {
            review.push({ code: programme.Code, reason: 'Another programme uses or matches this curriculum and grade' });
            return programme;
        }
        matches.push({ code: programme.Code, grade: match.grade });
        return { ...programme, Grade: match.grade };
    });
    const matchedCodes = new Set(matches.map(match => match.code));
    const result = prefillProgrammeRules(matches.length ? { ...data, programmes } : data, matchedCodes);
    return { ...result, matches, review };
}
