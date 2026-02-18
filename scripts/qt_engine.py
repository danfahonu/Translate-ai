# qt_engine.py
# Module xử lý dịch thuật Quick Trans (Trung -> Việt)
# Tác giả: Senior Python Developer
# Dành cho: Sinh viên MIS & Tích hợp hệ thống

import os
import time

class QTEngine:
    def __init__(self):
        # Sử dụng Dictionary thay vì Trie để tối ưu hóa tốc độ tra cứu (O(1) lookup)
        # Trong Python, dict được implement bằng Hash Table cực nhanh.
        self.dictionary = {}
        self.max_len = 0 # Độ dài lớn nhất của một từ trong từ điển

    def load_dict(self, file_paths):
        """
        Load dữ liệu từ các file từ điển (Vietphrase.txt, Names.txt).
        File format: TiếngTrung=TiếngViệt
        """
        print("Đang tải từ điển...")
        start_time = time.time()
        
        for path in file_paths:
            if not os.path.exists(path):
                print(f"Warning: Không tìm thấy file {path}")
                continue
                
            with open(path, 'r', encoding='utf-8') as f:
                for line in f:
                    line = line.strip()
                    if '=' not in line:
                        continue
                    
                    # Tách Trung và Việt
                    key, value = line.split('=', 1)
                    
                    # Cập nhật độ dài từ lớn nhất để dùng cho thuật toán Max Match
                    if len(key) > self.max_len:
                        self.max_len = len(key)
                        
                    # Lưu vào dict. Nếu từ đã tồn tại, dòng sau sẽ ghi đè (ưu tiên Names.txt load sau)
                    self.dictionary[key] = value
        
        end_time = time.time()
        print(f"Đã tải {len(self.dictionary)} từ trong {end_time - start_time:.4f}s")

    def translate_qt(self, source_text):
        """
        Thuật toán Forward Maximum Matching (Max Match)
        1. Bắt đầu từ vị trí hiện tại của chuỗi.
        2. Thử khớp đoạn văn bản dài nhất có thể (max_len) với từ điển.
        3. Nếu tìm thấy -> Dịch -> Nhảy qua đoạn đó.
        4. Nếu không thấy -> Giảm độ dài đoạn văn bản và thử lại.
        5. Nếu giảm về 1 mà vẫn không thấy -> Giữ nguyên ký tự gốc -> Nhảy 1 bước.
        """
        if not source_text:
            return ""

        result = []
        n = len(source_text)
        i = 0

        while i < n:
            matched = False
            
            # Thử khớp từ độ dài lớn nhất (hoặc độ dài còn lại của chuỗi) giảm dần về 1
            # min(n - i, self.max_len) đảm bảo không index out of range
            current_max_window = min(n - i, self.max_len)
            
            for length in range(current_max_window, 0, -1):
                sub_string = source_text[i : i + length]
                
                # Kiểm tra trong từ điển (O(1))
                if sub_string in self.dictionary:
                    result.append(self.dictionary[sub_string])
                    i += length # Nhảy cóc qua cụm từ đã dịch
                    matched = True
                    break
            
            # Nếu không tìm thấy từ nào trong từ điển (length giảm về 1 mà vẫn không khớp)
            if not matched:
                # Giữ nguyên ký tự gốc (hoặc có thể để trong ngoặc [Char])
                result.append(source_text[i])
                i += 1
                
        # Nối lại thành chuỗi kết quả, giữ nguyên format cơ bản
        return "".join(result)

# --- Phần Code dùng để Test hoặc chạy độc lập ---
if __name__ == "__main__":
    # Giả lập data để test nếu không có file thực tế
    # Sinh viên có thể tạo file dummy_dict.txt để test
    engine = QTEngine()
    
    # Mock data cho dictionary (Thay thế bằng việc load file thật)
    engine.dictionary = {
        "hello": "xin chào",
        "world": "thế giới",
        "姑娘": "cô nương",
        "漂亮": "xinh đẹp",
        "走": "đi"
    }
    engine.max_len = 2

    # Text tiếng Trung giả lập
    text = "姑娘漂亮走" 
    
    start = time.time()
    translated = engine.translate_qt(text)
    end = time.time()
    
    print(f"Original: {text}")
    print(f"Translated: {translated}")
    print(f"Time: {end - start:.6f}s")
