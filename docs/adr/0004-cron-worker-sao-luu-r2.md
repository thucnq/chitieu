# 0004 - Việc định kỳ bằng Cron Triggers của Worker, sao lưu sang R2, bỏ pipeline Python

- Trạng thái: Đề xuất
- Ngày: 2026-12-17
- Thay một phần: 0001 (mục "Việc theo lô viết bằng Python, chạy trên GitHub Actions")

## Bối cảnh
Có 4 việc định kỳ nhẹ: gửi nháp chi cố định, cảnh báo tốc độ chi, tổng kết tháng, sao lưu. Tất cả chỉ đọc/ghi D1 và gọi Telegram. Golden path đề xuất pipeline Python trên GitHub Actions; dự án không có crawl hay xử lý nặng. D1 có Time Travel 30 ngày nhưng gia đình muốn bản sao lưu xuất được, giữ lâu hơn.

## Quyết định
- Dùng Cron Triggers của chính Worker (cập nhật 2026-12-17): mỗi env (production, staging) đúng 1 trigger `0 * * * *` trong `wrangler.jsonc`, vì gói Workers Free chỉ cho 5 Cron Trigger trên cả tài khoản (4 cron × 2 env = 8 sẽ không deploy được). `scheduled()` đổi `event.scheduledTime` sang giờ VN rồi chạy job đến giờ: 03:00 sao lưu, 07:00 chi cố định + dọn dẹp, 21:00 tốc độ chi, 08:00 ngày 1 tổng kết; giờ khác thoát ngay.
- Mỗi job idempotent: chi cố định nhờ `UNIQUE (template_id, month)`; tin tốc độ và tổng kết nhờ `cron_run (job, run_key)`; sao lưu ghi đè cùng khoá.
- Thêm R2 bucket riêng tư (binding `BACKUP`, free tier 10 GB): `backup/<ngày VN>/<bảng>.ndjson`, đọc D1 theo trang ≤ 1.000 dòng, xoá thư mục ngoài 90 ngày. Khôi phục bằng `tools/restore-backup.*` vào D1 staging; production là thao tác người (runbook).
- Bỏ component `pipeline` (Python) khỏi `.dk/stack.toml`, CI và repo (HATANG-04).

## Hệ quả
- Một nơi deploy, một nơi log; cron chạy cùng code và schema với webhook.
- Rủi ro: giới hạn CPU 10 ms/lần gọi của gói Workers free áp cả cho cron; sao lưu tuần tự hoá JSON nhiều nghìn dòng có thể vượt. Đo CPU time của cron sao lưu trên staging với 25k dòng trong `/dk:ship`; nếu vượt thì chia sao lưu theo bảng qua nhiều lần chạy, không nâng gói khi chưa có ADR mới.
- Cron Cloudflare có thể chạy trễ vài phút hoặc chạy lại: mọi job phải chịu được việc đó (AC-INV-07).
- Cron mỗi giờ tốn 24 lần gọi/ngày mỗi env (không đáng kể so với 100.000 request/ngày) và để lại chỗ chia sao lưu qua nhiều giờ nếu vượt 10 ms CPU; tài khoản còn 3 slot cron cho dự án khác.

## Phương án đã loại
- GitHub Actions cron + Python: thêm ngôn ngữ, thêm secret Cloudflare API trong GitHub, cron Actions trễ tới hàng chục phút.
- Chỉ dựa vào D1 Time Travel: giới hạn 30 ngày và không xuất ra ngoài được.
- 4 cron riêng cho mỗi env: 8 Cron Trigger, vượt giới hạn 5 của gói free. 4 cron chỉ ở production: staging không kiểm được cron thật.
