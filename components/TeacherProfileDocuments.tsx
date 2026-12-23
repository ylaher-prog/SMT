import React from 'react';
import { workspaceAttachment } from '../utils/useBrowserWorkspace';
import type { Teacher, TeacherDocument } from '../types';
import { ArrowUpTrayIcon, ArrowDownTrayIcon, TrashIcon } from './Icons';

interface TeacherProfileDocumentsProps {
    teacher: Teacher;
    teacherDocs: TeacherDocument[];
    setDocuments: React.Dispatch<React.SetStateAction<TeacherDocument[]>>;
    currentTenantId: string;
}

const TeacherProfileDocuments: React.FC<TeacherProfileDocumentsProps> = ({ teacher, teacherDocs, setDocuments, currentTenantId }) => {
    const handleFileUpload = (file: File) => {
        const newDocument: TeacherDocument = {
            id: `doc-${Date.now()}`,
            teacherId: teacher.id,
            fileName: file.name,
            fileType: file.type,
            fileSize: file.size,
            storagePath: `teacher_documents/${teacher.id}/${file.name}`,
            ...workspaceAttachment(file),
            uploadDate: new Date().toISOString(),
            tenantId: currentTenantId,
        };
        setDocuments(prev => [...prev, newDocument]);

    };

    const handleDelete = (docId: string) => {
        if(window.confirm("Are you sure you want to delete this document?")) {
            // Real logic would also delete from Supabase storage
            setDocuments(prev => prev.filter(d => d.id !== docId));
        }
    };

    // FIX: Add a return statement to render JSX.
    return (
        <div className="bg-white dark:bg-slate-800/50 p-6 rounded-xl shadow-sm">
            <h3 className="text-lg font-semibold text-brand-text-dark dark:text-white mb-4">Document Management</h3>
            <div className="mb-6">
                <label className="block text-sm font-medium">Upload a document
                    <input className="mt-1 block w-full" type="file" onChange={event => {
                        const file = event.currentTarget.files?.[0];
                        if (file) handleFileUpload(file);
                        event.currentTarget.value = '';
                    }} />
                </label>
            </div>
            <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-slate-700">
                    <thead className="bg-gray-50 dark:bg-slate-700/50">
                        <tr>
                            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Filename</th>
                            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Size</th>
                            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Upload Date</th>
                            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-slate-700">
                        {teacherDocs.map(doc => (
                            <tr key={doc.id}>
                                <td className="px-4 py-3 font-medium">{doc.fileName}</td>
                                <td className="px-4 py-3 text-sm">{(doc.fileSize / 1024).toFixed(1)} KB</td>
                                <td className="px-4 py-3 text-sm">{new Date(doc.uploadDate).toLocaleDateString()}</td>
                                <td className="px-4 py-3">
                                    <div className="flex items-center gap-3">
                                        {doc.url && <a href={doc.url} download={doc.fileName} className="text-brand-primary" title="Download"><ArrowDownTrayIcon className="w-5 h-5"/></a>}
                                        <button onClick={() => handleDelete(doc.id)} className="text-red-500" title="Delete"><TrashIcon className="w-5 h-5"/></button>
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {teacherDocs.length === 0 && <p className="text-center text-gray-500 py-8">No documents uploaded.</p>}
            </div>
        </div>
    );
};

export default TeacherProfileDocuments;
