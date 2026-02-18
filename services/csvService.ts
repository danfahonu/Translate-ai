import { db } from '../db';

export const exportToExcel = async () => {
  const chapters = await db.chapters.orderBy('index').toArray();

  if (chapters.length === 0) {
    alert("Chưa có dữ liệu chương nào để xuất!");
    return;
  }

  // 1. Add BOM (Byte Order Mark) for Excel to recognize UTF-8
  const BOM = "\uFEFF"; 
  
  // 2. CSV Header
  let csvContent = BOM + "ID,Title,Part,Source Text (Chinese),QuickTrans (Draft),AI Result (Vietnamese)\n";

  // 3. Rows
  chapters.forEach(ch => {
    // Escape quotes in CSV by doubling them (" -> "") and wrapping in quotes
    const escape = (text: string) => `"${(text || '').replace(/"/g, '""')}"`;

    const row = [
      ch.index + 1,
      escape(ch.title),
      ch.part,
      escape(ch.sourceText),
      escape(ch.qtText),
      escape(ch.aiText)
    ].join(",");

    csvContent += row + "\n";
  });

  // 4. Create Download Link
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", `TranslateAI_Export_${new Date().toISOString().slice(0,10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};