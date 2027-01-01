import WorkspaceBackups from "./WorkspaceBackups";
import {TeacherAccess, useAccess} from './TeacherAccess';
import { useWorkspaceFocus } from './WorkspaceFocus';
import { AcademicColourLabel } from './AcademicColours';


import React, { useState, useMemo, useEffect } from 'react';
import type { Teacher, AcademicStructure, ClassGroup, Position, PhaseStructure, Subject, AllocationSettings, GeneralSettings, Permission, AuditLog, Curriculum, Vacancy, Budget, TeacherWorkload, TeacherAllocation, CpdCourse, Program, TeacherCpdRecord } from '../types';
import { PlusIcon, ArrowUpTrayIcon, PencilIcon, TrashIcon, ArrowDownTrayIcon, CheckIcon, XMarkIcon, ArrowsUpDownIcon, ArrowUpIcon, ArrowDownIcon } from './Icons';
import AddEditTeacherModal from './AddEditTeacherModal';
import BulkImportModal from './BulkImportModal';
import StructureManager from './StructureManager';
import AddEditClassGroupModal from './AddEditClassGroupModal';
import SettingsDeleteDialog from './SettingsDeleteDialog';
import SubjectManager from './SubjectManager';
import BulkImportClassGroupsModal from './BulkImportClassGroupsModal';
import PhaseStructureManager from './PhaseStructureManager';
import { getSubjectPeriods } from '../utils';
import AllocationSettingsManager from './AllocationSettingsManager';
import EmailSettingsManager from './EmailSettingsManager';
import TabButton from './TabButton';
import PositionManager from './PositionManager';
import { TableFilterInput } from './FormControls';
import { hasPermission } from '../permissions';
import PermissionsManager from './PermissionsManager';
import AuditTrailViewer from './AuditTrailViewer';
import CurriculumManager from './CurriculumManager';
import NotificationSettingsManager from './NotificationSettingsManager';
import Organogram from './Organogram';
// FIX: Changed to a named import as the module likely does not have a default export.
import CpdManager from './CpdManager';
import ProgramManager from './ProgramManager';
import TeacherCapacitySettings from './TeacherCapacitySettings';
import { initialAcademicSetup } from '../utils/academicSetup';
import { seniorPlanScope } from '../utils/sharedAllocationPlan';
import AcademicSetupCatalogue from './AcademicSetupCatalogue';
import type { AcademicSetup } from '../utils/academicSetup';
import type { useAcademicSetup } from '../utils/useAcademicSetup';

interface SettingsProps {
  workspaceSetupId?: string;
  learnerProjections?: React.ReactNode;
  teacherRequest?: {code?:string; setupId:string; consumed:()=>void};
  openGrowthRequest?: number;
  onOpenPlanningAllocations?: () => void;
  teachers: Teacher[];
  setTeachers: React.Dispatch<React.SetStateAction<Teacher[]>>;
  academicStructure: AcademicStructure;
  setAcademicStructure: React.Dispatch<React.SetStateAction<AcademicStructure>>;
  phaseStructures: PhaseStructure[];
  setPhaseStructures: React.Dispatch<React.SetStateAction<PhaseStructure[]>>;
  classGroups: ClassGroup[];
  setupDraft: AcademicSetup;
  unsavedSharedSetup: boolean;
  sharedSetup?: ReturnType<typeof useAcademicSetup>;
  initialSetupYear: '2026' | '2027';
  onSetupYearChange: (year: string) => void;
  onOpenAllocations?: () => void;
  setClassGroups: React.Dispatch<React.SetStateAction<ClassGroup[]>>;
  allocationSettings: AllocationSettings;
  setAllocationSettings: (settings: AllocationSettings) => void;
  generalSettings: GeneralSettings;
  setGeneralSettings: React.Dispatch<React.SetStateAction<GeneralSettings>>;
  currentUser: Teacher;
  onResetState: () => void;
  currentAcademicYear: string;
  permissions: Permission[];
  auditLog: AuditLog[];
  logAction: (action: string, details: string) => void;
  allocations: TeacherAllocation[];
  workloads: Map<string, TeacherWorkload>;
  vacancies: Vacancy[];
  setVacancies: React.Dispatch<React.SetStateAction<Vacancy[]>>;
  budgets: Budget[];
  currentTenantId: string;
  cpdCourses: CpdCourse[];
  teacherCpdRecords: TeacherCpdRecord[];
  setCpdCourses: React.Dispatch<React.SetStateAction<CpdCourse[]>>;
  programs: Program[];
  setAllPrograms: React.Dispatch<React.SetStateAction<Program[]>>;
}

type SettingsTab = 'access' | 'academicSetup' | 'projections' | 'permissions' | 'general';
type AcademicSubTab = 'baseItems' | 'subjects' | 'cpdCourses' | 'classGroups' | 'phases' | 'organogram' | 'teachers' | 'capacity' | 'allocations';
type GeneralSubTab = 'email' | 'notifications' | 'system';

const Settings: React.FC<SettingsProps> = (props) => {
  const focused = useWorkspaceFocus();
  const { 
    teachers, setTeachers, 
    academicStructure, setAcademicStructure, 
    phaseStructures, setPhaseStructures,
    classGroups, setClassGroups, setupDraft, unsavedSharedSetup, sharedSetup, onOpenAllocations,
    allocationSettings, setAllocationSettings,
    generalSettings, setGeneralSettings,
    currentUser,
    onResetState,
    currentAcademicYear,
    permissions,
    auditLog,
    logAction,
    currentTenantId,
    cpdCourses, setCpdCourses,
    programs, setAllPrograms
  } = props;
  
  const access = useAccess();
  const [activeTab, setActiveTab] = useState<SettingsTab>('academicSetup');
  useEffect(() => { if (props.teacherRequest) setActiveTab('academicSetup'); }, [props.teacherRequest]);
  const { openGrowthRequest } = props;
  useEffect(() => { if (openGrowthRequest) setActiveTab('projections'); }, [openGrowthRequest]);
  const supportsSetup2027 = currentTenantId === seniorPlanScope.tenantId;
  const setupYear = supportsSetup2027 ? props.initialSetupYear : '2026';
  const [activeAcademicTab, setActiveAcademicTab] = useState<AcademicSubTab>('baseItems');
  const [activeGeneralTab, setActiveGeneralTab] = useState<GeneralSubTab>('system');

  const [isAddTeacherModalOpen, setAddTeacherModalOpen] = useState(false);
  const [isBulkTeacherModalOpen, setBulkTeacherModalOpen] = useState(false);

  const [classGroupToEdit, setClassGroupToEdit] = useState<ClassGroup | null>(null);
  const [classGroupToDelete, setClassGroupToDelete] = useState<ClassGroup | null>(null);
  const [isAddClassGroupModalOpen, setAddClassGroupModalOpen] = useState(false);
  const [isBulkGroupModalOpen, setBulkGroupModalOpen] = useState(false);
  const [isResetModalOpen, setResetModalOpen] = useState(false);

  const [groupFilters, setGroupFilters] = useState({ name: '', academicYear: currentAcademicYear, details: '' });
  const [groupSortConfig, setGroupSortConfig] = useState<{key: string, direction: 'ascending' | 'descending'} | null>(null);

  useEffect(() => {
    setGroupFilters(prev => ({...prev, academicYear: currentAcademicYear}));
  }, [currentAcademicYear]);


  const { subjects, grades, modes } = academicStructure;
  const subjectMap = useMemo(() => new Map(subjects.map(s => [s.id, s.name])), [subjects]);
  const curriculumMap = useMemo(() => new Map(academicStructure.curricula.map(c => [c.id, c.name])), [academicStructure.curricula]);


  function handleUpdateStructure<Key extends keyof AcademicStructure>(key: Key, items: AcademicStructure[Key]) {
    setAcademicStructure(previous => ({ ...previous, [key]: items }));
  }
  const capacityTeacherIds = new Set(initialAcademicSetup.setup.teacherCapacity.map(item => item.teacherId));
  const capacityTeachers = sharedSetup ? teachers.filter(teacher => capacityTeacherIds.has(teacher.id)) : teachers;
  const setupHasChanges = unsavedSharedSetup;

  function baseItemLinks(field: 'academicYear' | 'grade' | 'mode', value: string) {
    const counts: [string, number][] = [
      ['Class groups', setupDraft.classGroups.filter(row => row[field] === value).length],
    ];
    if (field === 'academicYear') counts.push(['Programmes', props.programs.filter(row => row.academicYear === value).length]);
    if (field === 'grade') counts.push(
      ['Programmes', props.programs.filter(row => row.grade === value).length],
      ['Subjects', academicStructure.subjects.filter(row => row.grades.includes(value)).length],
      ['Phases', phaseStructures.filter(row => row.grades.includes(value)).length],
      ['Teacher grade preferences', teachers.filter(row => row.preferredGrades?.includes(value)).length],
    );
    if (field === 'mode') counts.push(
      ['Subjects', academicStructure.subjects.filter(row => row.modes.includes(value) || row.periodsByMode.some(period => period.mode === value)).length],
      ['Teacher workload limits or preferences', teachers.filter(row => Object.hasOwn(row.maxPeriodsByMode, value) || row.preferredModes?.includes(value)).length],
    );
    return counts.flatMap(([label, count]) => count ? [`${label} (${count}) · records remain and their references need review`] : []);
  }

  const handleDeleteClassGroup = () => {
    if (classGroupToDelete) {
        setClassGroups(prev => prev.filter(cg => cg.id !== classGroupToDelete.id));
        setClassGroupToDelete(null);
    }
  };

  const sortedAndFilteredClassGroups = useMemo(() => {
    let filtered = classGroups.filter(cg =>
        cg.name.toLowerCase().includes(groupFilters.name.toLowerCase()) &&
        cg.academicYear.toLowerCase().includes(groupFilters.academicYear.toLowerCase()) &&
        `${cg.grade} - ${curriculumMap.get(cg.curriculumId) || ''}`.toLowerCase().includes(groupFilters.details.toLowerCase())
    );

    if (groupSortConfig !== null) {
        filtered.sort((a, b) => {
            const aVal = a[groupSortConfig.key as keyof ClassGroup];
            const bVal = b[groupSortConfig.key as keyof ClassGroup];
            if (aVal < bVal) return groupSortConfig.direction === 'ascending' ? -1 : 1;
            if (aVal > bVal) return groupSortConfig.direction === 'ascending' ? 1 : -1;
            return 0;
        });
    }

    return filtered;
  }, [classGroups, groupFilters, groupSortConfig, curriculumMap]);
  
  const requestGroupSort = (key: string) => {
    let direction: 'ascending' | 'descending' = 'ascending';
    if (groupSortConfig && groupSortConfig.key === key && groupSortConfig.direction === 'ascending') {
        direction = 'descending';
    }
    setGroupSortConfig({ key, direction });
  };
  
  const handleGroupFilterChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setGroupFilters(prev => ({ ...prev, [name]: value }));
  };
  
  const getGroupSortIcon = (key: string) => {
    if (!groupSortConfig || groupSortConfig.key !== key) {
        return <ArrowsUpDownIcon className="h-4 w-4 text-gray-400" />;
    }
    return groupSortConfig.direction === 'ascending' ? <ArrowUpIcon className="h-4 w-4" /> : <ArrowDownIcon className="h-4 w-4" />;
  };

  const canViewAcademicSetup = useMemo(() => 
    hasPermission(permissions, 'edit:settings-base') ||
    hasPermission(permissions, 'edit:settings-subjects') ||
    hasPermission(permissions, 'edit:settings-classgroups') ||
    hasPermission(permissions, 'edit:settings-phases') ||
    hasPermission(permissions, 'view:organogram') ||
    hasPermission(permissions, 'add:teacher') ||
    hasPermission(permissions, 'import:teachers'), 
  [permissions]);

  return (
    <div className={focused ? 'academic-workspace space-y-2' : 'academic-workspace mx-auto max-w-[100rem] space-y-4'}>
      <nav aria-label="Settings sections" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 dark:border-slate-700">
        {canViewAcademicSetup && <TabButton underline tabId="academicSetup" label="Academic Setup" activeTab={activeTab} setActiveTab={setActiveTab as (tabId: string) => void} />}
        {props.learnerProjections && <TabButton underline tabId="projections" label="Learner Projections" activeTab={activeTab} setActiveTab={setActiveTab as (tabId: string) => void} />}
        {access?.admin && <TabButton underline tabId="access" label="User Access" activeTab={activeTab} setActiveTab={setActiveTab as (tabId: string) => void} />}
        {hasPermission(permissions, 'edit:settings-permissions') && <TabButton underline tabId="permissions" label="Permissions" activeTab={activeTab} setActiveTab={setActiveTab as (tabId: string) => void} />}
        {hasPermission(permissions, 'edit:settings-general') && <TabButton underline tabId="general" label="System settings" activeTab={activeTab} setActiveTab={setActiveTab as (tabId: string) => void} />}
        {activeTab === 'projections' && props.onOpenPlanningAllocations && <button type="button"
          className="ml-auto my-1 rounded-lg border border-teal-200 px-3 py-1.5 text-sm font-semibold text-teal-800 dark:border-teal-700 dark:text-teal-200"
          onClick={props.onOpenPlanningAllocations}>Open allocations <span aria-hidden="true">→</span></button>}
      </nav>

      <div hidden={activeTab !== 'projections'}>{props.learnerProjections}</div>
      <div hidden={activeTab !== 'academicSetup' || setupYear !== '2027'}>
        {canViewAcademicSetup && supportsSetup2027 && setupYear === '2027' && <AcademicSetupCatalogue teacherRequest={props.teacherRequest} />}
      </div>

      {activeTab === 'access' && access?.admin && <TeacherAccess teachers={teachers} tenant={currentTenantId} />}
      {activeTab === "access" && access?.admin && <WorkspaceBackups key={props.workspaceSetupId} setup={props.workspaceSetupId} />}
      {activeTab === 'academicSetup' && canViewAcademicSetup && setupYear === '2026' && (
        <div className="space-y-4">
            {sharedSetup && (
              <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 sm:p-5" aria-busy={sharedSetup.busy}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">Shared academic setup</h2>
                    <p className="mt-1 text-sm text-brand-text-light dark:text-slate-300">Set up classes, subjects, and teacher capacity for allocations.</p>
                    <p role="status" className="mt-1 text-sm text-brand-text-light dark:text-slate-300">
                      {sharedSetup.busy ? 'Updating academic setup…' :
                        setupHasChanges ? (sharedSetup.error ? 'Changes need attention.' : 'Saving changes…') :
                        sharedSetup.saved?.savedAt ? `Version ${sharedSetup.saved.version} saved for staff.` :
                        'Using the sample academic setup.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {onOpenAllocations && <button type="button" disabled={sharedSetup.busy || !sharedSetup.saved || setupHasChanges}
                      onClick={onOpenAllocations}
                      className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-50 dark:border-slate-600">Open allocations</button>}
                    {sharedSetup.error && setupHasChanges && <button type="button" disabled={sharedSetup.busy} onClick={() => void sharedSetup.save(setupDraft)}
                      className="rounded-md bg-brand-primary px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Retry save</button>}
                  </div>
                </div>
                {sharedSetup.error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{sharedSetup.error}</p>}
              </section>
            )}
            <fieldset disabled={Boolean(sharedSetup && (sharedSetup.busy || !sharedSetup.saved))} className="space-y-4">
            <nav aria-label="Academic setup sections" className="p-1.5 bg-gray-100 dark:bg-slate-800/50 rounded-lg flex flex-wrap gap-1 self-start">
                {hasPermission(permissions, 'edit:settings-base') && <TabButton underline tabId="baseItems" label="Years & curriculum" activeTab={activeAcademicTab} setActiveTab={setActiveAcademicTab as (tabId: string) => void} />}
                {hasPermission(permissions, 'edit:settings-subjects') && <TabButton underline tabId="subjects" label="Subjects" activeTab={activeAcademicTab} setActiveTab={setActiveAcademicTab as (tabId: string) => void} />}
                {hasPermission(permissions, 'edit:settings-base') && <TabButton underline tabId="cpdCourses" label="CPD Courses" activeTab={activeAcademicTab} setActiveTab={setActiveAcademicTab as (tabId: string) => void} />}
                {hasPermission(permissions, 'edit:settings-classgroups') && <TabButton underline tabId="classGroups" label="Class Groups" activeTab={activeAcademicTab} setActiveTab={setActiveAcademicTab as (tabId: string) => void} />}
                {hasPermission(permissions, 'edit:settings-phases') && <TabButton underline tabId="phases" label="Phases & hierarchy" activeTab={activeAcademicTab} setActiveTab={setActiveAcademicTab as (tabId: string) => void} />}
                {hasPermission(permissions, 'edit:settings-base') && <TabButton underline tabId="capacity" label="Teacher capacity" activeTab={activeAcademicTab} setActiveTab={setActiveAcademicTab as (tabId: string) => void} />}
                {hasPermission(permissions, 'edit:settings-general') && <TabButton underline tabId="allocations" label="Allocation rules" activeTab={activeAcademicTab} setActiveTab={setActiveAcademicTab as (tabId: string) => void} />}
                {hasPermission(permissions, 'view:organogram') && <TabButton underline tabId="organogram" label="Organogram" activeTab={activeAcademicTab} setActiveTab={setActiveAcademicTab as (tabId: string) => void} />}
                {(hasPermission(permissions, 'add:teacher') || hasPermission(permissions, 'import:teachers')) && <TabButton underline tabId="teachers" label="Teachers" activeTab={activeAcademicTab} setActiveTab={setActiveAcademicTab as (tabId: string) => void} />}
            </nav>

            {activeAcademicTab === 'baseItems' && hasPermission(permissions, 'edit:settings-base') && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6">
                  <StructureManager title="Academic Years" items={[...academicStructure.academicYears].sort().reverse()} onUpdateItems={(items) => handleUpdateStructure('academicYears', items)} itemNoun="academic year" linkedRecords={value => baseItemLinks('academicYear', value)} />
                  <CurriculumManager academicStructure={academicStructure} onUpdateCurricula={(items: Curriculum[]) => setAcademicStructure(previous => ({
                    ...previous, curricula: [...previous.curricula.filter(item => item.tenantId !== currentTenantId), ...items],
                  }))} classGroups={setupDraft.classGroups} programmes={props.programs} phases={phaseStructures} currentTenantId={currentTenantId}/>
                  <StructureManager title="Grades" items={grades} onUpdateItems={(items) => handleUpdateStructure('grades', items)} itemNoun="grade" linkedRecords={value => baseItemLinks('grade', value)} />
                  <StructureManager title="Modes" allowModeColours items={modes} onUpdateItems={(items) => handleUpdateStructure('modes', items)} itemNoun="mode" linkedRecords={value => baseItemLinks('mode', value)} />
                </div>
                <ProgramManager 
                  programs={programs} 
                  setPrograms={setAllPrograms}
                  academicStructure={academicStructure}
                  currentTenantId={currentTenantId}
                />
              </>
            )}
            
            {activeAcademicTab === 'subjects' && hasPermission(permissions, 'edit:settings-subjects') && (
                <SubjectManager academicStructure={academicStructure} onUpdateSubjects={(items) => setAcademicStructure(previous => ({
                    ...previous, subjects: [...previous.subjects.filter(item => item.tenantId !== currentTenantId), ...items],
                }))} currentTenantId={currentTenantId} linkedRecords={id => ([
                    ['Class groups', setupDraft.classGroups.filter(row => row.subjectIds.includes(id)).length],
                    ['Teacher specialties', teachers.filter(row => row.specialties.includes(id)).length],
                    ['Allocations', props.allocations.filter(row => row.subjectId === id).length],
                ] as [string, number][]).flatMap(([label, count]) => count ? [`${label} (${count}) · records remain and their subject references need review`] : [])} />
            )}

            {activeAcademicTab === 'capacity' && hasPermission(permissions, 'edit:settings-base') && (
                <TeacherCapacitySettings teachers={capacityTeachers} modes={modes} setTeachers={setTeachers} />
            )}
            {activeAcademicTab === 'allocations' && hasPermission(permissions, 'edit:settings-general') && (
                <AllocationSettingsManager settings={allocationSettings} setSettings={setAllocationSettings} />
            )}

            {activeAcademicTab === 'cpdCourses' && hasPermission(permissions, 'edit:settings-base') && (
                <CpdManager cpdCourses={cpdCourses} setCpdCourses={setCpdCourses} teacherCpdRecords={props.teacherCpdRecords} currentTenantId={currentTenantId} />
            )}

            {activeAcademicTab === 'classGroups' && hasPermission(permissions, 'edit:settings-classgroups') && (
                <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                    <div className="flex flex-col sm:flex-row justify-between items-center mb-4">
                        <h3 className="text-lg font-semibold text-brand-dark dark:text-white">Class Groups ({classGroups.length})</h3>
                        <div className="flex items-center gap-2">
                            <button onClick={() => setBulkGroupModalOpen(true)} className="bg-brand-dark-gray text-white px-3 py-2 text-sm rounded-md flex items-center gap-1.5 font-medium hover:bg-slate-800 transition-colors"><ArrowUpTrayIcon className="w-4 h-4"/> Import Groups</button>
                            <button onClick={() => setAddClassGroupModalOpen(true)} className="bg-brand-primary text-white px-3 py-2 text-sm rounded-md flex items-center gap-1.5 font-medium hover:bg-rose-900 transition-colors"><PlusIcon className="w-4 h-4"/> Add Group</button>
                        </div>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-gray-200 dark:divide-slate-700">
                            <thead className="bg-gray-50 dark:bg-slate-700/50">
                                <tr>
                                    <th scope="col" className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"><div className="flex items-center gap-1 cursor-pointer" onClick={() => requestGroupSort('name')}>Name {getGroupSortIcon('name')}</div></th>
                                    <th scope="col" className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"><div className="flex items-center gap-1 cursor-pointer" onClick={() => requestGroupSort('academicYear')}>Year {getGroupSortIcon('academicYear')}</div></th>
                                    <th scope="col" className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider"><div className="flex items-center gap-1 cursor-pointer" onClick={() => requestGroupSort('grade')}>Details {getGroupSortIcon('grade')}</div></th>
                                    <th scope="col" className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Learners</th>
                                    <th scope="col" className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Subjects</th>
                                    <th scope="col" className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">Actions</th>
                                </tr>
                                <tr>
                                    <th className="px-2 py-2"><TableFilterInput type="text" name="name" placeholder="Filter..." value={groupFilters.name} onChange={handleGroupFilterChange} /></th>
                                    <th className="px-2 py-2"><TableFilterInput type="text" name="academicYear" placeholder="Filter..." value={groupFilters.academicYear} onChange={handleGroupFilterChange} /></th>
                                    <th className="px-2 py-2"><TableFilterInput type="text" name="details" placeholder="Filter..." value={groupFilters.details} onChange={handleGroupFilterChange} /></th>
                                    <th className="px-2 py-2"></th>
                                    <th className="px-2 py-2"></th>
                                    <th className="px-2 py-2"></th>
                                </tr>
                            </thead>
                            <tbody className="bg-white dark:bg-transparent divide-y divide-gray-200 dark:divide-slate-700">
                                {sortedAndFilteredClassGroups.map(cg => (
                                    <tr key={cg.id}>
                                        <td className="px-4 py-3 font-medium text-gray-900 dark:text-gray-200">{cg.name}</td>
                                        <td className="px-4 py-3 text-gray-500 dark:text-gray-400">{cg.academicYear}</td>
                                        <td className="px-4 py-3 text-gray-500 dark:text-gray-400">{cg.grade} &bull; <AcademicColourLabel kind="curriculum" value={cg.curriculumId}>{curriculumMap.get(cg.curriculumId)}</AcademicColourLabel> &bull; <AcademicColourLabel kind="mode" value={cg.mode}>{cg.mode}</AcademicColourLabel></td>
                                        <td className="px-4 py-3 text-gray-500 dark:text-gray-400">{cg.learnerCount}</td>
                                        <td className="px-4 py-3 text-gray-500 dark:text-gray-400" title={cg.subjectIds.map(id => subjectMap.get(id)).join(', ')}>{cg.subjectIds.length} subjects</td>
                                        <td className="px-4 py-3"><div className="flex items-center space-x-2"><button onClick={() => setClassGroupToEdit(cg)} className="text-brand-accent hover:text-amber-700"><PencilIcon className="h-5 w-5"/></button><button onClick={() => setClassGroupToDelete(cg)} aria-label={`Delete ${cg.name}`} aria-haspopup="dialog" className="text-red-600 hover:text-red-800"><TrashIcon className="h-5 w-5"/></button></div></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
            
            {activeAcademicTab === 'phases' && hasPermission(permissions, 'edit:settings-phases') && (
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
                    <PhaseStructureManager 
                        phaseStructures={phaseStructures} 
                        setPhaseStructures={setPhaseStructures} 
                        academicStructure={academicStructure} 
                        teachers={teachers}
                        currentTenantId={currentTenantId}
                    />
                    <PositionManager 
                        academicStructure={academicStructure}
                        setAcademicStructure={setAcademicStructure}
                        teachers={teachers}
                        currentTenantId={currentTenantId}
                    />
                </div>
            )}
            
            {activeAcademicTab === 'organogram' && hasPermission(permissions, 'view:organogram') && (
                <Organogram {...props} />
            )}

            {activeAcademicTab === 'teachers' && (hasPermission(permissions, 'add:teacher') || hasPermission(permissions, 'import:teachers')) && (
                 <div className="space-y-6">
                    <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                        <h3 className="text-lg font-semibold text-brand-dark dark:text-white">Teacher Management Tools</h3>
                        <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">Quickly add or import multiple teachers into the system.</p>
                        <div className="mt-4 flex flex-wrap gap-4">
                            {hasPermission(permissions, 'add:teacher') && <button onClick={() => setAddTeacherModalOpen(true)} className="bg-brand-primary text-white px-4 py-2 text-sm rounded-md flex items-center gap-2 font-medium hover:bg-rose-900 transition-colors"><PlusIcon className="w-4 h-4"/> Add Single Teacher</button>}
                            {hasPermission(permissions, 'import:teachers') && <button onClick={() => setBulkTeacherModalOpen(true)} className="bg-brand-dark-gray text-white px-4 py-2 text-sm rounded-md flex items-center gap-2 font-medium hover:bg-slate-800 transition-colors"><ArrowUpTrayIcon className="w-4 h-4"/> Bulk Import Teachers</button>}
                        </div>
                    </div>
                </div>
            )}
            </fieldset>
        </div>
      )}

      {activeTab === 'permissions' && hasPermission(permissions, 'edit:settings-permissions') && (
        <PermissionsManager
            academicStructure={academicStructure}
            setAcademicStructure={setAcademicStructure}
        />
      )}

      {activeTab === 'general' && hasPermission(permissions, 'edit:settings-general') && (
        <div className="space-y-6">
            <nav aria-label="System settings sections" className="flex flex-wrap gap-x-3 border-b border-slate-200 dark:border-slate-700">
                <TabButton underline tabId="email" label="Email" activeTab={activeGeneralTab} setActiveTab={setActiveGeneralTab as (tabId: string) => void} />
                <TabButton underline tabId="notifications" label="Notifications" activeTab={activeGeneralTab} setActiveTab={setActiveGeneralTab as (tabId: string) => void} />
                {hasPermission(permissions, 'view:audit-log') && <TabButton underline tabId="system" label="System" activeTab={activeGeneralTab} setActiveTab={setActiveGeneralTab as (tabId: string) => void} />}
            </nav>
            {activeGeneralTab === 'email' && <EmailSettingsManager generalSettings={generalSettings} setGeneralSettings={setGeneralSettings} />}
            {activeGeneralTab === 'notifications' && <NotificationSettingsManager currentUser={currentUser!} setTeachers={setTeachers} />}
            {activeGeneralTab === 'system' && hasPermission(permissions, 'view:audit-log') && (
                <div className="space-y-6">
                    <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                        <h3 className="text-lg font-semibold">Audit Log</h3>
                        <p className="text-sm text-gray-500 mt-1">A log of all significant actions taken by users in the application.</p>
                        <AuditTrailViewer logs={auditLog} teachers={teachers} />
                    </div>
                    <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                        <h3 className="text-lg font-semibold">Simulated Backend Architecture</h3>
                        <p className="text-sm text-gray-500 mt-1">This application simulates a best-practice architecture for complex tasks like timetabling.</p>
                        <ul className="list-disc list-inside mt-2 text-sm space-y-1 text-gray-700 dark:text-gray-300">
                            <li><strong>Job Queue:</strong> When "Generate" is clicked, the request is conceptually sent to a job queue (like RabbitMQ or AWS SQS).</li>
                            <li><strong>OR-Tools Solver:</strong> A separate worker service (e.g., a Python microservice or a serverless function with a long timeout) would pick up the job. This service would use a powerful constraint solver like Google's OR-Tools to find an optimal solution.</li>
                            <li><strong>Reproducibility:</strong> The solver returns a solution, conflicts, an objective score, and a unique seed/version, ensuring results can be reproduced for debugging and analysis.</li>
                            <li><strong>Auditing:</strong> The full input and output of the solver job are saved to the audit trail for complete transparency.</li>
                        </ul>
                    </div>
                     <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm border border-red-200 dark:border-red-800/50">
                        <h3 className="text-lg font-semibold text-red-800 dark:text-red-300">System Actions</h3>
                        <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">These are destructive actions. Please be certain before proceeding.</p>
                        <div className="mt-4">
                            {hasPermission(permissions, 'action:reset-app') && (
                                <>
                                <button onClick={() => setResetModalOpen(true)} className="bg-red-600 text-white px-4 py-2 text-sm rounded-md font-semibold hover:bg-red-700">Reset this browser’s workspace</button>
                                <p className="text-xs text-gray-500 dark:text-gray-500 mt-2">This clears the workspace saved by this browser and reloads the sample records.</p>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
      )}
      
      {isAddTeacherModalOpen && <AddEditTeacherModal isOpen={isAddTeacherModalOpen} onClose={() => setAddTeacherModalOpen(false)} setTeachers={setTeachers} academicStructure={academicStructure} teachers={teachers} currentTenantId={currentTenantId} />}
      {isBulkTeacherModalOpen && <BulkImportModal isOpen={isBulkTeacherModalOpen} onClose={() => setBulkTeacherModalOpen(false)} setTeachers={setTeachers} academicStructure={academicStructure} teachers={teachers} currentTenantId={currentTenantId} />}

      {(isAddClassGroupModalOpen || classGroupToEdit) && <AddEditClassGroupModal isOpen={true} onClose={() => { setAddClassGroupModalOpen(false); setClassGroupToEdit(null); }} setClassGroups={setClassGroups} academicStructure={academicStructure} existingGroup={classGroupToEdit} currentAcademicYear={currentAcademicYear} currentTenantId={currentTenantId} />}
      {isBulkGroupModalOpen && <BulkImportClassGroupsModal isOpen={isBulkGroupModalOpen} onClose={() => setBulkGroupModalOpen(false)} academicStructure={academicStructure} setClassGroups={setClassGroups} classGroups={classGroups} currentTenantId={currentTenantId} />}
      
      {classGroupToDelete && <SettingsDeleteDialog onClose={() => setClassGroupToDelete(null)} onConfirm={handleDeleteClassGroup}
        title="Delete Class Group" removed={[classGroupToDelete.name, 'Subject and timetable links saved on this group']}
        linked={[
          `Curriculum: ${curriculumMap.get(classGroupToDelete.curriculumId) ?? classGroupToDelete.curriculumId}`,
          ...((props.allocations.some(row => row.classGroupId === classGroupToDelete.id))
            ? [`Allocations (${props.allocations.filter(row => row.classGroupId === classGroupToDelete.id).length}) · records remain and their group references need review`] : []),
        ]} />}
      {isResetModalOpen && <SettingsDeleteDialog onClose={() => setResetModalOpen(false)} onConfirm={() => {
        setResetModalOpen(false);
        onResetState();
      }} title="Reset saved workspace" removed={['This browser’s saved workspace and local edits', 'The local sample allocation plan']}
        linked={['The workspace opens again using its saved Cloudflare data or sample records.']} confirmLabel="Reset workspace" />}

    </div>
  );
};

export default Settings;
