import React, { useState } from 'react';
import Sidebar, { pageTitles } from './Sidebar';
import { Bars3Icon, XMarkIcon } from './Icons';
import Header from './Header';
import { WorkspaceFocus, useWorkspaceFocusPreference } from './WorkspaceFocus';
import { SaveNotifications } from './SaveFeedback';
// FIX: Import Notification type
import type { Page, Teacher, AcademicStructure, Notification, PhaseStructure, Tenant } from '../types';
import type { Permission } from '../permissions';

interface LayoutProps {
  children: React.ReactNode;
  activePage: Page;
  sharedSchool?: boolean;
  workspaceSave?: {
    status: 'loading' | 'ready' | 'saving' | 'offline' | 'error' | 'conflict';
    error: string;
    cloud: boolean;
    conflicts: string[];
    resolveConflict: (keepBrowser: boolean) => Promise<void>;
  };
  setActivePage: (page: Page) => void;
  currentUser: Teacher;
  sandboxProfile?: { name: string; role?: string };
  setTeachers: React.Dispatch<React.SetStateAction<Teacher[]>>;
  isDarkMode: boolean;
  setIsDarkMode: React.Dispatch<React.SetStateAction<boolean>>;
  academicStructure: AcademicStructure;
  phaseStructures: PhaseStructure[];
  currentAcademicYear: string;
  activeSetupName?: string;
  setCurrentAcademicYear: (year: string) => void;
  permissions: Permission[];
  notifications: Notification[];
  onUpdateNotifications: (ids: string[], read: boolean) => void;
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

const Layout: React.FC<LayoutProps> = (props) => {
  const { children, activePage, setActivePage, currentUser, setTeachers, isDarkMode, setIsDarkMode, academicStructure, phaseStructures, currentAcademicYear, activeSetupName, setCurrentAcademicYear, permissions, notifications, onUpdateNotifications, selectedPhaseId, setSelectedPhaseId, selectedCurriculum, setSelectedCurriculum, selectedMode, setSelectedMode, tenants, currentTenantId, setCurrentTenantId } = props;
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [tableFilters, setTableFilters] = useState(false);
  const [focused, setFocused] = useWorkspaceFocusPreference();
  const showWorkspaceStatus = !focused || ['offline', 'error', 'conflict'].includes(props.workspaceSave?.status ?? '');
  const settings = activePage === 'settings';
  const matrix = activePage === 'allocations' && Boolean(activeSetupName);

  return (<WorkspaceFocus.Provider value={focused}>
    <div className={`flex h-dvh flex-col bg-brand-bg font-sans text-brand-text-dark dark:bg-brand-navy dark:text-gray-300 lg:flex-row ${focused ? `workspace-focus ${tableFilters ? '' : 'workspace-hide-table-filters'}` : ''}`}>
      {!focused && <div className="flex items-center justify-between bg-brand-navy px-4 py-2 text-white lg:hidden">
        <span className="font-semibold">SMT HUB <span className="ml-1 text-sm font-normal text-slate-300">QOA</span></span>
        <button
          type="button"
          aria-label={navigationOpen ? 'Close navigation' : 'Open navigation'}
          aria-expanded={navigationOpen}
          aria-controls="workspace-navigation"
          onClick={() => setNavigationOpen(open => !open)}
          className="rounded-md p-2 hover:bg-white/10"
        >
          {navigationOpen ? <XMarkIcon className="h-5 w-5" /> : <Bars3Icon className="h-5 w-5" />}
        </button>
      </div>}
      {!focused && <Sidebar
        activePage={activePage}
        setActivePage={page => {
          setActivePage(page);
          setNavigationOpen(false);
        }}
        permissions={permissions}
        mobileOpen={navigationOpen}
      />}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {props.sandboxProfile && <div className="hub-strip">SMT HUB <strong>SANDBOX</strong></div>}
        <Header
          pageTitle={pageTitles[activePage]}
          focused={focused}
          tableFilters={tableFilters}
          onToggleTableFilters={() => setTableFilters(value => !value)}
          onToggleFocus={() => { setNavigationOpen(false); setTableFilters(false); setFocused(value => !value); }}
          currentUser={currentUser}
          sandboxProfile={props.sandboxProfile}
          settings={settings}
          hideAcademicYear={matrix}
          saveLabel={settings && props.workspaceSave?.status === 'ready'
            ? (props.workspaceSave.cloud ? 'Workspace synced to Cloudflare' : 'Workspace saved in this browser') : undefined}
          showAcademicFilters={activePage === 'dashboard'}
          setTeachers={setTeachers}
          isDarkMode={isDarkMode}
          setIsDarkMode={setIsDarkMode}
          academicStructure={academicStructure}
          currentAcademicYear={currentAcademicYear}
          activeSetupName={activeSetupName}
          setCurrentAcademicYear={setCurrentAcademicYear}
          notifications={notifications}
          onUpdateNotifications={onUpdateNotifications}
          permissions={permissions}
          phaseStructures={phaseStructures}
          selectedPhaseId={selectedPhaseId}
          setSelectedPhaseId={setSelectedPhaseId}
          selectedCurriculum={selectedCurriculum}
          setSelectedCurriculum={setSelectedCurriculum}
          selectedMode={selectedMode}
          setSelectedMode={setSelectedMode}
          tenants={tenants}
          currentTenantId={currentTenantId}
          setCurrentTenantId={setCurrentTenantId}
        />
        {showWorkspaceStatus && (!settings || ['offline', 'error', 'conflict'].includes(props.workspaceSave?.status ?? '')) && <div className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100 sm:px-6">
          <strong className="mr-2 font-semibold">Sandbox</strong><span>{activePage === 'learner-analytics' ? 'Learner Analytics access' :
            matrix ? 'Academic allocations' : props.sharedSchool && (activePage === 'allocations' || activePage === 'dashboard') ? '2026 Senior Phase workspace' : 'Sample data.'}</span>
          {props.workspaceSave && <span aria-live="polite" className="ml-3">
            {props.workspaceSave.status === 'saving' ? (props.workspaceSave.cloud ? 'Syncing workspace…' : 'Saving to this browser…') :
              props.workspaceSave.status === 'error' || props.workspaceSave.status === 'conflict' ? props.workspaceSave.error :
              props.workspaceSave.status === 'offline' ? `Cloud sync paused. ${props.workspaceSave.error}` :
              props.workspaceSave.status === 'ready' ? (props.workspaceSave.cloud ? 'Workspace synced to Cloudflare' : 'Workspace saved in this browser') : ''}
          </span>}
          {props.workspaceSave?.status === 'conflict' && <div className="mt-2 flex flex-wrap items-center gap-2">
            <span>{props.workspaceSave.conflicts.map(key => key.replace(/^all/, '').replace(/([a-z])([A-Z])/g, '$1 $2')).join(', ')}</span>
            <button type="button" className="rounded border border-amber-700 px-2 py-1" onClick={() => {
              if (window.confirm('Replace the conflicting edits in this browser with the Cloudflare versions?')) void props.workspaceSave?.resolveConflict(false);
            }}>Use Cloudflare versions</button>
            <button type="button" className="rounded border border-amber-700 px-2 py-1" onClick={() => {
              if (window.confirm('Replace the conflicting Cloudflare versions with the edits from this browser?')) void props.workspaceSave?.resolveConflict(true);
            }}>Keep this browser’s edits</button>
          </div>}
        </div>}
        <main className={`min-h-0 flex-1 overflow-x-hidden overflow-y-auto ${focused ? 'p-2 sm:p-3 [--workspace-table-height:max(20rem,calc(100dvh-13rem))]' : matrix ? 'p-3 sm:p-4' : 'p-4 sm:p-6 lg:p-8'} ${settings ? 'dark:bg-slate-950' : ''} ${settings && !focused ? 'lg:pt-4' : ''}`}>
          {children}
        </main>
        <SaveNotifications />
      </div>
    </div>
  </WorkspaceFocus.Provider>);
};

export default Layout;
