import React, { useRef, useState } from 'react';
import { Upload, Zap, Book, RotateCcw } from 'lucide-react';

interface InputAreaProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  icon?: React.ReactNode;
  height?: string;
  onImport?: (file: File) => void;
  accept?: string;
  onQuickConvert?: () => void;
  onLoadDict?: (file: File) => void;
  onImportCsv?: (file: File) => void;
}

export const InputArea: React.FC<InputAreaProps> = ({ 
  label, 
  value, 
  onChange, 
  placeholder, 
  icon,
  height = "h-40",
  onImport,
  accept,
  onQuickConvert,
  onLoadDict,
  onImportCsv
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dictInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>, callback?: (f: File) => void) => {
    const file = event.target.files?.[0];
    if (file && callback) {
      callback(file);
    }
    // Reset value to allow re-selecting the same file if needed
    if (event.target) event.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (onImport) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (onImport && e.dataTransfer.files && e.dataTransfer.files[0]) {
      onImport(e.dataTransfer.files[0]);
    }
  };

  return (
    <div className="flex flex-col gap-2 w-full">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 uppercase tracking-wide">
          {icon}
          {label}
        </label>
        
        <div className="flex gap-2 flex-wrap">
          {/* Resume from CSV Button */}
          {onImportCsv && (
            <>
              <input 
                type="file" 
                ref={csvInputRef}
                style={{ display: 'none' }} // Ensure hidden but accessible via ref
                accept=".csv,text/csv,application/vnd.ms-excel,application/csv,text/plain"
                onChange={(e) => handleFileChange(e, onImportCsv)}
              />
              <button 
                type="button"
                onClick={() => csvInputRef.current?.click()}
                className="flex items-center gap-1.5 text-xs font-medium text-blue-700 bg-blue-100 hover:bg-blue-200 border border-blue-200 px-3 py-1.5 rounded-md shadow-sm transition-all transform active:scale-95"
                title="Tải file CSV đã xuất để dịch tiếp"
              >
                <RotateCcw size={14} />
                Khôi phục CSV
              </button>
            </>
          )}

          {/* Dictionary Load Button */}
          {onLoadDict && (
             <>
              <input 
                type="file" 
                ref={dictInputRef}
                style={{ display: 'none' }}
                accept=".txt,text/plain"
                onChange={(e) => handleFileChange(e, onLoadDict)}
              />
              <button 
                type="button"
                onClick={() => dictInputRef.current?.click()}
                className="flex items-center gap-1.5 text-xs font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 border border-gray-200 px-3 py-1.5 rounded-md shadow-sm transition-all"
                title="Tải Vietphrase.txt"
              >
                <Book size={14} />
                Nạp VP
              </button>
            </>
          )}

          {/* Main File Import (Text/Epub) */}
          {onImport && (
            <>
              <input 
                type="file" 
                ref={fileInputRef}
                style={{ display: 'none' }}
                accept={accept}
                onChange={(e) => handleFileChange(e, onImport)}
              />
              <button 
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 text-xs font-medium text-white bg-primary-500 hover:bg-primary-600 px-3 py-1.5 rounded-md shadow-sm transition-all transform active:scale-95"
                title="Upload file content"
              >
                <Upload size={14} />
                Tải Ebook
              </button>
            </>
          )}

          {/* Quick Convert Button */}
          {onQuickConvert && (
            <button 
              type="button"
              onClick={onQuickConvert}
              className="flex items-center gap-1.5 text-xs font-medium text-yellow-700 bg-yellow-100 hover:bg-yellow-200 border border-yellow-200 px-3 py-1.5 rounded-md shadow-sm transition-all transform active:scale-95"
              title="Dịch thô (Quick Trans)"
            >
              <Zap size={14} />
              Quick Convert
            </button>
          )}
        </div>
      </div>
      
      <div 
        className={`relative w-full transition-all duration-200 ${isDragging ? 'scale-[1.01]' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <textarea
          className={`w-full ${height} p-4 border rounded-lg outline-none resize-none bg-white shadow-sm transition-all font-mono text-sm leading-relaxed
            ${isDragging ? 'border-primary-500 ring-2 ring-primary-200' : 'border-gray-300 focus:ring-2 focus:ring-primary-500 focus:border-transparent'}
          `}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
        />
        
        {isDragging && (
          <div className="absolute inset-0 bg-primary-50/90 backdrop-blur-sm border-2 border-dashed border-primary-500 rounded-lg flex flex-col items-center justify-center text-primary-600 animate-fade-in pointer-events-none z-10">
            <Upload size={48} className="mb-2 animate-bounce" />
            <p className="font-semibold text-lg">Thả file vào đây</p>
          </div>
        )}
      </div>
    </div>
  );
};