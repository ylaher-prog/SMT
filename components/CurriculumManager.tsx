import { AcademicColourLabel } from './AcademicColours';
import AcademicColourPicker from './AcademicColourPicker';
import React, { useState } from 'react';
import type { Curriculum, AcademicStructure, ClassGroup, PhaseStructure, Program } from '../types';
import { PlusIcon, PencilIcon, TrashIcon } from './Icons';
import SettingsDeleteDialog from './SettingsDeleteDialog';
import { FormInput, PrimaryButton } from './FormControls';
import SettingsDialog from './SettingsDialog';

interface CurriculumManagerProps {
  academicStructure: AcademicStructure;
  onUpdateCurricula: (newCurricula: Curriculum[]) => void;
  classGroups: ClassGroup[];
  programmes: Program[];
  phases: PhaseStructure[];
  currentTenantId: string;
}

const CurriculumManager: React.FC<CurriculumManagerProps> = ({ academicStructure, onUpdateCurricula, classGroups, programmes, phases, currentTenantId }) => {
  const { curricula, subjects } = academicStructure;

  const [editor, setEditor] = useState<{ id?: string; name: string }>();
  const [curriculumToDelete, setCurriculumToDelete] = useState<Curriculum | null>(null);

  function openEditor(curriculum?: Curriculum) {
    setEditor({ id: curriculum?.id, name: curriculum?.name ?? '' });
  }

  function saveEntry(event: React.FormEvent) {
    event.preventDefault();
    const name = editor?.name.trim();
    if (!editor || !name) return;
    onUpdateCurricula(editor.id ? curricula.map(row => row.id === editor.id ? { ...row, name } : row)
      : [...curricula, { id: `curr-${Date.now()}`, tenantId: currentTenantId, name }]);
    setEditor(undefined);
  }

  const handleDelete = () => {
    if (curriculumToDelete) {
      onUpdateCurricula(curricula.filter(c => c.id !== curriculumToDelete.id));
      setCurriculumToDelete(null);
    }
  };

  return (
    <>
      <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm flex flex-col h-full">
        <h3 className="text-lg font-semibold text-brand-text-dark dark:text-white mb-4">Curricula</h3>
        <PrimaryButton type="button" aria-haspopup="dialog" onClick={() => openEditor()} className="mb-4 self-start">
          <PlusIcon className="mr-1 inline h-4 w-4" />Add curriculum
        </PrimaryButton>
        <div className="flex-grow flex items-center justify-center">
          {curricula.length === 0 ? (
            <p className="text-sm text-brand-text-light dark:text-gray-400 text-center py-4">No curricula added yet.</p>
          ) : (
            <div className="w-full space-y-2 pr-2 max-h-60 overflow-y-auto">
              {curricula.map((curriculum) => (
                <div key={curriculum.id} className="flex justify-between items-center p-2 rounded-md hover:bg-gray-50 dark:hover:bg-slate-700/50">
                  <span className="text-sm text-gray-800 dark:text-gray-300"><AcademicColourLabel kind="curriculum" value={curriculum.id}>{curriculum.name}</AcademicColourLabel></span>
                  <div className="flex items-center">
                    <AcademicColourPicker kind="curriculum" value={curriculum.id} label={curriculum.name} />
                    <button onClick={() => openEditor(curriculum)} aria-label={`Edit ${curriculum.name}`} aria-haspopup="dialog" className="text-brand-accent hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300">
                      <PencilIcon className="w-4 h-4"/>
                    </button>
                    <button onClick={() => setCurriculumToDelete(curriculum)} aria-label={`Delete ${curriculum.name}`} aria-haspopup="dialog" className="text-red-600 hover:text-red-900 dark:text-red-400 dark:hover:text-red-300 ml-2">
                      <TrashIcon className="w-4 h-4"/>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {editor && <SettingsDialog compact title={editor.id ? 'Edit curriculum' : 'Add curriculum'} onClose={() => setEditor(undefined)}>
        <form onSubmit={saveEntry} className="space-y-4">
          <label className="block text-sm font-medium">Curriculum name
            <FormInput required value={editor.name} onChange={event => setEditor({ ...editor, name: event.target.value })} />
          </label>
          <div className="flex gap-2">
            <PrimaryButton type="submit" disabled={!editor.name.trim()}>Save</PrimaryButton>
            <button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={() => setEditor(undefined)}>Cancel</button>
          </div>
        </form>
      </SettingsDialog>}
      {curriculumToDelete && (
        <SettingsDeleteDialog
          onClose={() => setCurriculumToDelete(null)}
          onConfirm={handleDelete}
          title="Delete Curriculum"
          removed={[curriculumToDelete.name]}
          linked={[
            ['Subjects', subjects.filter(row => row.curriculumIds.includes(curriculumToDelete.id)).length],
            ['Class groups', classGroups.filter(row => row.curriculumId === curriculumToDelete.id).length],
            ['Programmes', programmes.filter(row => row.curriculumId === curriculumToDelete.id).length],
            ['Phases', phases.filter(row => row.curriculumIds.includes(curriculumToDelete.id)).length],
          ].flatMap(([label, count]) => count ? [`${label} (${count}) · records remain and their curriculum references need review`] : [])}
        />
      )}
    </>
  );
};

export default CurriculumManager;