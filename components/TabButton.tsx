import React from 'react';

interface TabButtonProps {
  tabId: string;
  label: string;
  activeTab: string;
  setActiveTab: (tabId: string) => void;
  underline?: boolean;
}

const TabButton: React.FC<TabButtonProps> = ({ tabId, label, activeTab, setActiveTab, underline }) => {
  const isActive = activeTab === tabId;
  return (
    <button
      type="button"
      aria-pressed={isActive}
      onClick={() => setActiveTab(tabId)}
      className={underline ? `border-b-2 px-3 py-3 text-[0.925rem] font-semibold transition-colors ${isActive
        ? 'border-brand-primary text-brand-primary dark:border-rose-400 dark:text-rose-300'
        : 'border-transparent text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'}` : `px-4 py-2 text-sm font-medium rounded-md transition-colors
        ${isActive
          ? 'bg-brand-primary text-white shadow'
          : 'text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-slate-700'}`
      }
    >
      {label}
    </button>
  );
};

export default TabButton;
