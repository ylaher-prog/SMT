import { classSubjects, periodLimits, setupYear, splitValues, type ProgrammeRule, type SetupData } from './academicSetup2027';

export function prefillProgrammeRules(data: SetupData) {
    const curriculumIds = new Map(data.curricula.map(row => [row.CurriculumName, row.ID]));
    const knownGrades = new Set(data.grades.map(row => row.Grade));
    const rules = new Map((data.programmeRules ?? []).map(rule => [rule.curriculumId, rule]));
    const supportedModes = new Map(data.subjects.map(row => [row.CourseCode, periodLimits(row.Periods)]));
    const groupedModes = new Map<string, Map<string, string[]>>();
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
        if (!curriculumId || rules.has(curriculumId)) continue;
        const subjects = classSubjects(undefined, programme);
        const supported = data.modes.map(row => row.Mode).filter(mode =>
            subjects.length > 0 && subjects.every(code => (supportedModes.get(code)?.get(mode) ?? 0) > 0),
        );
        const classModes = (classesByProgramme.get(programme.Code) ?? []).map(group => group.Mode);
        // A discrepancy between the timetable evidence and an existing class needs review.
        const available = classModes.every(mode => supported.includes(mode)) ? supported : [];
        const grades = groupedModes.get(curriculumId) ?? new Map<string, string[]>();
        const prior = grades.get(programme.Grade);
        grades.set(programme.Grade, prior ? prior.filter(mode => available.includes(mode)) : available);
        groupedModes.set(curriculumId, grades);
    }

    let filled = 0;
    let needsReview = 0;
    const suggestions: ProgrammeRule[] = [...groupedModes].map(([curriculumId, grades]) => ({
        curriculumId,
        grades: [...grades].map(([grade, modes]) => {
            if (modes.length) filled++;
            else needsReview++;
            return { grade, modes };
        }),
    }));
    const next = suggestions.length || linkedProgrammes
        ? { ...data, programmes, programmeRules: [...rules.values(), ...suggestions] }
        : data;
    return { data: next, filled, needsReview, linkedProgrammes };
}
