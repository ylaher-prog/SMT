import { checkCsvHeader, collectCsvIssue, csvColumns, csvInvalidValues, CsvImportError, readCsvRecord, type CsvIssue } from './csvIssues';
import type { SetupCsvSource } from './setupCsvSource';
import { importAiStudioSetup } from './aiStudioSetup2027';
import { canHeadPhase, classSubjects, nextSetupCode, periodLimits, phaseHeadTeachers, programmeAllowsMode, programmeModes, programmeRuleStatus, setupCollections, configuredSetupYear, splitValues, teacherFields, type CollectionName, type ProgrammeRule, type SetupData, type SetupRow } from './academicSetup2027';
import { hierarchyHeaders, hierarchyRoot, importHierarchy, reportingPositionLabels } from './hierarchy2027';
import { normalized, programmeCandidates } from './allocation2027';
import { combinedSubjectPeriodRows, mergeSubjectPeriods, writeCsvRows } from './subjectPeriods2027';
import { remapProgrammeCodes } from './programmeCodes';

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
    'Programme rules', 'Subjects', 'Subject codes', 'Subject names', 'Description', 'Imported programme code', 'Original programme code'];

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
        return writeCsvRows([[...hierarchyHeaders, setupCollections.positions.fields.CanHeadDepartment, setupCollections.positions.fields.CanHeadPhase], ...rows.map(row => [row.Code, row.Name,
            row.Manager ? labels.get(row.Manager) ?? row.Manager : hierarchyRoot, row.CanHeadDepartment ?? '', canHeadPhase(row) ? 'Yes' : ''])]);
    }
    if (name === 'programmes') {
        return writeCsvRows([programmeHeaders, ...rows.map(row => [
            row.ProgramName, row.Grade ?? '', data ? programmeModes(data, row)?.join(';') ?? '' : '', row.Curriculum,
            row.Code, row.AcademicYear, data ? programmeRuleStatus(data, row) : '', String(splitValues(row.SubjectCodes).length),
            row.SubjectCodes ?? '', row.SubjectNames ?? '', row.Description ?? '', row.SourceCode ?? '', row.Code,
        ])]);
    }
    if (name === 'groups') {
        if (!data) return writeCsvRows([groupHeaders.map(field => field === 'Learners' ? 'Maximum learners' : field)]);
        const programmes = new Map(data.programmes.map(programme => [programme.Code, programme]));
        return writeCsvRows([groupExportHeaders.map(field => field === 'Learners' ? 'Maximum learners' : field), ...rows.map(group => [group.Programme ?? '', group.Mode, group.Name,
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

function importProgrammeModes(data: SetupData, programmes: SetupRow[], entries: { row: SetupRow; modes: string[]; csvRow: number }[], columns: (string | undefined)[], issues: CsvIssue[]) {
    if (!entries.length) return data.programmeRules;
    const curricula = new Map(data.curricula.map(row => [row.CurriculumName, row.ID]));
    const modes = new Map(data.modes.map(row => [normalized(row.Mode), row.Mode]));
    const rules = new Map((data.programmeRules ?? []).map(rule => [rule.curriculumId, rule]));
    const imported = new Map<string, Map<string, string[]>>();
    for (const { row, modes: requested, csvRow } of entries) collectCsvIssue(issues, () => {
        const curriculumId = curricula.get(row.Curriculum);
        const fields = [
            ...(!curriculumId ? ['Curriculum'] : []),
            ...(row.AcademicYear !== configuredSetupYear(data) ? ['AcademicYear'] : []),
            ...(!data.grades.some(grade => grade.Grade === row.Grade) ? ['Grade'] : []),
        ];
        if (fields.length) {
            issues.push(new CsvImportError(`Check the academic year, curriculum and grade before importing delivery modes for ${row.Code}.`, csvRow, csvColumns(columns, fields)));
        }
        const selected = requested.map(mode => modes.get(normalized(mode)));
        const invalid = requested.filter((_, index) => !selected[index] || selected.indexOf(selected[index]) !== index);
        if (invalid.length) {
            const cells = csvColumns(columns, ['AllowedModes']);
            throw new CsvImportError(`Check the delivery modes for ${row.Code}. Use each configured mode once, separated by semicolons.`,
                csvRow, cells, csvInvalidValues(cells, invalid));
        }
        if (!curriculumId || fields.length) return;
        const resolved = selected.filter((mode): mode is string => Boolean(mode));
        const grades = imported.get(curriculumId) ?? new Map<string, string[]>();
        const previous = grades.get(row.Grade);
        if (previous && (previous.length !== resolved.length || previous.some(mode => !resolved.includes(mode)))) {
            throw new CsvImportError(`Use the same delivery modes for ${row.Curriculum} / ${row.Grade} throughout the file.`, csvRow, csvColumns(columns, ['AllowedModes']));
        }
        grades.set(row.Grade, resolved);
        imported.set(curriculumId, grades);
    });
    for (const [curriculumId, incoming] of imported) {
        const saved = rules.get(curriculumId);
        const grades = new Map((saved?.grades ?? []).map(row => [row.grade, row.modes]));
        if (!saved) {
            // Programmes without rules already allow all delivery modes.
            for (const row of programmes) {
                if (row.AcademicYear === configuredSetupYear(data) && row.Grade && curricula.get(row.Curriculum) === curriculumId) {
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

function importGroups(header: string[], rows: string[][], data: SetupData, issues: CsvIssue[], track?: SetupCsvSource) {
    const columns = header.map(field => normalized(field) === 'maximum learners' ? 'Learners' : groupExportHeaders.find(key => normalized(key) === normalized(field)));
    checkCsvHeader(columns, groupHeaders, header, 'Use the Groups template.');
    const groups = new Map(data.groups.map(row => [normalized(row.Code), row]));
    const programmes = new Map(data.programmes.filter(row => row.AcademicYear === configuredSetupYear(data)).map(row => [normalized(row.Code), row]));
    const modes = new Map(data.modes.map(row => [normalized(row.Mode), row.Mode]));
    const updated = new Set<string>();

    for (const [index, values] of rows.entries()) {
        const csvRow = index + 1;
        const row = readCsvRecord(values, columns, csvRow, issues);
        if (!row) continue;
        const issueCount = issues.length;
        const fail = (message: string, fields: string[]) => issues.push(new CsvImportError(message, csvRow, csvColumns(columns, fields)));
        const candidates = row.Programme ? programmeCandidates(row.Programme, data.programmes, '', configuredSetupYear(data)) : [];
        const programme = programmes.get(normalized(row.Programme)) ?? (candidates.length === 1 ? candidates[0] : undefined);
        if (!programme) fail('Enter a valid programme code for this setup.', ['Programme']);
        const mode = modes.get(normalized(row.Mode));
        if (!mode || (programme && !programmeAllowsMode(data, programme, mode))) {
            fail(programme ? `${row.Mode || 'Blank mode'} is outside the rules for ${programme.Code}.` : 'Enter a configured delivery mode.', ['Mode']);
        }
        if (!row.GroupName) fail('Enter a group name.', ['GroupName']);
        if (!/^\d{1,5}$/.test(row.Learners)) fail('Enter a whole number from 0 to 99999.', ['Learners']);
        if (!programme || !mode || issues.length !== issueCount) continue;
        const matching = row.GroupCode ? [] : [...groups.values()].filter(group => group.Programme === programme.Code &&
            group.Mode === mode && normalized(group.Name) === normalized(row.GroupName));
        if (matching.length > 1) {
            fail('Multiple groups match this name. Export Groups and use the GroupCode column.', ['GroupName']);
            continue;
        }
        const prior = row.GroupCode ? groups.get(normalized(row.GroupCode)) : matching[0];
        const code = prior?.Code ?? (row.GroupCode || nextSetupCode(row.GroupName, groups.values(), 'group'));
        const key = normalized(code);
        if (updated.has(key)) {
            fail(`Group ${code} appears more than once.`, [row.GroupCode ? 'GroupCode' : 'GroupName']);
            continue;
        }
        const group = { Code: code, Name: row.GroupName, Programme: programme.Code, Mode: mode,
            Learners: row.Learners, Subjects: prior?.Programme === programme.Code ? prior.Subjects ?? '' : '' };
        groups.set(key, group);
        track?.(group, csvRow, columns.map(column => column === 'GroupName' ? 'Name' : column === 'GroupCode' ? 'Code' : column));
        updated.add(key);
    }
    return { data: { ...data, groups: [...groups.values()] }, count: rows.length, skipped: 0 };
}

export function importSetupTableCsv(name: CollectionName, [rawHeader, ...rows]: string[][], data: SetupData, issues: CsvIssue[], track?: SetupCsvSource) {
    if (!rawHeader?.length) throw new CsvImportError('Choose a CSV with column headings.', 0);
    if (name === 'positions') return importHierarchy(rawHeader, rows, data, issues, track);
    if (name === 'groups' && rawHeader.some(field => normalized(field) === 'groupname' || normalized(field) === 'groupcode')) {
        return importGroups(rawHeader, rows, data, issues, track);
    }
    const header = name === 'subjects' ? rawHeader.map(field =>
        legacySubjectHeaders.find(column => column.toLowerCase() === field.toLowerCase()) ?? field) : rawHeader;
    if (name === 'subjects' && (header.includes('Mode') || header.includes('WeeklyPeriods'))) {
        checkCsvHeader(header.map(field => legacySubjectHeaders.includes(field) ? field : undefined),
            ['CourseCode', 'Mode', 'WeeklyPeriods'], rawHeader, 'Older Subjects files need separate mode and weekly period columns.');
        const subjects = new Map(data.subjects.map(row => [row.CourseCode.toLowerCase(), row]));
        const seen = new Map<string, SetupRow>();
        const periodRows: string[][] = [];
        const sources: number[] = [];
        for (const [index, values] of rows.entries()) collectCsvIssue(issues, () => {
            const row = readCsvRecord(values, header, index + 1, issues);
            if (!row) return;
            if (!row.CourseCode) throw new CsvImportError('Enter a subject code.', index + 1, csvColumns(header, ['CourseCode']));
            const key = row.CourseCode.toLowerCase();
            const previous = seen.get(key);
            const stored = subjects.get(key);
            const metadata = Object.fromEntries(subjectCsvFields.filter(field => field !== 'CourseCode' && row[field] !== undefined)
                .map(field => [field, row[field]]));
            const conflicts = previous ? Object.keys(metadata).filter(field => previous[field] && metadata[field] && previous[field] !== metadata[field]) : [];
            if (conflicts.length) {
                throw new CsvImportError(`Use the same subject details on every period row for ${row.CourseCode}.`, index + 1, csvColumns(header, conflicts));
            }
            const updated = {
                ...stored,
                ...Object.fromEntries(Object.entries(metadata).filter(([, value]) => value !== '')),
                CourseCode: stored?.CourseCode ?? row.CourseCode,
            };
            subjects.set(key, updated);
            seen.set(key, updated);
            track?.(updated, index + 1, header);
            periodRows.push([updated.CourseCode, row.Mode, row.WeeklyPeriods]);
            sources.push(index + 1);
        });
        const updated = mergeSubjectPeriods({ ...data, subjects: [...subjects.values()] }, periodRows, issues,
            (index, fields) => ({ row: sources[index], columns: csvColumns(header, fields) }));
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
        allowed.set('original programme code', 'OriginalCode');
        allowed.set('delivery modes', 'AllowedModes').set('allowedmodes', 'AllowedModes');
        allowed.set('programme rules', 'RuleStatus').set('rulestatus', 'RuleStatus');
        allowed.set('subjects', 'SubjectCount').set('subjectcount', 'SubjectCount');
    }
    const columns = header.map(value => allowed.get(value.toLowerCase()));
    const keyFields = name === 'allocations' ? ['Class', 'Subject', 'Teacher'] : [primary];
    if (isNativeImport(name) && (columns.some(key => !key) || keyFields.some(key => !columns.includes(key)))) {
        const markers = { groups: ['program', 'learnercapacity'], teachers: ['fullname', 'employeecode'],
            allocations: ['classgroup', 'assignededucators'] };
        if (rawHeader.some(field => markers[name].includes(normalized(field).replace(/[^a-z0-9]/g, '')))) {
            return importAiStudioSetup(name, rawHeader, rows, data, issues, track);
        }
    }
    checkCsvHeader(columns, keyFields, rawHeader);
    const keyOf = (row: SetupRow) => JSON.stringify(keyFields.map(field => row[field]?.trim().toLowerCase()));
    const current = new Map(data[name].map(row => [keyOf(row), row]));
    const phaseHeadCodes = name === 'phases' ? new Set(phaseHeadTeachers(data).map(row => row.Code)) : undefined;
    const updated = new Set<string>();
    const subjectPeriods: string[][] = [];
    const periodModes = new Set(data.modes.map(mode => mode.Mode.toLowerCase()));
    const periodSources: number[] = [];
    const programmeModesToImport: { row: SetupRow; modes: string[]; csvRow: number }[] = [];
    const programmeRenames = new Map<string, string>();
    for (const [index, values] of rows.entries()) collectCsvIssue(issues, () => {
        const csvRow = index + 1;
        const row = readCsvRecord(values, columns, csvRow, issues);
        if (!row) return;
        const missing = keyFields.filter(field => !row[field]?.trim());
        if (missing.length) throw new CsvImportError('Enter the required code.', csvRow, csvColumns(columns, missing));
        const key = keyOf(row);
        const originalCode = name === 'programmes' ? row.OriginalCode : '';
        const originalKey = originalCode ? keyOf({ Code: originalCode }) : key;
        if (updated.has(key) || updated.has(originalKey)) {
            throw new CsvImportError('This code or assignment appears more than once in the file.', csvRow,
                csvColumns(columns, originalCode ? [...keyFields, 'OriginalCode'] : keyFields));
        }
        const prior = current.get(originalKey);
        if (originalKey !== key && !prior) throw new CsvImportError('The original programme code no longer exists. Export a fresh copy of the programmes.', csvRow, csvColumns(columns, ['OriginalCode']));
        if (originalKey !== key && current.has(key)) throw new CsvImportError('This programme code is already in use.', csvRow, csvColumns(columns, ['Code']));
        if (phaseHeadCodes && row.Lead && row.Lead !== prior?.Lead && !phaseHeadCodes.has(row.Lead)) {
            throw new CsvImportError('Choose an available Phase Head staff code.', csvRow, csvColumns(columns, ['Lead']));
        }
        if (name === 'teachers' && row.Phases !== undefined && (row.Phases || prior?.Phases)) row.Programmes = '';
        if (name === 'subjects') {
            delete row.TeamName;
            delete row.TeamLeader;
            if (row.Periods !== undefined) {
                const periods = collectCsvIssue(issues, () => combinedSubjectPeriodRows(
                    prior?.CourseCode ?? row.CourseCode, row.Periods, periodModes, csvRow, csvColumns(columns, ['Periods']),
                ));
                if (periods) {
                    subjectPeriods.push(...periods);
                    periodSources.push(...periods.map(() => csvRow));
                } else delete row.Periods;
            }
        }
        const allowedModes = name === 'programmes' ? splitValues(row.AllowedModes) : [];
        if (name === 'programmes') {
            if (!prior && data.programmes.some(programme => programme.AcademicYear === row.AcademicYear &&
                programme.Curriculum === row.Curriculum && programme.Grade === row.Grade && programmeModes(data, programme) !== undefined)) {
                throw new CsvImportError('A programme already exists for this year, curriculum and grade. Use Original programme code to rename it and keep its links.',
                    csvRow, csvColumns(columns, ['Code']));
            }
            delete row.AllowedModes;
            delete row.RuleStatus;
            delete row.SubjectCount;
            delete row.OriginalCode;
        }
        // A case-insensitive match updates values while keeping any existing references valid.
        const merged = { ...prior, ...row, ...(prior && !originalCode && Object.fromEntries(keyFields.map(field => [field, prior[field]]))) };
        if (originalCode && prior && prior.Code !== merged.Code) programmeRenames.set(prior.Code, merged.Code);
        current.set(originalKey, merged);
        track?.(merged, csvRow, columns);
        if (allowedModes.length) programmeModesToImport.push({ row: merged, modes: allowedModes, csvRow });
        updated.add(key);
        updated.add(originalKey);
    });
    const nextData = remapProgrammeCodes({ ...data, [name]: [...current.values()] }, programmeRenames);
    if (programmeModesToImport.length) nextData.programmeRules = importProgrammeModes(data, nextData.programmes, programmeModesToImport, columns, issues);
    return { data: subjectPeriods.length ? mergeSubjectPeriods(nextData, subjectPeriods, issues,
        index => ({ row: periodSources[index], columns: csvColumns(columns, ['Periods']) })) : nextData, count: rows.length, skipped: 0 };
}
