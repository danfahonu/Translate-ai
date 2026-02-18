import React, { useState, useEffect, useRef } from 'react';
import { translateContent } from './services/geminiService';
import { parseAndChunkFile } from './utils/fileHelpers';
import { parseCsvToChapters } from './utils/csvParser';
import { qtEngine } from './utils/qtEngine';
import { exportToExcel } from './services/csvService';
import { AppStatus, Chapter } from './types';
import { InputArea } from './components/InputArea';
import { FileType2, Loader2, Sparkles, AlertCircle, Database, Play, Square, FileSpreadsheet, Trash2, History, Settings, RefreshCw, Gauge, Cpu, RotateCcw, Eraser } from 'lucide-react';
import { db } from './db';
import { useLiveQuery } from 'dexie-react-hooks';

const App: React.FC = () => {
  // State
  const [contextMemory, setContextMemory] = useState<string>('');
  const [status, setStatus] = useState<AppStatus>(AppStatus.IDLE);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [isFileLoading, setIsFileLoading] = useState<boolean>(false);
  const [dictSize, setDictSize] = useState<number>(0);
  const [delayMs, setDelayMs] = useState<number>(3000); // Mặc định chờ 3 giây
  const [rpm, setRpm] = useState<number>(0); // Requests Per Minute Counter
  
  // Model Selection State - Default to 2.0 Flash for balance
  const [selectedModel, setSelectedModel] = useState<string>("gemini-2.0-flash-exp");

  // Refs
  const stopSignal = useRef<boolean>(false);
  const requestTimestamps = useRef<number[]>([]); // Lưu mốc thời gian các request trong 60s

  // Live Query from DB for Queue Table
  const chapters = useLiveQuery(
    async () => {
      const result = await db.chapters.orderBy('id').toArray();
      if (result.length > 0) console.log(`UI: Loaded ${result.length} chapters from DB`);
      return result;
    },
    [], 
    [] 
  );

  // Init & RPM Monitor Loop
  useEffect(() => {
    const initApp = async () => {
      await qtEngine.init();
      setDictSize(qtEngine.getSize());
      const savedSettings = await db.settings.get('default');
      if (savedSettings?.contextMemory) {
        setContextMemory(savedSettings.contextMemory);
      }
    };
    initApp();

    // RPM Monitor: Clean old timestamps every second
    const interval = setInterval(() => {
      const now = Date.now();
      // Giữ lại các request trong vòng 60 giây qua
      const validTimestamps = requestTimestamps.current.filter(t => now - t < 60000);
      requestTimestamps.current = validTimestamps;
      setRpm(validTimestamps.length);
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  // Save Context Memory Auto
  useEffect(() => {
    const saveMemory = async () => {
      if (contextMemory) {
        try { await db.settings.put({ id: 'default', contextMemory }); } catch {}
      }
    };
    const timeout = setTimeout(saveMemory, 1000);
    return () => clearTimeout(timeout);
  }, [contextMemory]);

  // Import File & Populate Queue
  const handleFileImport = async (file: File) => {
    setIsFileLoading(true);
    setErrorMsg('');
    
    setTimeout(async () => {
      try {
        console.log("Clearing old data...");
        await db.chapters.clear();

        console.log("Parsing file...");
        const rawChapters = await parseAndChunkFile(file);
        
        if (!rawChapters || rawChapters.length === 0) {
          throw new Error("File rỗng hoặc không đọc được nội dung (0 chương).");
        }

        console.log(`Preparing to save ${rawChapters.length} chapters to DB...`);
        const dbChapters: Chapter[] = rawChapters.map(c => ({
          ...c,
          qtText: '',
          aiText: '',
          status: 'pending'
        }));

        await db.chapters.bulkAdd(dbChapters);
        console.log("Database updated successfully.");
        
      } catch (error: any) {
        console.error("Import Error:", error);
        const msg = error.name === 'DataCloneError' 
           ? "Lỗi dữ liệu: File chứa ký tự không hợp lệ." 
           : (error.message || "Lỗi không xác định khi đọc file.");
        setErrorMsg(msg);
        alert(`Lỗi: ${msg}`);
      } finally {
        setIsFileLoading(false);
      }
    }, 100); 
  };

  // NEW: Handle CSV Resume Import
  const handleCsvImport = async (file: File) => {
    // 1. Ask for confirmation FIRST (Synchronous blocking)
    if (chapters && chapters.length > 0) {
      if (!window.confirm("Hành động này sẽ XÓA danh sách hiện tại và nạp lại từ file CSV. Bạn có chắc chắn?")) {
        return; // User cancelled
      }
    }

    // 2. Start Loading UI
    setIsFileLoading(true);
    setErrorMsg('');

    // 3. Process Async
    setTimeout(async () => {
      try {
        await db.chapters.clear();
        console.log("Parsing CSV...");
        
        const restoredChapters = await parseCsvToChapters(file);
        
        await db.chapters.bulkAdd(restoredChapters);
        
        const doneCount = restoredChapters.filter(c => c.status === 'done').length;
        const pendingCount = restoredChapters.length - doneCount;
        
        alert(`Đã khôi phục thành công!\n- Tổng: ${restoredChapters.length} chương\n- Đã xong: ${doneCount}\n- Cần dịch tiếp: ${pendingCount}`);
      } catch (error: any) {
        console.error("CSV Import Error:", error);
        setErrorMsg(error.message || "Lỗi đọc file CSV.");
        alert(`Lỗi: ${error.message}`);
      } finally {
        setIsFileLoading(false);
      }
    }, 50);
  };

  // Load Dictionary
  const handleLoadDict = async (file: File) => {
    try {
      const text = await file.text();
      const count = await qtEngine.loadDictionary(text);
      setDictSize(count);
      alert(`Đã nạp ${count} từ vào DB.`);
    } catch (e) { alert("Lỗi nạp từ điển."); }
  };

  // Reset Single Chapter
  const handleResetChapter = async (id: number) => {
    if (status === AppStatus.TRANSLATING) {
      alert("Vui lòng đợi quá trình chạy hiện tại kết thúc hoặc bấm 'Dừng Lại' trước khi sửa đổi.");
      return;
    }
    await db.chapters.update(id, {
      status: 'pending',
      errorMessage: undefined
    });
  };

  // --- BATCH PROCESSING CORE ---
  const startQueue = async () => {
    if (!chapters || chapters.length === 0) return;
    
    setStatus(AppStatus.TRANSLATING);
    stopSignal.current = false;
    setErrorMsg('');

    // Lọc ra các chương chưa xong hoặc bị lỗi để chạy
    const pendingChapters = chapters
      .filter(c => c.status === 'pending' || c.status === 'error')
      .sort((a, b) => (a.id || 0) - (b.id || 0));
    
    if (pendingChapters.length === 0) {
      alert("Tất cả các chương đã hoàn thành!");
      setStatus(AppStatus.IDLE);
      return;
    }

    let runningContext = contextMemory;

    for (let i = 0; i < pendingChapters.length; i++) {
      const chapter = pendingChapters[i];
      
      if (stopSignal.current) {
        setStatus(AppStatus.PAUSED);
        break;
      }

      try {
        await db.chapters.update(chapter.id!, { status: 'translating', errorMessage: undefined });

        let primingText = '';
        if (chapter.id && chapter.id > 1) {
           const prevId = chapter.id - 1;
           const prevChapter = chapters.find(c => c.id === prevId);
           if (prevChapter) {
             const sourceLen = prevChapter.sourceText.length;
             const startIdx = Math.max(0, sourceLen - 2000);
             primingText = prevChapter.sourceText.substring(startIdx);
           }
        }

        const qtResult = qtEngine.translate(chapter.sourceText);
        
        // --- GHI NHẬN REQUEST CHO RPM MONITOR ---
        requestTimestamps.current.push(Date.now());
        setRpm(requestTimestamps.current.length); // Update UI immediately
        // ----------------------------------------

        const response = await translateContent({
          chapterContent: chapter.sourceText,
          qtDraft: qtResult,
          contextMemory: runningContext,
          previousChunkText: primingText,
          model: selectedModel // Pass selected model
        });

        if (response.context_update) {
          runningContext = response.context_update;
          setContextMemory(runningContext);
          await db.settings.put({ id: 'default', contextMemory: runningContext });
        }

        await db.chapters.update(chapter.id!, {
          qtText: qtResult,
          aiText: response.translated_text,
          status: 'done',
          contextUsed: runningContext
        });

        // --- RATE LIMIT PROTECTION ---
        if (i < pendingChapters.length - 1 && !stopSignal.current) {
           // Nếu dùng Pro hoặc RPM đang cao (> 12), tự động tăng delay
           const currentRpm = requestTimestamps.current.length;
           let smartDelay = delayMs;
           
           // Nếu dùng dòng Pro, cần delay lâu hơn mặc định vì limit thấp hơn
           if (selectedModel.includes('pro') && smartDelay < 5000) {
             smartDelay = 5000; 
           }

           if (currentRpm >= 12) smartDelay = Math.max(smartDelay, 5000); 

           console.log(`RPM: ${currentRpm}. Waiting ${smartDelay}ms...`);
           await new Promise(resolve => setTimeout(resolve, smartDelay));
        }

      } catch (err: any) {
        console.error("Chapter Error:", err);
        const errMsg = err.message || 'Unknown API Error';
        await db.chapters.update(chapter.id!, { status: 'error', errorMessage: errMsg });
      }
    }
    
    if (!stopSignal.current) {
      const hasErrors = await db.chapters.where('status').equals('error').count() > 0;
      setStatus(hasErrors ? AppStatus.IDLE : AppStatus.SUCCESS);
      if (hasErrors) alert("Quá trình kết thúc nhưng có một số chương bị lỗi. Hãy bấm 'Thử lại các lỗi' hoặc 'Tiếp tục'.");
    }
  };

  const stopQueue = () => {
    stopSignal.current = true;
    setStatus(AppStatus.PAUSED);
  };

  const clearQueue = async () => {
    if (window.confirm("Bạn muốn xóa danh sách chương (Giữ lại Context)?")) {
      await db.chapters.clear();
      setStatus(AppStatus.IDLE);
    }
  };

  const handleHardReset = async () => {
    if (window.confirm("⚠️ BẠN MUỐN LÀM MỚI TOÀN BỘ ỨNG DỤNG?\n\nHành động này sẽ:\n- Xóa toàn bộ danh sách chương hiện tại.\n- Xóa bộ nhớ ngữ cảnh (Context Memory).\n- Đưa ứng dụng về trạng thái ban đầu (chưa upload).\n\n(Lưu ý: Từ điển Vietphrase sẽ được giữ lại)")) {
       setIsFileLoading(true);
       try {
          await db.chapters.clear();
          await db.settings.clear();
          
          setContextMemory('');
          setStatus(AppStatus.IDLE);
          setErrorMsg('');
          stopSignal.current = false;
          
       } catch (e: any) {
          console.error(e);
          alert("Lỗi khi reset: " + e.message);
       } finally {
          setIsFileLoading(false);
       }
    }
 };

  // --- RENDER ---
  const pendingCount = chapters?.filter(c => c.status === 'pending').length || 0;
  const errorCount = chapters?.filter(c => c.status === 'error').length || 0;

  // RPM Color Logic
  let rpmColor = "text-green-600 bg-green-50 border-green-100";
  if (rpm >= 10) rpmColor = "text-yellow-600 bg-yellow-50 border-yellow-100";
  if (rpm >= 14) rpmColor = "text-red-600 bg-red-50 border-red-100 animate-pulse";

  return (
    <div className="min-h-screen bg-gray-50 pb-20 font-sans relative">
      
      {/* --- FULL SCREEN LOADING OVERLAY --- */}
      {isFileLoading && (
        <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-50 flex flex-col items-center justify-center text-white transition-opacity duration-300">
           <div className="bg-white p-8 rounded-2xl shadow-2xl flex flex-col items-center animate-bounce-in max-w-sm text-center">
              <Loader2 size={48} className="text-primary-600 animate-spin mb-4" />
              <h2 className="text-xl font-bold text-gray-800 mb-2">Đang phân tích sách...</h2>
              <p className="text-gray-500 text-sm">
                Hệ thống đang giải nén và chia nhỏ file. 
                <br/>Quá trình này có thể mất vài giây đối với file lớn.
              </p>
           </div>
        </div>
      )}

      <header className="bg-white border-b border-gray-200 sticky top-0 z-20 shadow-sm backdrop-blur-md bg-white/90">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-gradient-to-br from-primary-500 to-primary-700 p-2 rounded-lg text-white">
              <Sparkles size={20} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">Translate AI</h1>
              <p className="text-xs text-primary-600 font-semibold">Batch Processing Mode</p>
            </div>
          </div>
          <div className="flex items-center gap-4 text-sm">
             {/* RPM GAUGE */}
             <div className={`flex items-center gap-1.5 px-3 py-1 rounded-full border ${rpmColor} transition-colors duration-300`} title="Requests Per Minute (Giới hạn: 15)">
                <Gauge size={14} />
                <span className="font-bold font-mono">{rpm}</span>
                <span className="text-xs opacity-80">/ 15 RPM</span>
             </div>

             <div className="hidden md:flex items-center gap-1.5 px-3 py-1 bg-gray-50 text-gray-600 rounded-full border border-gray-200">
                <Database size={14}/> 
                <span className="font-medium">{dictSize.toLocaleString()} words</span>
             </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
        
        {/* LEFT COLUMN: Controls & Settings */}
        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 space-y-4">
            <h2 className="font-bold text-gray-800 flex items-center gap-2">
              <FileType2 size={18}/> Nạp Dữ Liệu
            </h2>
            
            <InputArea
              label="Upload Ebook/Text"
              value=""
              onChange={() => {}}
              placeholder="Kéo thả file EPUB hoặc TXT vào đây..."
              height="h-20"
              onImport={handleFileImport}
              onImportCsv={handleCsvImport}
              accept=".epub,.txt,.md"
            />

            <InputArea
              label="Nạp Từ Điển (Vietphrase)"
              value=""
              onChange={() => {}}
              height="h-0 hidden"
              onLoadDict={handleLoadDict}
              icon={<Database size={14}/>}
            />

            <hr className="border-gray-100"/>

            <InputArea
              label="Context Memory (Auto-Update)"
              icon={<History size={16} className="text-blue-500" />}
              value={contextMemory}
              onChange={setContextMemory}
              placeholder="Ghi nhớ về nhân vật..."
              height="h-40"
            />
          </div>

          <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100 space-y-4">
             <h2 className="font-bold text-gray-800 flex items-center gap-2">
               <Settings size={18}/> Cấu Hình Chạy
             </h2>

             {/* MODEL SELECTION */}
             <div>
               <label className="flex items-center gap-2 text-sm font-medium text-gray-600 mb-1">
                  <Cpu size={14} /> Model AI
               </label>
               <select 
                 value={selectedModel}
                 onChange={(e) => setSelectedModel(e.target.value)}
                 className="w-full p-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary-500 transition-all cursor-pointer hover:bg-white"
               >
                 <option value="gemini-2.0-flash-exp">✨ Gemini 2.0 Flash (Khuyên dùng: Nhanh & Mượt)</option>
                 <option value="gemini-3-flash-preview">⚡ Gemini 3 Flash (Tốc độ cao)</option>
                 <option value="gemini-3-pro-preview">🧠 Gemini 3 Pro (Văn phong tốt nhất - Chậm)</option>
               </select>
               <p className="text-xs text-gray-400 mt-1">
                 "Pro" viết hay hơn nhưng cần chỉnh Delay cao hơn.
               </p>
             </div>
             
             {/* DELAY SLIDER */}
             <div>
               <label className="flex justify-between text-sm font-medium text-gray-600 mb-1">
                  <span>Tốc độ (Delay giữa các chương)</span>
                  <span className="text-primary-600">{delayMs / 1000}s</span>
               </label>
               <input 
                 type="range" 
                 min="0" 
                 max="10000" 
                 step="500" 
                 value={delayMs} 
                 onChange={(e) => setDelayMs(Number(e.target.value))}
                 className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-primary-600"
               />
               <p className="text-xs text-gray-400 mt-1">
                 Mẹo: Nếu dùng Pro, nên để 4-6s.
               </p>
             </div>

             <div className="grid grid-cols-2 gap-3">
               {status === AppStatus.TRANSLATING ? (
                 <button onClick={stopQueue} className="col-span-2 flex items-center justify-center gap-2 bg-yellow-500 hover:bg-yellow-600 text-white py-3 rounded-xl font-bold shadow-md transition-all active:scale-95">
                   <Square size={18} fill="currentColor"/> Dừng Lại
                 </button>
               ) : (
                 <>
                    {/* Nút Bắt Đầu / Tiếp Tục */}
                   <button 
                      onClick={startQueue} 
                      disabled={!chapters?.length || (pendingCount === 0 && errorCount === 0)}
                      className={`flex items-center justify-center gap-2 py-3 rounded-xl font-bold shadow-md transition-all active:scale-95 text-white
                        ${errorCount > 0 
                          ? 'bg-orange-500 hover:bg-orange-600 col-span-2' 
                          : 'bg-primary-600 hover:bg-primary-700 col-span-1'}
                        disabled:opacity-50 disabled:cursor-not-allowed`}
                   >
                     {errorCount > 0 ? (
                       <><RefreshCw size={18}/> Thử Lại {errorCount} Chương Lỗi</>
                     ) : (
                       <><Play size={18} fill="currentColor"/> Bắt Đầu</>
                     )}
                   </button>

                   {errorCount === 0 && (
                     <button onClick={exportToExcel} className="flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white py-3 rounded-xl font-bold shadow-md transition-all active:scale-95">
                       <FileSpreadsheet size={18}/> Xuất Excel
                     </button>
                   )}
                 </>
               )}
             </div>
             
             {errorCount > 0 && status !== AppStatus.TRANSLATING && (
                <button onClick={exportToExcel} className="w-full flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white py-2 rounded-xl font-bold text-sm shadow-sm transition-all">
                  <FileSpreadsheet size={16}/> Vẫn Xuất Excel (Bỏ qua lỗi)
                </button>
             )}

             <div className="pt-4 border-t border-gray-100 flex flex-col gap-2">
                <button onClick={clearQueue} className="w-full flex items-center justify-center gap-2 border border-gray-200 text-gray-500 hover:bg-red-50 hover:text-red-600 py-2 rounded-xl text-sm font-medium transition-colors">
                  <Trash2 size={14}/> Xóa Danh Sách
                </button>

                <button onClick={handleHardReset} className="w-full flex items-center justify-center gap-2 bg-white border border-red-200 text-red-600 hover:bg-red-50 py-2 rounded-xl text-sm font-bold transition-colors">
                  <Eraser size={14}/> Làm Mới (Reset App)
                </button>
             </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Queue Table */}
        <div className="lg:col-span-8 space-y-4">
          {errorMsg && (
             <div className="bg-red-50 text-red-700 p-3 rounded-lg border border-red-100 flex items-center gap-2 text-sm animate-pulse">
               <AlertCircle size={16}/> {errorMsg}
             </div>
          )}

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden min-h-[500px] flex flex-col">
            <div className="px-6 py-4 border-b border-gray-100 bg-gray-50 flex justify-between items-center">
              <h3 className="font-bold text-gray-700">Danh Sách Chương ({chapters?.length || 0})</h3>
              <div className="flex gap-2">
                 <span className="text-xs bg-green-50 text-green-700 border border-green-100 px-2 py-1 rounded">
                    Xong: {chapters?.filter(c => c.status === 'done').length || 0}
                 </span>
                 <span className="text-xs bg-red-50 text-red-700 border border-red-100 px-2 py-1 rounded">
                    Lỗi: {errorCount}
                 </span>
              </div>
            </div>
            
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50 text-gray-500 font-medium border-b border-gray-100">
                  <tr>
                    <th className="px-6 py-3 w-16">#</th>
                    <th className="px-6 py-3">Tên Chương</th>
                    <th className="px-6 py-3 w-40">Trạng Thái</th>
                    <th className="px-6 py-3 w-24">Độ Dài</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {chapters?.map((ch, idx) => (
                    <tr key={ch.id} className={ch.status === 'translating' ? 'bg-blue-50/50' : 'hover:bg-gray-50'}>
                      <td className="px-6 py-3 text-gray-400">{idx + 1}</td>
                      <td className="px-6 py-3 font-medium text-gray-800">
                        <div className="line-clamp-1">{ch.title}</div>
                        {ch.errorMessage && (
                          <div className="text-xs text-red-500 mt-1 font-mono bg-red-50 p-1 rounded w-fit">
                             {ch.errorMessage.includes('429') ? 'Lỗi Quota (429) - Hãy tăng Delay' : ch.errorMessage}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-3">
                         <div className="flex items-center gap-2">
                            {ch.status === 'pending' && <span className="px-2 py-1 bg-gray-100 text-gray-500 rounded-full text-xs">Chờ dịch</span>}
                            {ch.status === 'translating' && <span className="px-2 py-1 bg-blue-100 text-blue-700 rounded-full text-xs flex items-center gap-1 w-fit"><Loader2 size={10} className="animate-spin"/> Đang xử lý</span>}
                            {ch.status === 'done' && <span className="px-2 py-1 bg-green-100 text-green-700 rounded-full text-xs">Hoàn thành</span>}
                            {ch.status === 'error' && <span className="px-2 py-1 bg-red-100 text-red-700 rounded-full text-xs font-bold">Lỗi</span>}
                            
                            {/* Individual Reset Button */}
                            {(ch.status === 'error' || ch.status === 'done') && status !== AppStatus.TRANSLATING && (
                               <button 
                                 onClick={() => handleResetChapter(ch.id!)}
                                 className="p-1 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
                                 title={ch.status === 'error' ? "Thử lại chương này" : "Dịch lại chương này"}
                               >
                                 <RotateCcw size={14} />
                               </button>
                            )}
                         </div>
                      </td>
                      <td className="px-6 py-3 text-gray-400 font-mono text-xs">
                         {ch.sourceText.length.toLocaleString()} chars
                      </td>
                    </tr>
                  ))}
                  {(!chapters || chapters.length === 0) && (
                    <tr>
                      <td colSpan={4} className="px-6 py-12 text-center text-gray-400 italic">
                        Chưa có dữ liệu. Hãy tải file lên.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

      </main>
    </div>
  );
};

export default App;