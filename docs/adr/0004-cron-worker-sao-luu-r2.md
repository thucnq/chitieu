# 0004 - Việc định kỳ bằng Cron Triggers của Worker, sao lưu sang R2, bỏ pipeline Python

- Trạng thái: Đề xuất
- Ngày: 2026-12-17
- Thay một phần: 0001 (mục "Việc theo lô viết bằng Python, chạy trên GitHub Actions")

## Bối cảnh
Có 4 việc định kỳ nhẹ: gửi nháp chi cố định, cảnh báo tốc độ chi, tổng kết tháng, sao lưu. Tất cả chỉ đọc/ghi D1 và gọi Telegram. Golden path đề xuất pipeline Python trên GitHub Actions; dự án không có crawl hay xử lý nặng. D1 có Time Travel 30 ngày nhưng gia đình muốn bản sao lưu xuất được, giữ lâu hơn.

## Quyết định
- Dùng Cron Triggers của chính Worker, khai báo UTC trong `wrangler.jsonc` cho cả production và staging: `0 20 * * *` sao lưu (03:00 VN), `0 0 * * *` chi cố định + dọn dẹp (07:00 VN), `0 14 * * *` tốc độ chi (21:00 VN), `0 1 1 * *` tổng kết (08:00 VN ngày 1). `scheduled()` rẽ nhánh theo `event.cron`.
- Mỗi job idempotent: chi cố định nhờ `UNIQUE (template_id, month)`; tin tốc độ và tổng kết nhờ `cron_run (job, run_key)`; sao lưu ghi đè cùng khoá.
- Thêm R2 bucket riêng tư (binding `BACKUP`, free tier 10 GB): `backup/<ngày VN>/<bảng>.ndjson`, đọc D1 theo trang ≤ 1.000 dòng, xoá thư mục ngoài 90 ngày. Khôi phục bằng `tools/restore-backup.*` vào D1 staging; production là thao tác người (runbook).
- Bỏ component `pipeline` (Python) khỏi `.dk/stack.toml`, CI và repo (HATANG-04).

## Hệ quả
- Một nơi deploy, một nơi log; cron chạy cùng code và schema với webhook.
- Rủi ro: giới hạn CPU 10 ms/lần gọi của gói Workers free áp cả cho cron; sao lưu tuần tự hoá JSON nhiều nghìn dòng có thể vượt. Đo CPU time của cron sao lưu trên staging với 25k dòng trong `/dk:ship`; nếu vượt thì chia sao lưu theo bảng qua nhiều lần chạy, không nâng gói khi chưa có ADR mới.
- Cron Cloudflare có thể chạy trễ vài phút hoặc chạy lại: mọi job phải chịu được việc đó (AC-INV-07).

## Phương án đã loại
- GitHub Actions cron + Python: thêm ngôn ngữ, thêm secret Cloudflare API trong GitHub, cron Actions trễ tới hàng chục phút.
- Chỉ dựa vào D1 Time Travel: giới hạn 30 ngày và không xuất ra ngoài được.
