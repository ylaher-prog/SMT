import { combineCsvRowErrors, csvRowError, csvRowIssues, csvRowValueError, type CsvIssue } from '../utils/csvIssues';
import { AcademicColourLabel } from './AcademicColours';

import React, { useState, useMemo, useEffect } from 'react';
import Modal from './Modal';
import FileUpload from './FileUpload';
import type { AcademicStructure, ClassGroup, Subject } from '../types';
import { ArrowDownTrayIcon } from './Icons';

interface BulkImportClassGroupsModalProps {
  isOpen: boolean;
  onClose: () => void;
  academicStructure: AcademicStructure;
  classGroups: ClassGroup[];
  setClassGroups: React.Dispatch<React.SetStateAction<ClassGroup[]>>;
  currentTenantId: string;
}

type ParsedGroup = {
  name: string;
  academicYear: string;
  curriculumId: string;
  grade: string;
  mode: string;
  learnerCount: number;
  subjectNames: string[];
  subjectIds: string[];
  addToTimetable: boolean;
  isUpdate?: boolean;
  existingGroupId?: string;
  csvIssue?: CsvIssue;
  csvIssues?: CsvIssue[];
}

const BulkImportClassGroupsModal: React.FC<BulkImportClassGroupsModalProps> = ({ isOpen, onClose, academicStructure, classGroups, setClassGroups, currentTenantId }) => {
    const [csvRows, setCsvRows] = useState<string[][]>([]);
    useEffect(() => { if (!isOpen) setCsvRows([]); }, [isOpen]);
    const [error, setError] = useState('');
    
    const subjectNameMap = useMemo(() => new Map(academicStructure.subjects.map(s => [s.name.toLowerCase(), s.id])), [academicStructure.subjects]);
    const existingGroupMap = useMemo(() => new Map(classGroups.map(cg => [`${cg.name.toLowerCase()}|${cg.academicYear}`, cg])), [classGroups]);
    // FIX: Add curriculum name to ID map
    const curriculumNameMap = useMemo(() => new Map(academicStructure.curricula.map(c => [c.name.toLowerCase(), c.id])), [academicStructure.curricula]);


    const parsedData = useMemo<Array<ParsedGroup | ReturnType<typeof csvRowError> | ReturnType<typeof combineCsvRowErrors>>>(() => {
        const [header, ...dataLines] = csvRows;
        if (!header) return [];
        const headerLine = header.map(value => value.toLowerCase().replace(/[\s\(\)-]+/g, ''));

        const h = {
            name: headerLine.indexOf('name'),
            academicYear: headerLine.indexOf('academicyear'),
            curriculum: headerLine.indexOf('curriculum'),
            grade: headerLine.indexOf('grade'),
            mode: headerLine.indexOf('mode'),
            learnerCount: headerLine.indexOf('learnercount'),
            subjects: headerLine.indexOf('subjects'),
            addToTimetable: headerLine.indexOf('addtotimetable'),
        };

        const required = ['name', 'academicYear', 'curriculum', 'grade', 'mode', 'learnerCount', 'subjects'] as const;
        const missingHeaders = required.filter(field => h[field] < 0);
        if (missingHeaders.length) return [csvRowError(`Missing required headings: ${missingHeaders.join(', ')}.`, 0)];

        return dataLines.map((columns, index) => {
            const name = columns[h.name];
            const academicYear = columns[h.academicYear];
            const curriculumName = columns[h.curriculum];
            const grade = columns[h.grade];
            const mode = columns[h.mode];
            const learnerCountStr = columns[h.learnerCount];
            const subjectsStr = columns[h.subjects];
            const addToTimetableStr = h.addToTimetable > -1 ? columns[h.addToTimetable] : 'yes';

            const errors: ReturnType<typeof csvRowError>[] = [];
            const missing = required.filter(field => !columns[h[field]]);
            if (missing.length) errors.push(csvRowError('Enter the required values.', index + 1, ...missing.map(field => h[field])));

            if (academicYear && !/^\d{4}$/.test(academicYear.trim())) {
                errors.push(csvRowError(`Academic Year must be a 4-digit year.`, index + 1, h.academicYear));
            }
            // FIX: Validate curriculum by name and get its ID
            const curriculumId = curriculumNameMap.get(curriculumName.toLowerCase());
            if (curriculumName && !curriculumId) {
                errors.push(csvRowError(`Curriculum "${curriculumName}" not found.`, index + 1, h.curriculum));
            }
            if (grade && !academicStructure.grades.includes(grade)) {
                errors.push(csvRowError(`Grade "${grade}" not found.`, index + 1, h.grade));
            }
            if (mode && !academicStructure.modes.includes(mode)) {
                errors.push(csvRowError(`Mode "${mode}" not found.`, index + 1, h.mode));
            }
            const learnerCount = Number(learnerCountStr);
            if (learnerCountStr && (isNaN(learnerCount) || learnerCount <= 0)) {
                errors.push(csvRowError(`Learner count must be a positive number.`, index + 1, h.learnerCount));
            }
            
            const subjectNames = subjectsStr.split(';').map(s => s.trim());
            const subjectIds: string[] = [];

            for (const subName of subjectNames) {
                if(!subName) continue;
                const id = subjectNameMap.get(subName.toLowerCase());
                if (!id) {
                    errors.push(csvRowValueError(`Subject "${subName}" not found.`, index + 1, h.subjects, subName));
                } else subjectIds.push(id);
            }
            if (errors.length) return combineCsvRowErrors(errors);

            const addToTimetable = ['yes', 'true', '1'].includes(addToTimetableStr.toLowerCase());
            
            const compositeKey = `${name.toLowerCase()}|${academicYear}`;
            const existingGroup = existingGroupMap.get(compositeKey);

            return { 
                name, academicYear, curriculumId, grade, mode, learnerCount, subjectNames, subjectIds, addToTimetable,
                isUpdate: !!existingGroup,
                existingGroupId: existingGroup?.id,
            };
        });
    }, [csvRows, academicStructure, subjectNameMap, existingGroupMap, curriculumNameMap]);
    
    const importStats = useMemo(() => {
        return {
            toCreate: parsedData.filter(d => !('error' in d) && !d.isUpdate).length,
            toUpdate: parsedData.filter(d => !('error' in d) && d.isUpdate).length,
            errors: parsedData.filter(d => 'error' in d).length,
        };
    }, [parsedData]);
    
    const handleImport = () => {
        if (importStats.errors > 0) {
            setError('Cannot import. Please fix the errors in your CSV file.');
            return;
        }

        const toCreate = parsedData.filter((d): d is ParsedGroup => !('error' in d) && !d.isUpdate);
        const toUpdate = parsedData.filter((d): d is ParsedGroup => !('error' in d) && d.isUpdate);

        // FIX: Add tenantId to new class group objects to satisfy the ClassGroup type.
        const newClassGroups: ClassGroup[] = toCreate.map(item => ({
            id: `cg-${Date.now()}-${Math.random()}`,
            name: item.name,
            academicYear: item.academicYear,
            curriculumId: item.curriculumId,
            grade: item.grade,
            mode: item.mode,
            learnerCount: item.learnerCount,
            subjectIds: item.subjectIds,
            addToTimetable: item.addToTimetable,
            tenantId: currentTenantId,
        }));
        
        const groupUpdates = new Map<string, Partial<ClassGroup>>();
        toUpdate.forEach(item => {
            const updateData: Partial<ClassGroup> = {
                name: item.name,
                academicYear: item.academicYear,
                curriculumId: item.curriculumId,
                grade: item.grade,
                mode: item.mode,
                learnerCount: item.learnerCount,
                subjectIds: item.subjectIds,
                addToTimetable: item.addToTimetable,
            };
            groupUpdates.set(item.existingGroupId!, updateData);
        });

        setClassGroups(prev => {
            const updatedExisting = prev.map(cg => groupUpdates.has(cg.id) ? { ...cg, ...groupUpdates.get(cg.id) } : cg);
            return [...updatedExisting, ...newClassGroups];
        });

        onClose();
    };

    const handleDownloadTemplate = () => {
        const headers = "name,academicYear,curriculum,grade,mode,learnerCount,subjects,addToTimetable";
        const example1 = "\"Grade 10 Science A\",2024,British,10,Live,25,\"Mathematics;Physics;English\",yes";
        const example2 = "\"Grade 11 Cambridge Bio\",2024,Cambridge,11,Flipped,22,\"Biology;Chemistry\",no";
        const csvContent = [headers, example1, example2].join("\n");
        const blob = new Blob([csvContent], { type: 'text/csv; charset=utf-8' });
        const link = document.createElement("a");
        if (link.href) URL.revokeObjectURL(link.href);
        link.href = URL.createObjectURL(blob);
        link.download = "classgroup_import_template.csv";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Bulk Import Class Groups" size="xl">
            <div className="space-y-4">
                <div>
                     <div className="flex justify-between items-center">
                         <h4 className="font-semibold text-gray-800 dark:text-gray-200">Instructions</h4>
                         <button onClick={handleDownloadTemplate} className="flex items-center gap-2 text-sm text-brand-primary font-medium hover:underline">
                            <ArrowDownTrayIcon className="w-4 h-4" />
                            Download Template
                         </button>
                    </div>
                    <ul className="list-disc list-inside text-sm text-brand-text-light dark:text-gray-400 mt-2 bg-gray-50 dark:bg-slate-700/50 p-3 rounded-md">
                        <li>This tool will **update** existing groups if a matching `name` and `academicYear` is found, otherwise it will **create** a new group.</li>
                        <li><code>curriculum</code>, <code>grade</code>, and <code>mode</code> must match items defined in 'Base Items'.</li>
                         <li><code>subjects</code> must be a semicolon-separated list of valid subject names (e.g., <code>Mathematics;Physics</code>).</li>
                         <li><code>addToTimetable</code> is optional. Use 'yes' or 'no'. Defaults to 'yes' if column is omitted.</li>
                    </ul>
                </div>
                
                <FileUpload onFileRead={setCsvRows} issues={csvRowIssues(parsedData)} />

                {csvRows.length > 0 && (
                    <div>
                         <h4 className="font-semibold text-gray-800 dark:text-gray-200 mb-2">Preview ({importStats.toCreate} to create, {importStats.toUpdate} to update, {importStats.errors} errors)</h4>
                         <div className="max-h-60 overflow-y-auto border dark:border-slate-600 rounded-md">
                            <table className="min-w-full divide-y divide-gray-200 dark:divide-slate-600 text-sm">
                                <thead className="bg-gray-50 dark:bg-slate-700">
                                    <tr>
                                        <th className="px-4 py-2 text-left font-medium text-gray-500 dark:text-gray-300">Group Name</th>
                                        <th className="px-4 py-2 text-left font-medium text-gray-500 dark:text-gray-300">Details</th>
                                        <th className="px-4 py-2 text-left font-medium text-gray-500 dark:text-gray-300">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="bg-white dark:bg-transparent divide-y divide-gray-200 dark:divide-slate-600">
                                   {parsedData.map((item, index) => (
                                       <tr key={index} className={'error' in item ? 'bg-red-50 dark:bg-red-900/20' : ''}>
                                           {'error' in item ? (
                                                <td colSpan={3} className="px-4 py-2 text-red-700 dark:text-red-400">{item.error}</td>
                                           ) : (
                                               <>
                                                <td className="px-4 py-2 dark:text-gray-300">{item.name}</td>
                                                <td className="px-4 py-2 dark:text-gray-300">{item.academicYear} - {item.grade} - <AcademicColourLabel kind="curriculum" value={item.curriculumId ?? ''}>{academicStructure.curricula.find(c => c.id === item.curriculumId)?.name}</AcademicColourLabel></td>
                                                <td className="px-4 py-2 font-semibold">
                                                     {item.isUpdate 
                                                        ? <span className="text-amber-600 dark:text-amber-400">Update</span>
                                                        : <span className="text-green-600 dark:text-green-400">Create</span>
                                                    }
                                                </td>
                                               </>
                                           )}
                                       </tr>
                                   ))}
                                </tbody>
                            </table>
                         </div>
                    </div>
                )}
                
                {error && <p className="text-red-500 text-sm">{error}</p>}
                
                <div className="flex justify-end gap-4 pt-4">
                    <button type="button" onClick={onClose} className="bg-gray-200 text-gray-800 px-4 py-2 rounded-md font-semibold hover:bg-gray-300 dark:bg-slate-600 dark:text-gray-200 dark:hover:bg-slate-500">Cancel</button>
                    <button 
                        type="button" 
                        onClick={handleImport} 
                        disabled={importStats.errors > 0 || (importStats.toCreate === 0 && importStats.toUpdate === 0)}
                        className="bg-brand-accent text-white px-4 py-2 rounded-md font-semibold hover:bg-amber-600 disabled:bg-gray-400 disabled:cursor-not-allowed"
                    >
                        Import {importStats.toCreate + importStats.toUpdate} Groups
                    </button>
                </div>
            </div>
        </Modal>
    );
};

export default BulkImportClassGroupsModal;
