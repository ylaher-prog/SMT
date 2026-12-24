import { csvRowError, csvRowIssues, type CsvIssue } from '../utils/csvIssues';

import React, { useState, useMemo, useEffect } from 'react';
import Modal from './Modal';
import FileUpload from './FileUpload';
import type { Teacher, SalaryInfo } from '../types';
import { ArrowDownTrayIcon } from './Icons';

interface BulkImportSalaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  teachers: Teacher[];
  setTeachers: React.Dispatch<React.SetStateAction<Teacher[]>>;
}

type ParsedRow = {
    teacherName?: string;
    teacherId?: string;
    salaryInfo?: SalaryInfo;
    error?: string;
    csvIssue?: CsvIssue;
}

const BulkImportSalaryModal: React.FC<BulkImportSalaryModalProps> = ({ isOpen, onClose, teachers, setTeachers }) => {
    const [csvRows, setCsvRows] = useState<string[][]>([]);
    useEffect(() => { if (!isOpen) setCsvRows([]); }, [isOpen]);

    const teacherCodeMap = useMemo(() => {
        const map = new Map<string, Teacher>();
        teachers.forEach(t => {
            if (t.employeeCode) {
                map.set(t.employeeCode.toLowerCase(), t);
            }
        });
        return map;
    }, [teachers]);

    const parsedData = useMemo((): ParsedRow[] => {
        const [header, ...dataLines] = csvRows;
        if (!header) return [];
        const headerLine = header.map(value => value.toLowerCase().replace(/[\s\(\)-]+/g, ''));
        
        const h = {
            code: headerLine.indexOf('employeecode'),
            surname: headerLine.indexOf('surname'),
            names: headerLine.indexOf('fullnames'),
            salary: headerLine.indexOf('edsalary'),
            medallowance: headerLine.indexOf('edmedallowance'),
            tax: headerLine.indexOf('ddtax'),
            uifded: headerLine.indexOf('dduif'),
            medaidded: headerLine.indexOf('ddmedicalaid'),
            vitalityded: headerLine.indexOf('ddvitality'),
            uifcc: headerLine.indexOf('ccuif'),
            sdl: headerLine.indexOf('ccsdl'),
            provident: headerLine.indexOf('ccprovidentfund'),
            totalearn: headerLine.indexOf('totalearnings'),
            totalded: headerLine.indexOf('totaldeductions'),
            nett: headerLine.indexOf('nettpay'),
            totalcc: headerLine.indexOf('totalcompanycontributions'),
            cost: headerLine.indexOf('salarycost'),
        };

        const missingHeaders = [
            ...(h.code < 0 ? ['Employee Code'] : []),
            ...(h.salary < 0 ? ['ED-Salary'] : []),
            ...(h.nett < 0 ? ['Nett Pay'] : []),
        ];
        if (missingHeaders.length) return [csvRowError(`Missing required headings: ${missingHeaders.join(', ')}.`, 0)];
        
        return dataLines.map((cols, index): ParsedRow => {
            const employeeCode = cols[h.code];

            if (!employeeCode) {
                return csvRowError(`Employee Code is missing.`, index + 1, h.code);
            }

            const teacher = teacherCodeMap.get(employeeCode.toLowerCase());

            if (!teacher) {
                return csvRowError(`Teacher with Employee Code "${employeeCode}" not found.`, index + 1, h.code);
            }

            const getNum = (index: number) => parseFloat(cols[index]) || 0;

            const salaryInfo: SalaryInfo = {
                employeeCode,
                salary: getNum(h.salary),
                medicalAllowance: getNum(h.medallowance),
                tax: getNum(h.tax),
                uifDeduction: getNum(h.uifded),
                medicalAidDeduction: getNum(h.medaidded),
                vitalityDeduction: getNum(h.vitalityded),
                uifContribution: getNum(h.uifcc),
                sdlContribution: getNum(h.sdl),
                providentFundContribution: getNum(h.provident),
                totalEarnings: getNum(h.totalearn),
                totalDeductions: getNum(h.totalded),
                nettPay: getNum(h.nett),
                totalCompanyContributions: getNum(h.totalcc),
                salaryCost: getNum(h.cost),
            };

            return { teacherName: teacher.fullName, teacherId: teacher.id, salaryInfo };
        });

    }, [csvRows, teacherCodeMap]);

    const hasErrors = useMemo(() => parsedData.some(p => p.error), [parsedData]);

    const handleImport = () => {
        if (hasErrors || parsedData.length === 0) {
            alert("Cannot import. Please fix errors in the CSV file.");
            return;
        }

        const updates = new Map<string, SalaryInfo>();
        parsedData.forEach(row => {
            if (row.teacherId && row.salaryInfo) {
                updates.set(row.teacherId, row.salaryInfo);
            }
        });

        setTeachers(prevTeachers => 
            prevTeachers.map(t => 
                updates.has(t.id) ? { ...t, salaryInfo: updates.get(t.id) } : t
            )
        );
        onClose();
    };

    const handleDownloadTemplate = () => {
        const headers = "Employee Code,Surname,Full Names,ED-Salary,ED-Med Allowance,DD-Tax,DD-U.I.F.,DD-Medical Aid,DD-Vitality,CC-U.I.F.,CC-SDL,CC-Provident Fund,Total Earnings,Total Deductions,Nett Pay,Total Company Contributions,Salary Cost";
        const blob = new Blob([headers], { type: 'text/csv; charset=utf-8' });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = "salary_import_template.csv";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Bulk Import Salary Data" size="xl">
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
                        <li>This process will **update** salary information for existing teachers matched by their `Employee Code`. It will not create new teachers.</li>
                        <li>The CSV must contain the exact headers provided in the template.</li>
                        <li>All monetary values should be numbers without currency symbols or commas.</li>
                    </ul>
                </div>
                
                <FileUpload onFileRead={setCsvRows} issues={csvRowIssues(parsedData)} />

                {csvRows.length > 0 && (
                    <div>
                         <h4 className="font-semibold text-gray-800 dark:text-gray-200 mb-2">Preview ({parsedData.filter(p=>!p.error).length} valid rows)</h4>
                         <div className="max-h-60 overflow-y-auto border dark:border-slate-600 rounded-md">
                            <table className="min-w-full divide-y divide-gray-200 dark:divide-slate-600 text-sm">
                                <thead className="bg-gray-50 dark:bg-slate-700">
                                    <tr>
                                        <th className="px-4 py-2 text-left font-medium text-gray-500 dark:text-gray-300">Teacher to Update</th>
                                        <th className="px-4 py-2 text-left font-medium text-gray-500 dark:text-gray-300">Nett Pay</th>
                                        <th className="px-4 py-2 text-left font-medium text-gray-500 dark:text-gray-300">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="bg-white dark:bg-transparent divide-y divide-gray-200 dark:divide-slate-600">
                                   {parsedData.map((row, index) => (
                                       <tr key={index} className={row.error ? 'bg-red-50 dark:bg-red-900/20' : ''}>
                                            <td className="px-4 py-2">{row.teacherName || 'N/A'}</td>
                                            <td className="px-4 py-2">{row.salaryInfo ? new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(row.salaryInfo.nettPay) : 'N/A'}</td>
                                            <td className="px-4 py-2">
                                                {row.error 
                                                    ? <span className="text-red-600 dark:text-red-400 font-semibold">{row.error}</span>
                                                    : <span className="text-green-600 dark:text-green-400 font-semibold">Ready to Update</span>
                                                }
                                            </td>
                                       </tr>
                                   ))}
                                </tbody>
                            </table>
                         </div>
                    </div>
                )}
                
                <div className="flex justify-end gap-4 pt-4">
                    <button type="button" onClick={onClose} className="bg-gray-200 text-gray-800 px-4 py-2 rounded-md font-semibold hover:bg-gray-300 dark:bg-slate-600 dark:text-gray-200 dark:hover:bg-slate-500">Cancel</button>
                    <button 
                        type="button" 
                        onClick={handleImport} 
                        disabled={hasErrors || parsedData.length === 0}
                        className="bg-brand-accent text-white px-4 py-2 rounded-md font-semibold hover:bg-amber-600 disabled:bg-gray-400 disabled:cursor-not-allowed"
                    >
                        Update {parsedData.filter(d => !d.error).length} Records
                    </button>
                </div>
            </div>
        </Modal>
    );
};

export default BulkImportSalaryModal;
