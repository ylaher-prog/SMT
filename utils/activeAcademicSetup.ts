import { teachingMerges } from './academicSetup2027';
import { allocationLearnerCounts, applyLearnerGrowth, updateLearnerProjection } from './learnerProjections';
import type { ApplyGrowth, LearnerProjection } from './learnerProjectionSchema';
import { applyAcademicAllocations, type AcademicAllocationChange } from './allocation2027';
import { useEffect, useState } from 'react';
import { AllocationRole, EmploymentStatus, SubjectCategory, type AcademicStructure, type ClassGroup, type PhaseStructure,
    type Program, type Teacher, type TeacherAllocation } from '../types';
import { mergeBreakdown, teachingGroups, mergeCounts, classElectives, manualSplit, electiveCounts, allocationSubjects, configuredSetupYear, periodLimits, phaseIncludesProgramme, setup2027Path, splitValues, teacherLearnerLimit } from './academicSetup2027';
import { academicAllocationsChanged, academicSetupChanged, localSetupKey, readLocalCatalogue, readLocalSetup, sharedActiveSetup, type ActiveSetup } from './setupCatalogue';

export function useActiveAcademicSetup(enabled: boolean) {
    const [state, setState] = useState<{ active?: ActiveSetup; error?: string }>({});
    useEffect(() => {
        if (!enabled) return;
        let controller: AbortController | undefined;
        async function refresh() {
            controller?.abort();
            const request = new AbortController();
            controller = request;
            try {
                let active: ActiveSetup;
                if (import.meta.env.PROD) {
                    const response = await fetch(`${setup2027Path}?view=active`, { signal: request.signal, cache: 'no-store' });
                    if (!response.ok) throw new Error('The active academic setup could not be opened.');
                    active = await response.json();
                } else {
                    const catalogue = readLocalCatalogue();
                    const metadata = catalogue.setups.find(entry => entry.id === catalogue.activeId) ?? catalogue.setups[0];
                    active = sharedActiveSetup(metadata, readLocalSetup(metadata));
                }
                if (!request.signal.aborted) setState({ active });
            } catch (cause) {
                if (!request.signal.aborted) setState(previous => ({ ...previous,
                    error: cause instanceof Error ? cause.message : 'The active academic setup could not be opened.' }));
            }
        }
        void refresh();
        window.addEventListener(academicSetupChanged, refresh);
        window.addEventListener('focus', refresh);
        window.addEventListener('storage', refresh);
        const interval = window.setInterval(refresh, 60_000);
        return () => {
            controller?.abort();
            window.removeEventListener(academicSetupChanged, refresh);
            window.removeEventListener('focus', refresh);
            window.removeEventListener('storage', refresh);
            window.clearInterval(interval);
        };
    }, [enabled]);
    async function saveChanges(id: string, version: number, change: { changes: AcademicAllocationChange[] } | { projection: LearnerProjection; confirmAllocation?: true }) {
        if (!enabled) throw new Error('Open the active academic setup first.');
        let saved: ActiveSetup;
        if (import.meta.env.PROD) {
            const query = new URLSearchParams({ view: 'projection' in change ? 'projections' : 'allocations', id });
            const response = await fetch(`${setup2027Path}?${query}`, {
                method: 'PUT', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ version, ...change }),
            });
            const result = await response.json().catch(() => undefined);
            if (!response.ok || !result?.data) {
                if (response.status === 409) window.dispatchEvent(new Event(academicSetupChanged));
                throw new Error(result?.error || 'Could not save changes. Check your connection and sign-in.');
            }
            saved = result;
        } else {
            const catalogue = readLocalCatalogue();
            const metadata = catalogue.setups.find(setup => setup.id === id && id === catalogue.activeId);
            if (!metadata) throw new Error('The active setup changed. Reopen Allocations.');
            const current = readLocalSetup(metadata);
            if (current.version !== version) {
                window.dispatchEvent(new Event(academicSetupChanged));
                throw new Error('This setup changed. Review the latest plan and try again.');
            }
            const at = new Date().toISOString();
            const updated = { ...current, version: current.version + 1, data: 'projection' in change ? updateLearnerProjection(current.data, change.projection, change.confirmAllocation) : applyAcademicAllocations(current.data, change.changes),
                audit: [{ version: current.version + 1, at, action: 'Saved' as const }, ...current.audit].slice(0, 25) };
            localStorage.setItem(localSetupKey(id), JSON.stringify(updated));
            saved = sharedActiveSetup(metadata, updated);
        }
        setState(previous => previous.active?.metadata.id === id ? { active: saved } : previous);
        window.dispatchEvent(new CustomEvent(academicAllocationsChanged, { detail: id }));
        window.dispatchEvent(new Event(academicSetupChanged));
    }

    const saveAllocations = (id: string, version: number, changes: AcademicAllocationChange[]) => saveChanges(id, version, { changes });
    const saveProjection = (id: string, version: number, projection: LearnerProjection, confirmAllocation?: boolean) =>
        saveChanges(id, version, { projection, confirmAllocation: confirmAllocation ? true : undefined });

    async function applyGrowth(id: string, input: ApplyGrowth) {
        if (!enabled) throw new Error('Open the active academic setup first.');
        let saved: ActiveSetup;
        if (import.meta.env.PROD) {
            const query = new URLSearchParams({ view: 'apply-growth', id });
            const response = await fetch(`${setup2027Path}?${query}`, {
                method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
            });
            const result = await response.json().catch(() => undefined);
            if (!response.ok || !result?.data) {
                if (response.status === 409) window.dispatchEvent(new Event(academicSetupChanged));
                throw new Error(result?.error || 'Could not apply learner growth.');
            }
            saved = result;
        } else {
            const catalogue = readLocalCatalogue();
            const source = catalogue.setups.find(setup => setup.id === input.sourceId && setup.id === catalogue.activeId);
            const destination = catalogue.setups.find(setup => setup.id === id);
            if (!source || !destination) throw new Error('Review the source and destination setups.');
            const current = readLocalSetup(destination);
            if (current.version !== input.version || readLocalSetup(source).version !== input.sourceVersion) {
                throw new Error('An academic setup changed. Refresh and review the projection.');
            }
            const data = applyLearnerGrowth(current.data, input.projection, Number(destination.startDate.slice(0, 4)), source.id !== id);
            const version = current.version + 1;
            const updated = { ...current, data, version,
                audit: [{ version, at: new Date().toISOString(), action: 'Saved' as const }, ...current.audit].slice(0, 25) };
            localStorage.setItem(localSetupKey(id), JSON.stringify(updated));
            saved = sharedActiveSetup(destination, updated);
        }
        setState(previous => previous.active?.metadata.id === id ? { active: saved } : previous);
        window.dispatchEvent(new CustomEvent(academicAllocationsChanged, { detail: id }));
        window.dispatchEvent(new Event(academicSetupChanged));
    }

    return enabled ? { ...state, saveAllocations, saveProjection, applyGrowth } : { saveAllocations, saveProjection, applyGrowth };
}

export function academicPortalData(active: ActiveSetup, tenantId: string, existingTeachers: Teacher[], existingStructure: AcademicStructure, workspaceGroups: ClassGroup[]) {
    const data = active.data;
    if (!data) return;
    const year = configuredSetupYear(data);
    const scope = (kind: string, code: string) => JSON.stringify([active.metadata.id, kind, code]);
    const curricula = data.curricula.map(row => ({ id: row.ID, name: row.CurriculumName, tenantId }));
    const curriculumIds = new Map(curricula.map(row => [row.name, row.id]));
    const curriculumCodes = (names: string[]) => names.flatMap(name => {
        const id = curriculumIds.get(name);
        return id ? [id] : [];
    });
    const subjectId = (code: string) => scope('subject', code);
    const groupId = (code: string) => scope('group', code);
    const teacherId = (code: string) => teacherIds.get(code) ?? scope('teacher', code);
    const teacherIds = new Map<string, string>();
    const modePeriods=new Map(data.subjects.map(s=>[s.CourseCode,periodLimits(s.Periods)]));
    const subjects = data.subjects.map(row => {
        const periodsByMode = [...periodLimits(row.Periods)].map(([mode, periods]) => ({ mode, periods }));
        return { id: subjectId(row.CourseCode), name: row.CourseSubjectName, grades: splitValues(row.Grades),
            modes: periodsByMode.map(entry => entry.mode), curriculumIds: curriculumCodes(splitValues(row.Curricula)),
            periodsByMode, category: row.Type === 'Elective' ? SubjectCategory.Elective : SubjectCategory.Core, tenantId };
    });
    const programmeRows = data.programmes.filter(row => row.AcademicYear === year);
    const programmesByCode = new Map(programmeRows.map(row => [row.Code, row]));
    const programs: Program[] = programmeRows.map(row => ({ id: scope('programme', row.Code), name: row.ProgramName,
        academicYear: year, curriculumId: curriculumIds.get(row.Curriculum) ?? '', grade: row.Grade, tenantId }));
    const positions = data.positions.map(row => ({ id: row.Code, name: row.Name, reportsToId: row.Manager || undefined, permissions: [], tenantId }));
    // Local directory accounts can keep their existing operational records when staff codes match.
    const existingByCode = new Map(existingTeachers.filter(row => row.employeeCode)
        .map(row => [row.employeeCode!.trim().toLowerCase(), row]));
    const teachers: Teacher[] = data.teachers.map(row => {
        const existing = existingByCode.get(row.Code.trim().toLowerCase());
        const id = existing?.id ?? scope('teacher', row.Code);
        teacherIds.set(row.Code, id);
        const status = Object.values(EmploymentStatus).find(value => value.toLowerCase() === row.Status?.toLowerCase());
        return {
            avatarUrl: '', startDate: '', markingTasks: 0, slas: { messageResponse: 0, markingTurnaround: 0 },
            ...existing, email: row.Email?.trim() ?? '', id, fullName: row.Name, employeeCode: row.Code, positionId: row.Position,
            employmentStatus: status ?? (/^inactive$/i.test(row.Status ?? '') ? EmploymentStatus.Exited : EmploymentStatus.Permanent),
            specialties: splitValues(row.TeachingSubjects).map(subjectId), maxPeriodsByMode: Object.fromEntries(periodLimits(row.MaxPeriods)),
            maxLearners: Math.min(teacherLearnerLimit(row.MaxLearners) ?? 0, Number.MAX_SAFE_INTEGER), tenantIds: [tenantId],
        };
    });
    const preferences = new Map(workspaceGroups.map(group => [group.id, group]));
    const learnerCounts = mergeCounts(data,allocationLearnerCounts(data));
    const merges=teachingMerges(data);
    const breakdown=mergeBreakdown(data,learnerCounts);
    const classGroups: ClassGroup[] = teachingGroups(data).flatMap(row => {
        const programme = programmesByCode.get(row.Programme);
        if (!programme) return [];
        const subjects=allocationSubjects(row,programme,modePeriods).filter(code=>!merges.some(m=>m.members.includes(row.Code) && m.subjects.includes(code)));
        const subjectLearners:Record<string,number>={};
        for(const elective of new Set(classElectives(data,allocationSubjects(row,programme,modePeriods)).values())) {
            if(!learnerCounts.has(row.Code) && !manualSplit(elective)) continue;
            for(const [code,count] of electiveCounts(elective,learnerCounts.get(row.Code)??0)) subjectLearners[subjectId(code)]=count;
        }
        const parts=breakdown.get(row.Code);
        const mergedLoads:ClassGroup['mergedLoads']=parts?{}:undefined;
        if(parts && mergedLoads) for(const [code,loads] of parts) {
            mergedLoads[subjectId(code)]=[...loads].map(([c,n])=>[groupId(c),n]);
            subjectLearners[subjectId(code)]=[...loads.values()].reduce((a,b)=>a+b,0);
        }
        return [{ mergedLoads, subjectLearners, id: groupId(row.Code), name: row.Name, grade: programme.Grade, mode: row.Mode,
            curriculumId: curriculumIds.get(programme.Curriculum) ?? '', learnerCount: learnerCounts.get(row.Code) ?? 0, learnerCapacity: Number(row.Learners),
            learnerCountPending: !learnerCounts.has(row.Code),
            subjectIds: subjects.map(subjectId), academicYear: year, addToTimetable: preferences.get(groupId(row.Code))?.addToTimetable ?? true,
            timeGridId: preferences.get(groupId(row.Code))?.timeGridId, tenantId }];
    });
    const groupIds = new Set(classGroups.map(group => group.id));
    const allocations: TeacherAllocation[] = data.allocations.flatMap(row => groupIds.has(groupId(row.Class)) ? [{
        id: scope('allocation', JSON.stringify([row.Class, row.Subject])), teacherId: teacherId(row.Teacher),
        classGroupId: groupId(row.Class), subjectId: subjectId(row.Subject), role: AllocationRole.Lead, tenantId,
    }] : []);
    const phaseStructures: PhaseStructure[] = data.phases.map(row => {
        const linked = programmeRows.filter(programme => phaseIncludesProgramme(row, programme));
        return { id: row.Code, phase: row.Name, grades: [...new Set([...splitValues(row.Grades), ...linked.map(programme => programme.Grade)])],
            curriculumIds: curriculumCodes([...new Set([...splitValues(row.Curricula), ...linked.map(programme => programme.Curriculum)])]),
            phaseHeadId: row.Lead ? teacherId(row.Lead) : '', tenantId };
    });
    const academicStructure: AcademicStructure = { ...existingStructure, curricula, subjects, positions, academicYears: [year],
        grades: data.grades.map(row => row.Grade), modes: data.modes.map(row => row.Mode),
        academicPeriods: active.metadata.terms.map(term => term.name) };
    return { academicStructure, phaseStructures, teachers, classGroups, allocations, programs };
}

export function isAcademicSetupGroup(group: ClassGroup) {
    if (!group.id.startsWith('[')) return false;
    try {
        const value = JSON.parse(group.id);
        return Array.isArray(value) && value[1] === 'group' && value.length === 3;
    } catch {
        return false;
    }
}
