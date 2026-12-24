import React, { useEffect, useRef, useState } from 'react';
import { DocumentArrowUpIcon } from './Icons';
import CsvPreviewTable from './CsvPreviewTable';
import { csvError, CsvImportError, type CsvIssue } from '../utils/csvIssues';
import { readUploadCsv } from '../utils/readCsv';

interface FileUploadProps {
  onFileRead: (rows: string[][]) => void;
  issues?: CsvIssue[];
}

const FileUpload: React.FC<FileUploadProps> = ({ onFileRead, issues = [] }) => {
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const latestUpload = useRef(0);
  const [preview, setPreview] = useState<{ name: string; rows: string[][]; lineNumbers: number[]; errors: CsvIssue[] }>();
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);

  useEffect(() => () => { latestUpload.current++; }, []);

  async function handleFile(file: File) {
    const upload = ++latestUpload.current;
    setPreview(undefined);
    setError('');
    onFileRead([]);
    setReading(true);
    try {
      if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') throw new Error('Choose a CSV file.');
      if (file.size > 1024 * 1024) throw new Error('Choose a CSV file up to 1 MB.');
      const lineNumbers: number[] = [];
      const errors: CsvImportError[] = [];
      const rows = readUploadCsv(await file.text(), lineNumbers, errors);
      if (upload !== latestUpload.current) return;
      if (!errors.length && rows.length < 2) errors.push(new CsvImportError('The CSV must have a header and at least one data row.'));
      setPreview({ name: file.name, rows, lineNumbers, errors });
      if (!errors.length) onFileRead(rows);
    } catch (cause) {
      if (upload === latestUpload.current) setError(csvError(cause).message);
    } finally {
      if (upload === latestUpload.current) setReading(false);
    }
  }

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };
  
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleFile(e.dataTransfer.files[0]);
      e.dataTransfer.clearData();
    }
  };
  
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (file) void handleFile(file);
  };

  const handleClick = () => {
      inputRef.current?.click();
  }

  return (
    <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Upload CSV File</label>
        <div
            className={`flex justify-center items-center w-full px-6 py-10 border-2 border-dashed rounded-md cursor-pointer
                ${isDragging ? 'border-brand-primary bg-rose-50 dark:bg-rose-900/20' : 'border-gray-300 dark:border-slate-700 bg-gray-50 dark:bg-slate-800/50 hover:bg-gray-100 dark:hover:bg-slate-700/50'}`
            }
            onDragEnter={handleDragEnter}
            onDragLeave={handleDragLeave}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            onClick={handleClick}
        >
            <input 
                ref={inputRef}
                type="file"
                accept=".csv,text/csv"
                aria-label="Upload CSV file"
                className="hidden"
                onChange={handleFileSelect}
            />
            <div className="text-center">
                <DocumentArrowUpIcon className="mx-auto h-10 w-10 text-gray-400" />
                <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
                    <span className="font-semibold text-brand-primary">Click to upload</span> or drag and drop
                </p>
                <p className="text-xs text-gray-500">CSV file up to 1MB</p>
            </div>
        </div>
        {reading && <p role="status" className="mt-2 text-sm">Reading CSV…</p>}
        {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
        {preview && <div className="mt-3 space-y-2">
            <h4 className="break-all text-sm font-semibold">{preview.name}</h4>
            <CsvPreviewTable header={preview.rows[0] ?? []} rows={preview.rows.slice(1)}
                lineNumbers={preview.lineNumbers} issues={preview.errors.length ? preview.errors : issues} />
        </div>}
    </div>
  );
};

export default FileUpload;