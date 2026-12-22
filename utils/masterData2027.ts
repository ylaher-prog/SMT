import { mergeSubjectPeriods, subjectPeriodHeaders, subjectPeriodRows, writeCsvRows } from './subjectPeriods2027';
import { collectionNames, setupCollections, setupYear, splitValues, synchronizeProgrammes, type ProgrammeRule, type SetupData, type SetupRow } from './academicSetup2027';

export function readCsv(text: string) {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;
    const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n';
    for (let index = 0; index < input.length; index++) {
        const character = input[index];
        if (character === '"' && quoted && input[index + 1] === '"') {
            field += '"';
            index++;
        } else if (character === '"' && (quoted || !field)) {
            quoted = !quoted;
        } else if (!quoted && (character === ',' || character === '\n')) {
            row.push(field.trim());
            field = '';
            if (character === '\n') {
                if (row.some(Boolean) && !row[0].startsWith('#')) rows.push(row);
                row = [];
            }
        } else {
            field += character;
        }
    }
    if (quoted) throw new Error('A quoted CSV field is incomplete.');
    return rows;
}

const archiveSections = collectionNames.filter(name => setupCollections[name].section);
const normalizeCode = (code: string) => code.toLowerCase();
const ruleSection = 'PROGRAMME_RULES';
const periodSection = 'SUBJECT_PERIODS';
const ruleHeader = ['CurriculumId', 'Grade', 'Modes'];

export function readMasterData(csv: string, current: SetupData) {
    const sections = new Map<string, string[][]>();
    let currentSection: string[][] | undefined;
    for (const row of readCsv(csv)) {
        const section = row.length === 1 && /^\[([A-Z_]+)\]$/.exec(row[0]);
        if (section) {
            if (sections.has(section[1])) throw new Error(`Duplicate CSV section ${section[1]}.`);
            currentSection = [];
            sections.set(section[1], currentSection);
        } else {
            currentSection?.push(row);
        }
    }

    let data = { ...current };
    let duplicates = 0;
    for (const name of archiveSections) {
        const { fields, primary, section } = setupCollections[name];
        const [header, ...rows] = sections.get(section!) ?? [];
        const columns = Object.keys(fields);
        const required = columns.filter(column => column !== 'Periods' && column !== 'SourceCode');
        if (!header || new Set(header).size !== header.length || header.some(column => !columns.includes(column)) ||
            !required.every(column => header.includes(column))) {
            throw new Error(`Check the column headings in the ${section} section.`);
        }

        const merged = new Map(current[name].map(row => [normalizeCode(row[primary]), row]));
        const imported = new Map<string, SetupRow>();
        for (const values of rows) {
            if (values.length !== header.length) throw new Error(`Check the CSV columns for ${values[0]} in ${section}.`);
            const row = Object.fromEntries(header.map((field, index) => [field, values[index]]));
            const key = normalizeCode(row[primary]);
            if (!key) throw new Error(`An entry in ${section} is missing its code or name.`);
            const duplicate = imported.get(key);
            if (duplicate) {
                if (columns.some(column => duplicate[column] !== row[column])) {
                    throw new Error(`The CSV has conflicting entries for ${row[primary]} in ${section}.`);
                }
                duplicates++;
            } else {
                imported.set(key, row);
                const stored = merged.get(key);
                if (name === 'programmes' && row.AcademicYear === setupYear) {
                    const matches = [...merged.values()].filter(programme => programme.AcademicYear === setupYear &&
                        programme.Curriculum === row.Curriculum && programme.Grade === row.Grade);
                    if (stored && (stored.AcademicYear !== row.AcademicYear || stored.Curriculum !== row.Curriculum || stored.Grade !== row.Grade)) {
                        throw new Error(`Programme code ${row.Code} already belongs to a different year, curriculum, or grade.`);
                    }
                    if (!stored && matches.length === 1) {
                        const existing = matches[0];
                        merged.set(normalizeCode(existing.Code), { ...existing, ...row, Code: existing.Code, SourceCode: row.Code });
                        continue;
                    }
                }
                merged.set(key, { ...stored, ...row });
            }
        }
        data[name] = [...merged.values()];
    }

    const grades = new Set(data.grades.map(row => row.Grade));
    data.subjects = data.subjects.map(row => ({
        ...row,
        Grades: [...new Set(splitValues(row.Grades).map(grade => {
            const unpadded = grade.replace(/^0+(?=\d+$)/, '');
            return !grades.has(grade) && grades.has(unpadded) ? unpadded : grade;
        }))].join(';'),
    }));

    const subjects = new Map(data.subjects.map(row => [normalizeCode(row.CourseCode), row.CourseCode]));
    data.programmes = data.programmes.map(row => ({
        ...row,
        SubjectCodes: [...new Set(splitValues(row.SubjectCodes).map(code => subjects.get(normalizeCode(code)) ?? code))].join(';'),
    }));
    if (sections.has(periodSection)) {
        const [header, ...rows] = sections.get(periodSection)!;
        if (JSON.stringify(header) !== JSON.stringify(subjectPeriodHeaders)) throw new Error('Check the Subject Periods CSV headings.');
        data = mergeSubjectPeriods(data, rows);
    }
    if (sections.has(ruleSection)) {
        const [header, ...rows] = sections.get(ruleSection)!;
        if (JSON.stringify(header) !== JSON.stringify(ruleHeader)) throw new Error('Check the Programme Rules CSV headings.');
        const imported = new Map<string, ProgrammeRule>();
        for (const [curriculumId, grade, modeList, ...extra] of rows) {
            if (!curriculumId || modeList === undefined || extra.length || (!grade && modeList)) {
                throw new Error('Check the curriculum, grade, and modes in Programme Rules.');
            }
            const rule = imported.get(curriculumId) ?? { curriculumId, grades: [] };
            if (grade) rule.grades.push({ grade, modes: splitValues(modeList) });
            imported.set(curriculumId, rule);
        }
        data.programmeRules = [...(current.programmeRules ?? []).filter(rule => !imported.has(rule.curriculumId)), ...imported.values()];
    }
    return { data: synchronizeProgrammes(data), duplicates };
}

export function writeMasterData(data: SetupData) {
    const quote = (value = '') => `"${value.replace(/"/g, '""')}"`;
    const sections = archiveSections.map(name => {
        const { fields, section } = setupCollections[name];
        const columns = Object.keys(fields).filter(column => column !== 'Periods');
        return [`[${section}]`, columns.join(','), ...data[name].map(row => columns.map(column => quote(row[column])).join(','))].join('\n');
    });
    sections.push(`[${periodSection}]\n${writeCsvRows([subjectPeriodHeaders, ...subjectPeriodRows(data.subjects)])}`);
    if (data.programmeRules?.length) {
        const rows = data.programmeRules.flatMap(rule => rule.grades.length
            ? rule.grades.map(grade => [rule.curriculumId, grade.grade, grade.modes.join(';')])
            : [[rule.curriculumId, '', '']]);
        sections.push([`[${ruleSection}]`, ruleHeader.join(','), ...rows.map(row => row.map(quote).join(','))].join('\n'));
    }
    return sections.join('\n\n');
}
