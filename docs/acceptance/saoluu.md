# Tiêu chí nghiệm thu - Sao lưu sang R2 (SAOLUU)

> Job 03:00 giờ VN = lần chạy 20:00 UTC của cron `0 * * * *` (ngày VN = ngày UTC + 1). Binding R2 `BACKUP`, khoá `backup/YYYY-MM-DD/<bảng>.ndjson` theo ngày VN.
> Kiểm chứng: test worker gọi `scheduled()` với R2 và D1 cục bộ của Miniflare, `now` cố định.

### AC-SAOLUU-01: Sao lưu mọi bảng
- **Cho** D1 có dữ liệu golden ở mọi bảng nghiệp vụ
- **Khi** `scheduled()` cron `0 * * * *` chạy lúc 20:00 UTC 15/12/2026
- **Thì** R2 có đúng 1 object `backup/2026-12-16/<bảng>.ndjson` cho mỗi bảng trong D1 (trừ bảng nội bộ `d1_migrations`, `_cf_*`); số dòng của mỗi file = `SELECT COUNT(*)` của bảng; mỗi dòng là 1 object JSON đủ cột
- Ưu tiên: Bắt buộc

### AC-SAOLUU-02: Bảng rỗng và bảng lớn
- **Cho** 1 bảng rỗng và 1 bảng 25.000 dòng
- **Khi** cron sao lưu chạy
- **Thì** bảng rỗng có file 0 byte; bảng lớn có đủ 25.000 dòng (đọc theo trang, mỗi trang ≤ 1.000 dòng)
- Ưu tiên: Bắt buộc

### AC-SAOLUU-03: Giữ 90 ngày
- **Cho** R2 có thư mục `backup/` của các ngày 2026-09-16, 2026-09-17, 2026-09-18 và 2026-12-15
- **Khi** cron chạy cho ngày 2026-12-16
- **Thì** thư mục 2026-09-16 và 2026-09-17 (nằm ngoài 90 ngày gần nhất 18/09 - 16/12) bị xoá; 2026-09-18 và 2026-12-15 còn
- Ưu tiên: Bắt buộc

### AC-SAOLUU-04: Chạy lại cùng ngày
- **Cho** sao lưu ngày 2026-12-16 đã chạy
- **Khi** cron chạy lại cùng ngày sau khi thêm 1 giao dịch
- **Thì** các object cùng khoá được ghi đè (không có object mới với khoá khác), file giao dịch có thêm 1 dòng
- Ưu tiên: Bắt buộc

### AC-SAOLUU-05: Lỗi sao lưu được báo
- **Cho** R2 `put` ném lỗi
- **Khi** cron sao lưu chạy
- **Thì** gửi 1 tin vào nhóm "⚠️ Sao lưu 16/12/2026 thất bại, xem runbook" (không kèm dữ liệu); log có mã lỗi, không có nội dung dòng dữ liệu
- Ưu tiên: Bắt buộc

### AC-SAOLUU-06: Khôi phục được (round-trip)
- **Cho** bộ file NDJSON do AC-SAOLUU-01 tạo
- **Khi** chạy công cụ khôi phục trong repo (`tools/restore-backup.*`) vào một D1 cục bộ rỗng đã áp migration
- **Thì** mọi bảng có số dòng và nội dung giống hệt D1 gốc (so sánh từng dòng theo khoá chính)
- Ưu tiên: Bắt buộc

### AC-SAOLUU-07: Runbook khôi phục
- **Cho** `docs/runbook.md`
- **Khi** chạy kiểm tra tài liệu (script tìm tiêu đề)
- **Thì** có mục "Khôi phục từ sao lưu R2 vào D1 staging" và "Khôi phục bằng D1 Time Travel" với lệnh copy-paste, mọi lệnh ghi đều có `--env staging` hoặc ghi rõ là thao tác người cho production
- Ưu tiên: Bắt buộc
