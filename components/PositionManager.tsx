import React, { useState } from 'react';
import type { AcademicStructure, Position, Teacher } from '../types';
import { PlusIcon, PencilIcon, TrashIcon } from './Icons';
import SettingsDeleteDialog from './SettingsDeleteDialog';
import SettingsDialog from './SettingsDialog';
import { FormInput, FormSelect, PrimaryButton } from './FormControls';

interface PositionManagerProps {
    academicStructure: AcademicStructure;
    setAcademicStructure: React.Dispatch<React.SetStateAction<AcademicStructure>>;
    currentTenantId: string;
    teachers: Teacher[];
}

const PositionManager: React.FC<PositionManagerProps> = ({ academicStructure, setAcademicStructure, currentTenantId, teachers }) => {
    const { positions } = academicStructure;

    const [editor, setEditor] = useState<Position>();
    const [positionToDelete, setPositionToDelete] = useState<Position | null>(null);

    function openEditor(position?: Position) {
        setEditor(position ? { ...position } : { id: '', name: '', permissions: [], tenantId: currentTenantId });
    }

    function handleUpdatePositions(newPositions: Position[]) {
        setAcademicStructure(prev => ({ ...prev, positions: newPositions }));
    }

    function saveEntry(event: React.FormEvent) {
        event.preventDefault();
        if (!editor || !editor.name.trim()) return;
        const position = {
            ...editor,
            id: editor.id || `pos-${Date.now()}`,
            name: editor.name.trim(),
            reportsToId: editor.reportsToId === 'none' ? undefined : editor.reportsToId,
        };
        handleUpdatePositions(editor.id ? positions.map(row => row.id === editor.id ? position : row) : [...positions, position]);
        setEditor(undefined);
    }

    const handleDeleteConfirm = () => {
        if (positionToDelete) {
            const updatedPositions = positions.filter(p => p.id !== positionToDelete.id);
            handleUpdatePositions(updatedPositions);
            setPositionToDelete(null);
        }
    };

    return (
        <>
            <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                <h3 className="text-lg font-semibold text-brand-text-dark dark:text-white">Positions & Hierarchy</h3>
                <p className="text-sm text-brand-text-light dark:text-gray-400 mt-1">Define all staff job titles and their reporting structure.</p>
                
                <div className="mt-4 space-y-2">
                    {positions.map(pos => (
                        <div key={pos.id} className="flex items-center gap-2 p-2 rounded-md hover:bg-gray-50 dark:hover:bg-slate-700/50">
                            <div className="flex-grow">
                                <p className="font-medium text-gray-800 dark:text-gray-200">{pos.name}</p>
                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                    Reports to: {positions.find(p => p.id === pos.reportsToId)?.name || 'N/A'}
                                </p>
                            </div>
                            <button onClick={() => openEditor(pos)} aria-label={`Edit ${pos.name}`} aria-haspopup="dialog" className="text-brand-accent hover:text-amber-700 p-1"><PencilIcon className="w-4 h-4"/></button>
                            <button onClick={() => setPositionToDelete(pos)} aria-label={`Delete ${pos.name}`} aria-haspopup="dialog" className="text-red-500 hover:text-red-700 p-1"><TrashIcon className="w-4 h-4"/></button>
                        </div>
                    ))}
                </div>
                
                <PrimaryButton type="button" aria-haspopup="dialog" className="mt-4" onClick={() => openEditor()}>
                    <PlusIcon className="mr-1 inline h-4 w-4" />Add position
                </PrimaryButton>
            </div>
            {editor && <SettingsDialog compact title={editor.id ? 'Edit position' : 'Add position'} onClose={() => setEditor(undefined)}>
                <form onSubmit={saveEntry} className="space-y-4">
                    <label className="block text-sm font-medium">Position name
                        <FormInput required value={editor.name} onChange={event => setEditor({ ...editor, name: event.target.value })} />
                    </label>
                    <label className="block text-sm font-medium">Reports to
                        <FormSelect value={editor.reportsToId || 'none'} onChange={event => setEditor({ ...editor, reportsToId: event.target.value })}>
                            <option value="none">No reporting position</option>
                            {positions.filter(row => row.id !== editor.id).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
                        </FormSelect>
                    </label>
                    <div className="flex gap-2">
                        <PrimaryButton type="submit" disabled={!editor.name.trim()}>Save</PrimaryButton>
                        <button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={() => setEditor(undefined)}>Cancel</button>
                    </div>
                </form>
            </SettingsDialog>}
            {positionToDelete && (
                <SettingsDeleteDialog
                    onClose={() => setPositionToDelete(null)}
                    onConfirm={handleDeleteConfirm}
                    title="Delete Position"
                    removed={[positionToDelete.name, 'Permissions saved on this position']}
                    linked={[
                        ['Teachers assigned to this position', teachers.filter(row => row.positionId === positionToDelete.id).length],
                        ['Reporting positions', positions.filter(row => row.reportsToId === positionToDelete.id).length],
                    ].flatMap(([label, count]) => count ? [`${label} (${count}) · records remain and their position references need review`] : [])}
                />
            )}
        </>
    );
};

export default PositionManager;