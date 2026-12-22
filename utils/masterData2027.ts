import { collectionNames, setupCollections, splitValues, type SetupData, type SetupRow } from './academicSetup2027';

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

    const data = { ...current };
    let duplicates = 0;
    for (const name of archiveSections) {
        const { fields, primary, section } = setupCollections[name];
        const [header, ...rows] = sections.get(section!) ?? [];
        const columns = Object.keys(fields);
        const required = name === 'subjects' ? columns.filter(column => column !== 'Periods') : columns;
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
                merged.set(key, { ...merged.get(key), ...row });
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
    return { data, duplicates };
}

export function writeMasterData(data: SetupData) {
    const quote = (value = '') => `"${value.replace(/"/g, '""')}"`;
    return archiveSections.map(name => {
        const { fields, section } = setupCollections[name];
        const columns = Object.keys(fields);
        return [`[${section}]`, columns.join(','), ...data[name].map(row => columns.map(column => quote(row[column])).join(','))].join('\n');
    }).join('\n\n');
}
