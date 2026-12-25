import { splitValues, type SetupData, type SetupRow } from './academicSetup2027';

export const curriculumColourKey = (row: SetupRow) => row.ColourKey || row.ID;

export function updateCurriculum(data: SetupData, row: SetupRow, previous?: SetupRow): SetupData {
    if (!row.ID || !row.CurriculumName) throw new Error('Enter a curriculum code and name.');
    if (data.curricula.some(item => item !== previous && item.ID.toLowerCase() === row.ID.toLowerCase())) {
        throw new Error(`Curriculum code ${row.ID} is already in use.`);
    }
    if (!previous) return { ...data, curricula: [...data.curricula, row] };
    const replaceName = (value: string) => value === previous.CurriculumName ? row.CurriculumName : value;
    const renameList = (item: SetupRow) => {
        const values = splitValues(item.Curricula);
        return row.CurriculumName !== previous.CurriculumName && values.includes(previous.CurriculumName)
            ? { ...item, Curricula: values.map(replaceName).join(';') } : item;
    };
    const colourKey = curriculumColourKey(previous);
    const updated = { ...row, ...(colourKey !== row.ID ? { ColourKey: colourKey } : {}) };
    return {
        ...data,
        curricula: data.curricula.map(item => item === previous ? updated : item),
        programmeRules: data.programmeRules?.map(rule => rule.curriculumId === previous.ID
            ? { ...rule, curriculumId: row.ID } : rule),
        programmes: data.programmes.map(item => item.Curriculum !== replaceName(item.Curriculum)
            ? { ...item, Curriculum: row.CurriculumName } : item),
        subjects: data.subjects.map(renameList),
        phases: data.phases.map(renameList),
    };
}
