# 0005 - Tiền là số nguyên VND, ngày theo giờ VN, hạn mức lưu theo phiên bản tháng, số dư tính khi đọc

- Trạng thái: Đề xuất
- Ngày: 2026-12-17

## Bối cảnh
Niềm tin vào con số là yêu cầu số 1: Telegram, web và hạn mức phải ra cùng kết quả (AC-INV-*). Người dùng nghĩ theo ngày giờ Việt Nam, còn Worker và cron chạy theo UTC. Hạn mức "áp cho mọi tháng đến khi đổi/xoá" (OQ-9) nhưng báo cáo tháng cũ phải dùng hạn mức của tháng đó.

## Quyết định
- Tiền: `INTEGER` VND ở mọi bảng và mọi JSON; không có số thực cho tiền. Phần trăm, tốc độ chỉ tính lúc hiển thị; dự phóng làm tròn xuống tới đồng.
- Thời điểm: `INTEGER` epoch ms UTC (`created_at`, `change_log.at`...). Ngày nghiệp vụ: `TEXT 'YYYY-MM-DD'` theo Asia/Ho_Chi_Minh (`txn_date`, `due_date`, `as_of_date`); tháng `TEXT 'YYYY-MM'`. Chuyển UTC → ngày VN ở đúng một hàm (`src/lib/vn-time.ts`); "hôm nay" luôn lấy từ `now` truyền vào.
- Bảng `txn` (vì `transaction` là từ khoá SQL) là "bảng transaction" trong BRD và AC.
- Hạn mức: bảng `budget` chỉ thêm dòng. Hạn mức của phạm vi S (`tong` hoặc mã danh mục) cho tháng M là dòng mới nhất có `effective_month ≤ M`; `amount NULL` là đã xoá từ tháng đó. Đặt/sửa/xoá trong tháng hiện tại tạo dòng `effective_month` = tháng hiện tại.
- Số dư quỹ không lưu: đầu kỳ (`opening_balance`, một dòng `current`) + Σ thu − Σ chi trên giao dịch chưa xoá có `as_of_date ≤ txn_date ≤ D`.
- Chi cố định = `txn.fixed_occurrence_id IS NOT NULL`; hạn mức và cảnh báo chỉ tính chi linh hoạt.
- Mọi tổng hợp (Telegram, web, hạn mức) đi qua một module truy vấn chung `src/features/report/queries.ts` để các con số không lệch nhau.
- Danh mục, từ khoá, bí danh seed bằng migration (`0003`); bí danh gắn với vai trò `chong`/`vo`, không gắn user_id thật.

## Hệ quả
- So khớp không dấu cần cột `note_fold` / `name_fold` do app ghi (SQLite không có unaccent).
- Golden dataset phải có giao dịch ở biên 16:59/17:00 UTC (AC-INV-10).
- `change_log.at` là epoch ms (theo quy ước D1); AC-LICHSU ghi "UTC ISO 8601" - test đọc giá trị số, hiển thị đổi sang giờ VN.

## Phương án đã loại
- Lưu `txn_date` dạng thời điểm UTC: mọi truy vấn theo ngày phải đổi múi giờ, dễ lệch ở biên ngày.
- Một dòng hạn mức hiện hành duy nhất: báo cáo tháng cũ sẽ dùng sai hạn mức sau khi đổi.
- Lưu số dư rời và cập nhật theo giao dịch: dễ lệch khi sửa/xoá/hoàn tác.
