import React, { useEffect, useState } from 'react';
import type { Page } from '../types';
import type { Permission } from '../permissions';
import { hasPermission } from '../permissions';
import {
  AdjustmentsHorizontalIcon, ArchiveBoxIcon, Bars3Icon, BriefcaseIcon, CalendarDaysIcon,
  ChartPieIcon, ChatBubbleLeftRightIcon, ChevronDownIcon, ClipboardDocumentCheckIcon,
  ClipboardDocumentListIcon, Cog6ToothIcon, CurrencyDollarIcon, EyeIcon,
  ShoppingCartIcon, TableCellsIcon, UserPlusIcon, UsersIcon,
} from './Icons';

interface Destination {
  id: Page;
  label: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  permission: Permission;
}

const academicDestinations: Destination[] = [
  { id: 'dashboard', label: 'Dashboard', icon: ChartPieIcon, permission: 'view:dashboard' },
  { id: 'academic-team', label: 'Academic Team', icon: UsersIcon, permission: 'view:academic-team' },
  { id: 'allocations', label: 'Allocations', icon: ClipboardDocumentListIcon, permission: 'view:allocations' },
  { id: 'learner-analytics', label: 'Learner Analytics', icon: ChartPieIcon, permission: 'view:learner-analytics' },
  { id: 'timetable', label: 'Timetable', icon: TableCellsIcon, permission: 'view:timetable' },
  { id: 'observations', label: 'Monitoring', icon: EyeIcon, permission: 'view:monitoring' },
];

const operationsDestinations: Destination[] = [
  { id: 'tasks', label: 'Tasks', icon: ClipboardDocumentCheckIcon, permission: 'view:tasks' },
  { id: 'workflow', label: 'Workflow', icon: AdjustmentsHorizontalIcon, permission: 'view:workflow' },
  { id: 'parents', label: 'Parents', icon: ChatBubbleLeftRightIcon, permission: 'view:parents' },
  { id: 'leave', label: 'Leave', icon: CalendarDaysIcon, permission: 'view:leave' },
  { id: 'recruitment', label: 'Recruitment', icon: UserPlusIcon, permission: 'view:recruitment' },
  { id: 'payroll', label: 'Payroll', icon: CurrencyDollarIcon, permission: 'view:payroll' },
  { id: 'procurement', label: 'Procurement', icon: ShoppingCartIcon, permission: 'view:procurement' },
  { id: 'assets', label: 'Assets', icon: ArchiveBoxIcon, permission: 'view:assets' },
];

const settings: Destination = { id: 'settings', label: 'Settings', icon: Cog6ToothIcon, permission: 'view:settings' };

export const pageTitles: Record<Page, string> = {
  dashboard: 'Dashboard',
  'academic-team': 'Academic Team',
  allocations: 'Allocations',
  timetable: 'Timetable',
  observations: 'Monitoring',
  tasks: 'Tasks',
  workflow: 'Workflow',
  parents: 'Parents',
  leave: 'Leave',
  recruitment: 'Recruitment',
  payroll: 'Payroll',
  procurement: 'Procurement',
  assets: 'Assets',
  settings: 'Settings',
  analytics: 'Analytics',
  'learner-analytics': 'Learner Analytics',
};

interface SidebarProps {
  activePage: Page;
  setActivePage: (page: Page) => void;
  permissions: Permission[];
  mobileOpen: boolean;
}

const Sidebar = ({ activePage, setActivePage, permissions, mobileOpen }: SidebarProps) => {
  const operationsActive = operationsDestinations.some(item => item.id === activePage);
  const [operationsOpen, setOperationsOpen] = useState(operationsActive);
  const [wideViewport, setWideViewport] = useState(() => window.matchMedia('(min-width: 1280px)').matches);
  const [expanded, setExpanded] = useState<boolean>();
  const collapsed = !(expanded ?? (wideViewport && activePage !== 'settings' && activePage !== 'allocations'));
  const labelClass = collapsed ? 'lg:sr-only' : '';
  const railButton = collapsed ? 'lg:justify-center lg:px-0' : '';

  useEffect(() => {
    const viewport = window.matchMedia('(min-width: 1280px)');
    function update(event: MediaQueryListEvent) {
      setWideViewport(event.matches);
      setExpanded(undefined);
    }
    viewport.addEventListener('change', update);
    return () => viewport.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (operationsActive) setOperationsOpen(true);
  }, [operationsActive]);

  const renderDestination = ({ id, label, icon: Icon }: Destination) => (
    <button
      key={id}
      type="button"
      aria-label={label}
      title={collapsed ? label : undefined}
      aria-current={activePage === id ? 'page' : undefined}
      onClick={() => setActivePage(id)}
      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${activePage === id ? 'bg-brand-primary text-white' : 'text-slate-200 hover:bg-white/10 hover:text-white'} ${railButton}`}
    >
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className={labelClass}>{label}</span>
    </button>
  );

  const operations = operationsDestinations.filter(item => hasPermission(permissions, item.permission));

  return (
    <aside id="workspace-navigation" className={`${mobileOpen ? 'block' : 'hidden'} shrink-0 overflow-y-auto bg-brand-navy text-white max-lg:max-h-[45dvh] lg:block ${collapsed ? 'lg:w-[4.5rem]' : 'lg:w-60'}`}>
      <div className={`hidden border-b border-white/15 py-4 lg:flex ${collapsed ? 'flex-col items-center gap-2 px-2' : 'items-center justify-between gap-2 px-4'}`}>
        <span className="text-xl font-semibold tracking-tight">{collapsed ? "SMT" : "SMT HUB"}</span>
        <button type="button" className="rounded-md p-2 hover:bg-white/10 focus-visible:outline focus-visible:outline-white"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed} aria-controls="workspace-destinations"
          onClick={() => setExpanded(collapsed)}>
          <Bars3Icon className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <nav id="workspace-destinations" aria-label="Workspace" className={`space-y-1 p-3 ${collapsed ? 'lg:px-2' : ''}`}>
        {academicDestinations.filter(item => hasPermission(permissions, item.permission)).map(renderDestination)}
        {operations.length > 0 && (
          <div className="mt-3 border-t border-white/15 pt-3">
            <button
              type="button"
              aria-label="Operations"
              title={collapsed ? 'Operations' : undefined}
              onClick={() => {
                const compactDesktop = collapsed && window.matchMedia('(min-width: 1024px)').matches;
                if (compactDesktop) setExpanded(true);
                setOperationsOpen(open => compactDesktop || !open);
              }}
              aria-expanded={operationsOpen}
              aria-controls="operations-navigation"
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-200 hover:bg-white/10 hover:text-white ${railButton}`}
            >
              <BriefcaseIcon className="h-5 w-5" aria-hidden="true" />
              <span className={`flex-1 ${labelClass}`}>Operations</span>
              <ChevronDownIcon className={`h-4 w-4 ${operationsOpen ? 'rotate-180' : ''} ${collapsed ? 'lg:hidden' : ''}`} aria-hidden="true" />
            </button>
            <div id="operations-navigation" hidden={!operationsOpen} className={`ml-4 space-y-1 border-l border-white/15 pl-2 ${collapsed ? 'lg:ml-0 lg:border-none lg:pl-0' : ''}`}>
              {operations.map(renderDestination)}
            </div>
          </div>
        )}
        {hasPermission(permissions, settings.permission) && renderDestination(settings)}
      </nav>
    </aside>
  );
};

export default Sidebar;
