import { signOut } from './TeacherAccess';
import { useAcademicColour } from './AcademicColours';
import React, { useState, useRef, useEffect } from 'react';
import { BellIcon, PencilSquareIcon, SunIcon, MoonIcon } from './Icons';
import type { Teacher, AcademicStructure, Notification, Permission, PhaseStructure, Tenant } from '../types';
import { WorkspaceFilters, WorkspaceFocusButton } from './WorkspaceFocus';
import EditProfileModal from './EditProfileModal';
import NotificationCenter from './NotificationCenter';
import { hasPermission } from '../permissions';

interface HeaderProps {
    pageTitle: string;
    focused: boolean;
    tableFilters: boolean;
    onToggleTableFilters: () => void;
    onToggleFocus: () => void;
    currentUser: Teacher;
    sandboxProfile?: { name: string; role?: string };
    showAcademicFilters: boolean;
    settings?: boolean;
    hideAcademicYear?: boolean;
    saveLabel?: string;
    setTeachers: React.Dispatch<React.SetStateAction<Teacher[]>>;
    isDarkMode: boolean;
    setIsDarkMode: React.Dispatch<React.SetStateAction<boolean>>;
    academicStructure: AcademicStructure;
    phaseStructures: PhaseStructure[];
    currentAcademicYear: string;
    activeSetupName?: string;
    setCurrentAcademicYear: (year: string) => void;
    notifications: Notification[];
    onUpdateNotifications: (ids: string[], read: boolean) => void;
    permissions: Permission[];
    selectedPhaseId: string;
    setSelectedPhaseId: (phaseId: string) => void;
    selectedCurriculum: string;
    setSelectedCurriculum: (curriculum: string) => void;
    selectedMode: string;
    setSelectedMode: (mode: string) => void;
    tenants: Tenant[];
    currentTenantId: string | null;
    setCurrentTenantId: (tenantId: string) => void;
}

const Header: React.FC<HeaderProps> = (props) => {
  const { pageTitle, currentUser, showAcademicFilters, setTeachers, isDarkMode, setIsDarkMode, academicStructure, phaseStructures, currentAcademicYear, activeSetupName, setCurrentAcademicYear, notifications, onUpdateNotifications, permissions, selectedPhaseId, setSelectedPhaseId, selectedCurriculum, setSelectedCurriculum, selectedMode, setSelectedMode, tenants, currentTenantId, setCurrentTenantId } = props;
  const [isDropdownOpen, setDropdownOpen] = useState(false);
  const [isEditProfileOpen, setEditProfileOpen] = useState(false);
  const [isNotificationCenterOpen, setNotificationCenterOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const displayName = props.sandboxProfile?.name ?? currentUser.fullName;
  const userPositionName = props.sandboxProfile
    ? props.sandboxProfile.role
    : academicStructure.positions.find(position => position.id === currentUser.positionId)?.name || 'User';
  const unreadCount = notifications.filter(notification => !notification.read).length;
  const availableTenants = tenants.filter(tenant => currentUser.tenantIds.includes(tenant.id));
  const initials = displayName.trim().split(/\s+/).slice(0, 2).map(name => name[0]).join('');

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) setDropdownOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const phaseColour = useAcademicColour('phase', selectedPhaseId);
  const curriculumColour = useAcademicColour('curriculum', selectedCurriculum);
  const modeColour = useAcademicColour('mode', selectedMode);
  const fieldClass = 'min-w-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-sm font-medium text-brand-text-dark focus-visible:outline-brand-primary dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

  return (
    <>
      <header className={`shrink-0 border-b border-slate-200 bg-white ${props.focused ? 'px-3 py-1.5' : 'px-4 py-3 sm:px-6'} dark:border-slate-700 dark:bg-slate-900 ${props.hideAcademicYear && !props.focused ? 'sm:flex sm:items-center sm:justify-between sm:gap-4' : ''}`}>
        <div className="flex grow items-center justify-between gap-3">
          <h1 className={`${props.focused ? 'truncate text-lg' : props.settings ? 'text-3xl' : 'text-2xl'} font-bold tracking-tight text-brand-text-dark dark:text-white`}>{pageTitle}</h1>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
            <WorkspaceFocusButton focused={props.focused} onToggle={props.onToggleFocus} />
            {props.focused && <button type="button" aria-pressed={props.tableFilters}
              className="workspace-table-filter-toggle rounded-md border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-600"
              onClick={props.onToggleTableFilters}>{props.tableFilters ? 'Hide table filters' : 'Table filters'}</button>}
            {!props.focused && <>
            {props.saveLabel && <span className="hidden items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-200 md:inline-flex">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />{props.saveLabel}
            </span>}
            <button
              type="button"
              aria-label={isDarkMode ? 'Use light theme' : 'Use dark theme'}
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="rounded-full p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {isDarkMode ? <SunIcon className="h-5 w-5 text-yellow-400" /> : <MoonIcon className="h-5 w-5 text-slate-600" />}
            </button>
            <button
              type="button"
              aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
              onClick={() => setNotificationCenterOpen(true)}
              className="relative rounded-full p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <BellIcon className="h-5 w-5 text-slate-600 dark:text-slate-400" />
              {unreadCount > 0 && <span aria-hidden="true" className="absolute right-1 top-1 h-2 w-2 rounded-full bg-brand-primary ring-2 ring-white dark:ring-slate-900" />}
            </button>
            <div className="relative" ref={dropdownRef}>
              <button type="button" aria-label="Profile menu" aria-expanded={isDropdownOpen} onClick={() => setDropdownOpen(open => !open)} className="grid h-9 w-9 place-items-center rounded-full bg-brand-navy text-xs font-semibold text-white dark:bg-white dark:text-brand-navy">
                {initials}
              </button>
              {isDropdownOpen && (
                <div className="absolute right-0 z-50 mt-2 w-56 rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-800">
                  <div className="px-4 py-3">
                    <p className="text-sm font-semibold">{displayName}</p>
                    <p className="text-xs text-brand-text-light dark:text-gray-400">{userPositionName}</p>
                  </div>
                  {props.sandboxProfile && <button type="button" onClick={() => void signOut()} className="block border-t px-4 py-2 text-sm">Sign out</button>}
                  {!props.sandboxProfile && hasPermission(permissions, 'edit:teacher') && (
                    <button type="button" onClick={() => { setEditProfileOpen(true); setDropdownOpen(false); }} className="flex w-full items-center gap-2 border-t border-slate-200 px-4 py-2 text-sm hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-700">
                      <PencilSquareIcon className="h-4 w-4" /> Edit Profile
                    </button>
                  )}
                </div>
              )}
            </div>
            </>}
          </div>
        </div>
        {!props.settings && (!props.hideAcademicYear || availableTenants.length > 1) && <WorkspaceFilters label="School and filters">
          <div className={`mt-3 flex flex-wrap gap-x-3 gap-y-2 ${props.hideAcademicYear && !props.focused ? 'sm:mt-0' : ''}`}>
          {availableTenants.length > 1 && (
            <label className={`${props.hideAcademicYear ? 'flex items-center gap-2' : 'grid gap-1'} text-xs font-medium text-brand-text-light dark:text-slate-300`}>
              School
              <select className={fieldClass} value={currentTenantId ?? ''} onChange={event => setCurrentTenantId(event.target.value)}>
                {availableTenants.map(tenant => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
              </select>
            </label>
          )}
          {!props.hideAcademicYear && <label className="grid gap-1 text-xs font-medium text-brand-text-light dark:text-slate-300">
            Academic Year
            <select className={fieldClass} value={currentAcademicYear} onChange={event => setCurrentAcademicYear(event.target.value)}>
              {[...academicStructure.academicYears].sort().reverse().map(year => <option key={year} value={year}>{year === currentAcademicYear ? activeSetupName ?? year : year}</option>)}
            </select>
          </label>}
          {showAcademicFilters && hasPermission(permissions, 'view:header-phase-filter') && (
            <>
              <label className="grid gap-1 text-xs font-medium text-brand-text-light dark:text-slate-300">
                Phase
                <select className={fieldClass} style={phaseColour ? { borderInlineStart: `4px solid ${phaseColour}` } : undefined} value={selectedPhaseId} onChange={event => setSelectedPhaseId(event.target.value)}>
                  <option value="all">All Phases</option>
                  {phaseStructures.map(phase => <option key={phase.id} value={phase.id}>{phase.phase}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-xs font-medium text-brand-text-light dark:text-slate-300">
                Curriculum
                <select className={fieldClass} style={curriculumColour ? { borderInlineStart: `4px solid ${curriculumColour}` } : undefined} value={selectedCurriculum} onChange={event => setSelectedCurriculum(event.target.value)}>
                  <option value="all">All Curricula</option>
                  {academicStructure.curricula.map(curriculum => <option key={curriculum.id} value={curriculum.id}>{curriculum.name}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-xs font-medium text-brand-text-light dark:text-slate-300">
                Mode
                <select className={fieldClass} style={modeColour ? { borderInlineStart: `4px solid ${modeColour}` } : undefined} value={selectedMode} onChange={event => setSelectedMode(event.target.value)}>
                  <option value="all">All Modes</option>
                  {academicStructure.modes.map(mode => <option key={mode}>{mode}</option>)}
                </select>
              </label>
            </>
          )}
        </div></WorkspaceFilters>}
      </header>
      {isEditProfileOpen && <EditProfileModal isOpen onClose={() => setEditProfileOpen(false)} currentUser={currentUser} setTeachers={setTeachers} />}
      {isNotificationCenterOpen && (
        <NotificationCenter
          isOpen
          onClose={() => setNotificationCenterOpen(false)}
          notifications={notifications}
          onUpdateNotifications={onUpdateNotifications}
        />
      )}
    </>
  );
};

export default Header;
