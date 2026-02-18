import React from 'react';
import { TranslationResponse } from '../types';
import { Copy, RefreshCw, UserCheck, BookMarked, Download } from 'lucide-react';

interface ResultDisplayProps {
  result: TranslationResponse | null;
  onCopy: (text: string) => void;
}

export const ResultDisplay: React.FC<ResultDisplayProps> = ({ result, onCopy }) => {
  if (!result) return null;

  const handleDownload = () => {
    const element = document.createElement("a");
    const file = new Blob([result.translated_text], {type: 'text/plain'});
    element.href = URL.createObjectURL(file);
    element.download = "chapter_translation.txt";
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
  };

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      {/* Main Translation */}
      <div className="bg-white rounded-xl shadow-md border border-gray-100 overflow-hidden">
        <div className="bg-primary-50 px-6 py-4 border-b border-primary-100 flex justify-between items-center">
          <h2 className="text-lg font-bold text-primary-900 flex items-center gap-2">
            <BookMarked size={20} />
            Bản Dịch
          </h2>
          <div className="flex gap-2">
            <button
              onClick={handleDownload}
              className="text-primary-700 hover:text-primary-900 hover:bg-primary-200 p-2 rounded-full transition-colors"
              title="Tải về máy (.txt)"
            >
              <Download size={18} />
            </button>
            <button
              onClick={() => onCopy(result.translated_text)}
              className="text-primary-700 hover:text-primary-900 hover:bg-primary-200 p-2 rounded-full transition-colors"
              title="Sao chép"
            >
              <Copy size={18} />
            </button>
          </div>
        </div>
        <div className="p-8 font-serif text-gray-800 leading-8 text-lg whitespace-pre-line">
          {result.translated_text}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Context Update */}
        <div className="bg-blue-50 rounded-xl p-5 border border-blue-100 shadow-sm">
          <h3 className="text-blue-900 font-semibold mb-3 flex items-center gap-2">
            <RefreshCw size={18} />
            Cập Nhật Ngữ Cảnh (Memory)
          </h3>
          <p className="text-blue-800 text-sm leading-relaxed">
            {result.context_update}
          </p>
          <button 
             onClick={() => onCopy(result.context_update)}
             className="mt-3 text-xs text-blue-600 hover:text-blue-800 font-medium hover:underline flex items-center gap-1"
          >
             <Copy size={12} /> Sao chép cập nhật
          </button>
        </div>

        {/* Character Check */}
        <div className="bg-emerald-50 rounded-xl p-5 border border-emerald-100 shadow-sm">
          <h3 className="text-emerald-900 font-semibold mb-3 flex items-center gap-2">
            <UserCheck size={18} />
            Kiểm Tra Nhân Vật
          </h3>
          <p className="text-emerald-800 text-sm leading-relaxed">
            {result.character_check}
          </p>
        </div>
      </div>
    </div>
  );
};
