import { AcademicColourLabel } from './AcademicColours';
import AcademicColourPicker from './AcademicColourPicker';
import React, { useState } from 'react';
import { PlusIcon, PencilIcon, TrashIcon } from './Icons';
import SettingsDeleteDialog from './SettingsDeleteDialog';
import { FormInput, PrimaryButton } from './FormControls';
import SettingsDialog from './SettingsDialog';

interface StructureManagerProps {
  title: string;
  items: string[];
  onUpdateItems: (newItems: string[]) => void;
  itemNoun?: string;
  allowModeColours?: boolean;
  linkedRecords?: (value: string) => string[];
}

const StructureManager: React.FC<StructureManagerProps> = ({ title, items, onUpdateItems, itemNoun = 'item', allowModeColours, linkedRecords }) => {
  const [editor, setEditor] = useState<{ index: number; value: string }>();
  const [itemToDelete, setItemToDelete] = useState<string | null>(null);

  const value = editor?.value.trim() ?? '';
  const duplicate = Boolean(editor && items.some((item, index) => index !== editor.index && item.toLowerCase() === value.toLowerCase()));

  function openEditor(index: number, value: string) {
    setEditor({ index, value });
  }

  function saveEntry(event: React.FormEvent) {
    event.preventDefault();
    if (!editor || !value || duplicate) return;
    const updated = editor.index < 0 ? [...items, value] : items.map((item, index) => index === editor.index ? value : item);
    onUpdateItems(updated.sort());
    setEditor(undefined);
  }

  const handleDelete = () => {
    if (itemToDelete) {
        onUpdateItems(items.filter(i => i !== itemToDelete));
        setItemToDelete(null);
    }
  };


  return (
    <>
        <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm flex flex-col h-full">
            <h3 className="text-lg font-semibold text-brand-text-dark dark:text-white mb-4">{title}</h3>
            <PrimaryButton type="button" aria-haspopup="dialog" onClick={() => openEditor(-1, '')} className="mb-4 self-start">
                <PlusIcon className="mr-1 inline h-4 w-4" />Add {itemNoun}
            </PrimaryButton>
            <div className="flex-grow flex items-center justify-center">
                {items.length === 0 ? (
                    <p className="text-sm text-brand-text-light dark:text-gray-400 text-center py-4">No {itemNoun}s added yet.</p>
                ) : (
                    <div className="w-full space-y-2 pr-2">
                        {items.map((item, index) => (
                            <div key={index} className="flex justify-between items-center p-2 rounded-md hover:bg-gray-50 dark:hover:bg-slate-700/50">
                                <span className="text-sm text-gray-800 dark:text-gray-300">{allowModeColours ? <AcademicColourLabel kind="mode" value={item}>{item}</AcademicColourLabel> : item}</span>
                                <div className="flex items-center">
                                    {allowModeColours && <AcademicColourPicker kind="mode" value={item} label={item} />}
                                    <button onClick={() => openEditor(index, item)} aria-label={`Edit ${item}`} aria-haspopup="dialog" className="text-brand-accent hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300"><PencilIcon className="w-4 h-4"/></button>
                                    <button onClick={() => setItemToDelete(item)} aria-label={`Delete ${item}`} aria-haspopup="dialog" className="text-red-600 hover:text-red-900 dark:text-red-400 dark:hover:text-red-300 ml-2"><TrashIcon className="w-4 h-4"/></button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
        {editor && <SettingsDialog compact title={`${editor.index < 0 ? 'Add' : 'Edit'} ${itemNoun}`} onClose={() => setEditor(undefined)}>
            <form onSubmit={saveEntry} className="space-y-4">
                <label className="block text-sm font-medium">Name
                    <FormInput required value={editor.value} onChange={event => setEditor({ ...editor, value: event.target.value })} />
                </label>
                {duplicate && <p role="alert" className="text-sm text-red-700 dark:text-red-300">That {itemNoun} already exists.</p>}
                <div className="flex gap-2">
                    <PrimaryButton type="submit" disabled={!value || duplicate}>Save</PrimaryButton>
                    <button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={() => setEditor(undefined)}>Cancel</button>
                </div>
            </form>
        </SettingsDialog>}
        {itemToDelete && (
            <SettingsDeleteDialog
                onClose={() => setItemToDelete(null)}
                onConfirm={handleDelete}
                title={`Delete ${itemNoun}`}
                removed={[itemToDelete]}
                linked={linkedRecords?.(itemToDelete)}
            />
        )}
    </>
  );
};

export default StructureManager;