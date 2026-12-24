import { importAiStudioSetup } from './aiStudioSetup2027';
import { classSubjects, nextSetupCode, periodLimits, phaseHeadTeachers, programmeAllowsMode, programmeModes, programmeRuleStatus, setupCollections, setupYear, splitValues, teacherFields, type CollectionName, type ProgrammeRule, type SetupData, type SetupRow } from './academicSetup2027';
import { hierarchyHeaders, hierarchyRoot, importHierarchy, reportingPositionLabels } from './hierarchy2027';
import { normalized, programmeCandidates } from './allocation2027';
import { combinedSubjectPeriodRows, mergeSubjectPeriods, writeCsvRows } from './subjectPeriods2027';
import { readCsv } from './readCsv';

const nativeImports = {
    groups: 'Class Groups', teachers: 'Teachers', allocations: 'Allocations',
} as const;

export function isNativeImport(name: CollectionName): name is keyof typeof nativeImports {
    return Object.hasOwn(nativeImports, name);
}

export const nativeImportLabel = (name: CollectionName) => isNativeImport(name)
    ? name === 'groups' ? 'Import Groups CSV' : `Import AI Studio ${nativeImports[name]} CSV` : undefined;

const subjectCsvFields = ['CourseCode', 'CourseSubjectName', 'Type', 'Curricula', 'Grades'];
const subjectHeaders = [...subjectCsvFields, 'Periods'];
const legacySubjectHeaders = [...subjectCsvFields, 'Mode', 'WeeklyPeriods', 'Team', 'TeamName', 'TeamLeader'];
const groupHeaders = ['Programme', 'Mode', 'GroupName', 'Learners'];
const groupExportHeaders = [...groupHeaders, 'GroupCode', 'Subjects'];
const programmeHeaders = ['Programme', 'Grade', 'Delivery modes', 'Curriculum', 'Programme code', 'Academic year',
    'Programme rules', 'Subjects', 'Subject codes', 'Subject names', 'Description', 'Imported programme code'];

export function writeSetupTableCsv(name: CollectionName, rows: SetupRow[], data?: SetupData) {
    if (name === 'teachers') {
        return writeCsvRows([teacherFields.map(field => setupCollections.teachers.fields[field]),
            ...rows.map(row => teacherFields.map(field => row[field] ?? ''))]);
    }
    if (name === 'phases') {
        const fields = Object.entries(setupCollections.phases.fields);
        return writeCsvRows([fields.map(([, label]) => label), ...rows.map(row => fields.map(([field]) => row[field] ?? ''))]);
    }
    if (name === 'positions') {
        const labels = reportingPositionLabels(data?.positions ?? rows);
        return writeCsvRows([hierarchyHeaders, ...rows.map(row => [row.Code, row.Name,
            row.Manager ? labels.get(row.Manager) ?? row.Manager : hierarchyRoot])]);
    }
    if (name === 'programmes') {
        return writeCsvRows([programmeHeaders, ...rows.map(row => [
            row.ProgramName, row.Grade ?? '', data ? programmeModes(data, row)?.join(';') ?? '' : '', row.Curriculum,
            row.Code, row.AcademicYear, data ? programmeRuleStatus(data, row) : '', String(splitValues(row.SubjectCodes).length),
            row.SubjectCodes ?? '', row.SubjectNames ?? '', row.Description ?? '', row.SourceCode ?? '',
        ])]);
    }
    if (name === 'groups') {
        if (!data) return writeCsvRows([groupHeaders]);
        const programmes = new Map(data.programmes.map(programme => [programme.Code, programme]));
        return writeCsvRows([groupExportHeaders, ...rows.map(group => [group.Programme ?? '', group.Mode, group.Name,
            group.Learners, group.Code, classSubjects(group, programmes.get(group.Programme)).join(';')])]);
    }
    if (name === 'subjects') {
        return writeCsvRows([subjectHeaders, ...rows.map(row => [
            ...subjectCsvFields.map(field => row[field] ?? ''),
            [...periodLimits(row.Periods)].map(([mode, count]) => `${mode}:${count}`).join(';'),
        ])]);
    }
    const fields = Object.keys(setupCollections[name].fields);
    // Keep keys in the header so exported files can be imported again.
    return [fields.join(','), ...rows.map(row =>
        fields.map(field => `"${(row[field] ?? '').replace(/"/g, '""')}"`).join(','),
    )].join('\r\n');
}

function importProgrammeModes(data: SetupData, programmes: SetupRow[], entries: { row: SetupRow; modes: string[] }[]) {
    if (!entries.length) return data.programmeRules;
    const curricula = new Map(data.curricula.map(row => [row.CurriculumName, row.ID]));
    const modes = new Map(data.modes.map(row => [normalized(row.Mode), row.Mode]));
    const rules = new Map((data.programmeRules ?? []).map(rule => [rule.curriculumId, rule]));
    const imported = new Map<string, Map<string, string[]>>();
    for (const { row, modes: requested } of entries) {
        const curriculumId = curricula.get(row.Curriculum);
        if (!curriculumId || row.AcademicYear !== setupYear || !data.grades.some(grade => grade.Grade === row.Grade)) {
            throw new Error(`Check the 2027 academic year, curriculum and grade before importing delivery modes for ${row.Code}.`);
        }
        const selected = requested.map(mode => modes.get(normalized(mode)));
        if (!selected.every((mode): mode is string => Boolean(mode)) || new Set(selected).size !== selected.length) {
            throw new Error(`Check the delivery modes for ${row.Code}. Use each configured mode once, separated by semicolons.`);
        }
        const grades = imported.get(curriculumId) ?? new Map<string, string[]>();
        const previous = grades.get(row.Grade);
        if (previous && (previous.length !== selected.length || previous.some(mode => !selected.includes(mode)))) {
            throw new Error(`Use the same delivery modes for ${row.Curriculum} / ${row.Grade} throughout the file.`);
        }
        grades.set(row.Grade, selected);
        imported.set(curriculumId, grades);
    }
    for (const [curriculumId, incoming] of imported) {
        const saved = rules.get(curriculumId);
        const grades = new Map((saved?.grades ?? []).map(row => [row.grade, row.modes]));
        if (!saved) {
            // Programmes without rules already allow all delivery modes.
            for (const row of programmes) {
                if (row.AcademicYear === setupYear && row.Grade && curricula.get(row.Curriculum) === curriculumId) {
                    grades.set(row.Grade, data.modes.map(row => row.Mode));
                }
            }
        }
        for (const [grade, allowed] of incoming) grades.set(grade, allowed);
        const rule: ProgrammeRule = { curriculumId, grades: [...grades].map(([grade, modes]) => ({ grade, modes })) };
        rules.set(curriculumId, rule);
    }
    return [...rules.values()];
}

function importGroups(header: string[], rows: string[][], data: SetupData) {
    const columns = header.map(field => groupExportHeaders.find(key => normalized(key) === normalized(field)));
    if (columns.includes(undefined) || new Set(columns).size !== columns.length || groupHeaders.some(field => !columns.includes(field))) {
        throw new Error('Use the Groups template with Programme, Mode, GroupName and Learners.');
    }
    const groups = new Map(data.groups.map(row => [normalized(row.Code), row]));
    const programmes = new Map(data.programmes.filter(row => row.AcademicYear === setupYear).map(row => [normalized(row.Code), row]));
    const modes = new Map(data.modes.map(row => [normalized(row.Mode), row.Mode]));
    const updated = new Set<string>();

    for (const [index, values] of rows.entries()) {
        const line = index + 2;
        if (values.length !== columns.length) throw new Error(`Row ${line} has the wrong number of columns.`);
        const row = Object.fromEntries(columns.map((key, i) => [key!, values[i]]));
        const candidates = row.Programme ? programmeCandidates(row.Programme, data.programmes) : [];
        const programme = programmes.get(normalized(row.Programme)) ?? (candidates.length === 1 ? candidates[0] : undefined);
        if (!programme) throw new Error(`Row ${line} needs a valid 2027 programme code.`);
        const mode = modes.get(normalized(row.Mode));
        if (!mode || !programmeAllowsMode(data, programme, mode)) throw new Error(`Row ${line}: ${row.Mode || 'Blank mode'} is outside the rules for ${programme.Code}.`);
        if (!row.GroupName || !/^\d{1,5}$/.test(row.Learners)) throw new Error(`Enter a group name and learner count on row ${line}.`);
        const matching = row.GroupCode ? [] : [...groups.values()].filter(group => group.Programme === programme.Code &&
            group.Mode === mode && normalized(group.Name) === normalized(row.GroupName));
        if (matching.length > 1) throw new Error(`Row ${line} matches multiple groups. Export Groups and use the GroupCode column.`);
        const prior = row.GroupCode ? groups.get(normalized(row.GroupCode)) : matching[0];
        const code = prior?.Code ?? (row.GroupCode || nextSetupCode(row.GroupName, groups.values(), 'group'));
        const key = normalized(code);
        if (updated.has(key)) throw new Error(`Row ${line} repeats group ${code}.`);
        groups.set(key, { Code: code, Name: row.GroupName, Programme: programme.Code, Mode: mode,
            Learners: row.Learners, Subjects: prior?.Programme === programme.Code ? prior.Subjects ?? '' : '' });
        updated.add(key);
    }
    return { data: { ...data, groups: [...groups.values()] }, count: rows.length, skipped: 0 };
}

export function importSetupTableCsv(name: CollectionName, csv: string, data: SetupData) {
    const [rawHeader, ...rows] = readCsv(csv);
    if (!rawHeader?.length) throw new Error('Choose a CSV with column headings.');
    if (name === 'positions') return importHierarchy(rawHeader, rows, data);
    if (name === 'groups' && rawHeader.some(field => normalized(field) === 'groupname' || normalized(field) === 'groupcode')) {
        return importGroups(rawHeader, rows, data);
    }
    const header = name === 'subjects' ? rawHeader.map(field =>
        legacySubjectHeaders.find(column => column.toLowerCase() === field.toLowerCase()) ?? field) : rawHeader;
    if (name === 'subjects' && (header.includes('Mode') || header.includes('WeeklyPeriods'))) {
        if (!['CourseCode', 'Mode', 'WeeklyPeriods'].every(field => header.includes(field)) ||
            new Set(header).size !== header.length || header.some(field => !legacySubjectHeaders.includes(field))) {
            throw new Error('Use the Subjects template with one Periods column. Older files need both Mode and WeeklyPeriods.');
        }
        const subjects = new Map(data.subjects.map(row => [row.CourseCode.toLowerCase(), row]));
        const seen = new Map<string, SetupRow>();
        const periodRows = rows.map((values, index) => {
            if (values.length !== header.length) throw new Error(`Row ${index + 2} has the wrong number of columns.`);
            const row = Object.fromEntries(header.map((field, i) => [field, values[i]]));
            if (!row.CourseCode) throw new Error(`Row ${index + 2} is missing a subject code.`);
            const key = row.CourseCode.toLowerCase();
            const previous = seen.get(key);
            const stored = subjects.get(key);
            const metadata = Object.fromEntries(subjectCsvFields.filter(field => field !== 'CourseCode' && row[field] !== undefined)
                .map(field => [field, row[field]]));
            if (previous && Object.keys(metadata).some(field => previous[field] && metadata[field] && previous[field] !== metadata[field])) {
                throw new Error(`Use the same subject details on every period row for ${row.CourseCode}.`);
            }
            const updated = {
                ...stored,
                ...Object.fromEntries(Object.entries(metadata).filter(([, value]) => value !== '')),
                CourseCode: stored?.CourseCode ?? row.CourseCode,
            };
            subjects.set(key, updated);
            seen.set(key, updated);
            return [updated.CourseCode, row.Mode, row.WeeklyPeriods];
        });
        const updated = mergeSubjectPeriods({ ...data, subjects: [...subjects.values()] }, periodRows);
        return { data: updated, count: seen.size, skipped: 0 };
    }
    const { fields, primary } = setupCollections[name];
    const allowed = new Map(Object.entries(fields).map(([key, label]) => [label.toLowerCase(), key]));
    for (const key of Object.keys(fields)) allowed.set(key.toLowerCase(), key);
    if (name === 'teachers') {
        allowed.set('teacher', 'Name').set('teaching subjects', 'TeachingSubjects')
            .set('learner capacity', 'MaxLearners').set('max learners', 'MaxLearners')
            .set('join date', 'JoinDate').set('dob', 'DateOfBirth');
    }
    if (name === 'subjects') allowed.set('team', 'TeamName');
    if (name === 'phases') allowed.set('phase lead (staff code)', 'Lead');
    if (name === 'programmes') {
        allowed.set('delivery modes', 'AllowedModes').set('allowedmodes', 'AllowedModes');
        allowed.set('programme rules', 'RuleStatus').set('rulestatus', 'RuleStatus');
        allowed.set('subjects', 'SubjectCount').set('subjectcount', 'SubjectCount');
    }
    const columns = header.map(value => allowed.get(value.toLowerCase()));
    const keyFields = name === 'allocations' ? ['Class', 'Subject', 'Teacher'] : [primary];
    if (isNativeImport(name) && (columns.some(key => !key) || keyFields.some(key => !columns.includes(key)))) {
        return importAiStudioSetup(name, csv, data);
    }
    if (columns.some(key => !key) || new Set(columns).size !== columns.length || keyFields.some(key => !columns.includes(key))) {
        throw new Error('Check the CSV headings against this table’s template.');
    }
    const keyOf = (row: SetupRow) => JSON.stringify(keyFields.map(field => row[field]?.trim().toLowerCase()));
    const current = new Map(data[name].map(row => [keyOf(row), row]));
    const phaseHeadCodes = name === 'phases' ? new Set(phaseHeadTeachers(data).map(row => row.Code)) : undefined;
    const updated = new Set<string>();
    const subjectPeriods: string[][] = [];
    const programmeModesToImport: { row: SetupRow; modes: string[] }[] = [];
    for (let index = 0; index < rows.length; index++) {
        const values = rows[index];
        if (values.length !== columns.length) throw new Error(`Row ${index + 2} has the wrong number of columns.`);
        const row = Object.fromEntries(columns.map((key, fieldIndex) => [key!, values[fieldIndex]]));
        if (keyFields.some(field => !row[field]?.trim())) throw new Error(`Row ${index + 2} is missing its code.`);
        const key = keyOf(row);
        if (updated.has(key)) throw new Error(`Row ${index + 2} repeats a code or assignment from this file.`);
        const prior = current.get(key);
        if (phaseHeadCodes && row.Lead && row.Lead !== prior?.Lead && !phaseHeadCodes.has(row.Lead)) {
            throw new Error(`Choose an available Phase Head staff code on row ${index + 2}.`);
        }
        if (name === 'teachers' && row.Phases !== undefined && (row.Phases || prior?.Phases)) row.Programmes = '';
        if (name === 'subjects') {
            delete row.TeamName;
            delete row.TeamLeader;
            if (row.Periods !== undefined) subjectPeriods.push(...combinedSubjectPeriodRows(prior?.CourseCode ?? row.CourseCode, row.Periods));
        }
        const allowedModes = name === 'programmes' ? splitValues(row.AllowedModes) : [];
        if (name === 'programmes') {
            delete row.AllowedModes;
            delete row.RuleStatus;
            delete row.SubjectCount;
        }
        // A case-insensitive match updates values while keeping any existing references valid.
        const merged = { ...prior, ...row, ...(prior && Object.fromEntries(keyFields.map(field => [field, prior[field]]))) };
        current.set(key, merged);
        if (allowedModes.length) programmeModesToImport.push({ row: merged, modes: allowedModes });
        updated.add(key);
    }
    const nextData = { ...data, [name]: [...current.values()] };
    if (programmeModesToImport.length) nextData.programmeRules = importProgrammeModes(data, nextData.programmes, programmeModesToImport);
    return { data: subjectPeriods.length ? mergeSubjectPeriods(nextData, subjectPeriods) : nextData, count: rows.length, skipped: 0 };
}
