# Tiêu chí nghiệm thu - Phân tích câu, tầng 1 rule-based (PARSER)

> Hàm thuần `parse(text, ctx)` trong worker: `ctx` gồm `now` (thời điểm, truyền vào), `senderId`, bí danh và từ khoá danh mục (đọc từ D1 bên ngoài hàm). Không đọc đồng hồ, không gọi mạng.
> Kết quả: danh sách khoản `{amount, kind, spenderId, date, categoryId, note, confidence: {amount, kind, spender, date, category}}`, confidence trong [0, 1].
> Kiểm chứng: test bảng (table-driven) trên bộ câu mẫu tự soạn `worker/test/fixtures/parser-cases.json` (không dùng tin nhắn thật có số liệu thật).

### AC-PARSER-01: Số tiền
- **Cho** các câu chứa số tiền
- **Khi** gọi `parse`
- **Thì** ra đúng `amount`: "50k"=50000; "50 nghìn"/"50 ngàn"=50000; "1tr2"=1200000; "1tr250"=1250000; "1,5 triệu"=1500000; "1.5tr"=1500000; "200.000"=200000; "200,000"=200000; "2 lít"=2000000; "2 củ"=2000000; "500 cành"=500000; "1 triệu rưỡi"=1500000; viết không dấu ("50 nghin", "2 cu") cho cùng kết quả; confidence amount ≥ 0.9 với các dạng trên
- Ưu tiên: Bắt buộc

### AC-PARSER-02: Số không có đơn vị
- **Cho** câu "rau 30" và "điện 850000"
- **Khi** gọi `parse`
- **Thì** "30" hiểu là 30000 (số < 1000 không đơn vị nhân 1000, mặc định OQ-18) với confidence amount < 0.6; "850000" là 850000 với confidence ≥ 0.9
- Ưu tiên: Bắt buộc

### AC-PARSER-03: Không có hoặc sai số tiền
- **Cho** câu "mua rau", "rau k", "rau 0k"
- **Khi** gọi `parse`
- **Thì** `amount` = null (hoặc 0 với "0k" bị đánh dấu không hợp lệ) và confidence amount = 0; hàm không ném lỗi
- Ưu tiên: Bắt buộc

### AC-PARSER-04: Loại thu/chi
- **Cho** câu có từ "lương", "thưởng", "nhận", "được trả", "thu" (có dấu hoặc không dấu, hoa thường bất kỳ)
- **Khi** gọi `parse`
- **Thì** kind = thu; mọi câu khác kind = chi (mặc định); câu "trả lương osin 5tr" là chi (từ "trả" đứng trước "lương" làm chi thắng, mặc định OQ-19)
- Ưu tiên: Bắt buộc

### AC-PARSER-05: Người chi theo bí danh
- **Cho** bí danh Chồng = {chồng, anh, ck, bố}, Vợ = {vợ, em, vk, mẹ}; người gửi là Vợ
- **Khi** parse "ck đổ xăng 200k", "CHONG an sang 40k", "đi chợ 100k"
- **Thì** spender lần lượt Chồng, Chồng, Vợ (mặc định = người gửi, confidence spender < 0.6); bí danh chỉ khớp nguyên từ ("em" không khớp trong "kem")
- Ưu tiên: Bắt buộc

### AC-PARSER-06: Ngày
- **Cho** `now` = thứ Tư 16/12/2026 10:00 giờ VN (03:00 UTC)
- **Khi** parse các câu có "hôm nay", "hôm qua", "hôm kia", "tối qua", "thứ 2 tuần trước", "15/12", không có từ chỉ ngày
- **Thì** date lần lượt 2026-12-16, 2026-12-15, 2026-12-14, 2026-12-15, 2026-12-07, 2026-12-15, 2026-12-16; "20/12" (tương lai trong năm) hiểu là 20/12/2025 (mặc định OQ-20); `now` = 16/12 23:30 giờ VN (16:30 UTC) thì "hôm nay" vẫn là 2026-12-16
- Ưu tiên: Bắt buộc

### AC-PARSER-07: Danh mục theo từ khoá
- **Cho** từ khoá danh mục từ DANHMUC (vd "rau", "thịt" → Đi chợ; "xăng" → Xăng xe; "thuốc" → Y tế)
- **Khi** parse "Rau 30k", "do xang 200k", "mua thuoc 50k", "linh tinh 20k"
- **Thì** danh mục Đi chợ, Xăng xe, Y tế với confidence ≥ 0.8; "linh tinh" không khớp → "Khác" với confidence category < 0.5
- Ưu tiên: Bắt buộc

### AC-PARSER-08: Nhiều khoản
- **Cho** câu "rau 30k, thịt 120k, ck xăng 80k" (dấu phẩy), "rau 30k và thịt 120k", nhiều dòng
- **Khi** gọi `parse`
- **Thì** ra đúng số khoản (3, 2, số dòng); người chi, danh mục, ngày tính riêng từng khoản ("ck" chỉ áp cho khoản "xăng"); số "1.200.000" hay "1,5 triệu" không bị tách nhầm tại dấu chấm/phẩy
- Ưu tiên: Bắt buộc

### AC-PARSER-09: Ghi chú
- **Cho** câu "ck đổ xăng 200k hôm qua"
- **Khi** gọi `parse`
- **Thì** note = "đổ xăng" (phần chữ còn lại sau khi bỏ số tiền, bí danh, từ chỉ ngày, giữ nguyên dấu tiếng Việt như người dùng gõ)
- Ưu tiên: Bắt buộc

### AC-PARSER-10: Hàm thuần, kết quả xác định
- **Cho** cùng `text` và cùng `ctx`
- **Khi** gọi `parse` 100 lần, đặt đồng hồ hệ thống (fake timers) ở các thời điểm khác nhau và chặn `fetch` ném lỗi
- **Thì** 100 kết quả giống hệt nhau; không có lời gọi `fetch`
- Ưu tiên: Bắt buộc

### AC-PARSER-11: Bộ test ≥ 60 câu
- **Cho** `worker/test/fixtures/parser-cases.json` có ≥ 60 câu tự soạn, gồm câu mơ hồ, nhiều khoản, viết tắt, không dấu, thu nhập, có ngày, mỗi câu có kết quả mong đợi
- **Khi** chạy test parser
- **Thì** 100% câu khớp kết quả mong đợi ở mọi trường đã ghi (câu mơ hồ được ghi kỳ vọng confidence thấp chứ không phải giá trị đúng); bộ có ≥ 10 câu không dấu, ≥ 8 câu nhiều khoản, ≥ 8 câu mơ hồ
- Ưu tiên: Bắt buộc
