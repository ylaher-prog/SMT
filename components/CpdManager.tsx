import React, { useState } from 'react';
import type { CpdCourse, TeacherCpdRecord } from '../types';
import { PlusIcon, PencilIcon, TrashIcon } from './Icons';
import AddEditCpdCourseModal from './AddEditCpdCourseModal';
import SettingsDeleteDialog from './SettingsDeleteDialog';

interface CpdManagerProps {
    cpdCourses: CpdCourse[];
    setCpdCourses: React.Dispatch<React.SetStateAction<CpdCourse[]>>;
    currentTenantId: string;
    teacherCpdRecords: TeacherCpdRecord[];
}

const CpdManager: React.FC<CpdManagerProps> = ({ cpdCourses, setCpdCourses, currentTenantId, teacherCpdRecords }) => {
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [courseToEdit, setCourseToEdit] = useState<CpdCourse | null>(null);
    const [courseToDelete, setCourseToDelete] = useState<CpdCourse | null>(null);

    const handleSave = (course: CpdCourse) => {
        if (courseToEdit) {
            setCpdCourses(prev => prev.map(c => c.id === course.id ? course : c));
        } else {
            setCpdCourses(prev => [...prev, course]);
        }
        setIsModalOpen(false);
        setCourseToEdit(null);
    };

    const handleDelete = () => {
        if (courseToDelete) {
            setCpdCourses(prev => prev.filter(c => c.id !== courseToDelete.id));
            setCourseToDelete(null);
        }
    };

    return (
        <>
            <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
                <div className="flex justify-between items-center mb-4">
                    <h3 className="text-lg font-semibold">CPD Courses</h3>
                    <button onClick={() => { setCourseToEdit(null); setIsModalOpen(true); }} className="bg-brand-primary text-white px-3 py-2 text-sm rounded-md flex items-center gap-1.5 font-medium">
                        <PlusIcon className="w-4 h-4" /> Add Course
                    </button>
                </div>
                <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-gray-200 dark:divide-slate-700">
                         <thead className="bg-gray-50 dark:bg-slate-700/50">
                            <tr>
                                <th className="px-4 py-2 text-left">Title</th>
                                <th className="px-4 py-2 text-left">Provider</th>
                                <th className="px-4 py-2 text-left">Type</th>
                                <th className="px-4 py-2 text-left">Points</th>
                                <th className="px-4 py-2 text-left">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 dark:divide-slate-700">
                            {cpdCourses.map(course => (
                                <tr key={course.id}>
                                    <td className="px-4 py-2 font-medium">{course.title}</td>
                                    <td className="px-4 py-2">{course.provider}</td>
                                    <td className="px-4 py-2">{course.type}</td>
                                    <td className="px-4 py-2">{course.points}</td>
                                    <td className="px-4 py-2">
                                        <div className="flex items-center gap-2">
                                            <button onClick={() => { setCourseToEdit(course); setIsModalOpen(true); }}><PencilIcon className="w-4 h-4 text-brand-accent"/></button>
                                            <button onClick={() => setCourseToDelete(course)} aria-label={`Delete ${course.title}`} aria-haspopup="dialog"><TrashIcon className="w-4 h-4 text-red-500"/></button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
             {isModalOpen && (
                <AddEditCpdCourseModal 
                    isOpen={isModalOpen}
                    onClose={() => setIsModalOpen(false)}
                    onSave={handleSave}
                    existingCourse={courseToEdit}
                    currentTenantId={currentTenantId}
                />
            )}
            {courseToDelete && (
                <SettingsDeleteDialog
                    onClose={() => setCourseToDelete(null)}
                    onConfirm={handleDelete}
                    title="Delete CPD Course"
                    removed={[courseToDelete.title]}
                    linked={teacherCpdRecords.some(row => row.courseId === courseToDelete.id)
                        ? [`Teacher CPD records (${teacherCpdRecords.filter(row => row.courseId === courseToDelete.id).length}) · records remain and their course references need review`] : []}
                />
            )}
        </>
    );
};

export default CpdManager;
