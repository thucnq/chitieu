# Tiêu chí nghiệm thu - Hướng dẫn hạ tầng copy-paste (HATANG)

> Người đọc: backend engineer chưa có kinh nghiệm DevOps. Mọi bước là lệnh copy-paste hoặc thao tác giao diện có đường dẫn cụ thể.
> Kiểm chứng: script kiểm tra tài liệu và cấu hình trong CI (tìm tiêu đề bắt buộc, đọc `wrangler.jsonc`, `.dk/stack.toml`), cộng `dk-check`.

### AC-HATANG-01: docs/dev/setup.md đủ các bước
- **Cho** `docs/dev/setup.md`
- **Khi** chạy script kiểm tra tài liệu
- **Thì** có đủ các mục: tạo 2 bot qua @BotFather (staging, production); tắt Privacy Mode; thêm bot vào nhóm và lấy chat_id, user_id; tạo D1 staging/production; tạo R2 bucket sao lưu; bật Workers AI; đặt wrangler secrets theo từng env; đặt GitHub Secrets cho Actions; cấu hình Cloudflare Access (2 email, loại trừ `/api/telegram`); gắn custom domain; đăng ký webhook với `secret_token` và `allowed_updates=["message","callback_query"]`; chạy cục bộ; mỗi mục có ít nhất 1 khối lệnh hoặc đường dẫn giao diện
- Ưu tiên: Bắt buộc

### AC-HATANG-02: docs/runbook.md đủ các tình huống
- **Cho** `docs/runbook.md`
- **Khi** chạy script kiểm tra tài liệu
- **Thì** có các mục: deploy production (thao tác người), rollback, áp migration production, khôi phục sao lưu R2 vào staging, D1 Time Travel, xoay secret webhook/HMAC, đăng ký lại webhook, xử lý khi bot im lặng (kiểm `getWebhookInfo`), xử lý khi vượt free tier
- Ưu tiên: Bắt buộc

### AC-HATANG-03: Cấu hình cron và binding
- **Cho** `worker/wrangler.jsonc`
- **Khi** script đọc cấu hình
- **Thì** cả env mặc định và `staging` có đúng 1 cron `0 * * * *` (cập nhật 2026-12-17: gói Workers Free chỉ cho 5 Cron Trigger mỗi tài khoản), dòng cron có chú thích giờ VN và bảng rẽ nhánh (03:00 sao lưu, 07:00 chi cố định, 21:00 tốc độ chi, 08:00 ngày 1 tổng kết); có binding `DB`, `BACKUP` (R2), `AI`; không có giá trị secret trong file
- Ưu tiên: Bắt buộc

### AC-HATANG-04: Bỏ component pipeline Python
- **Cho** repo sau khi hoàn tất
- **Khi** chạy `dk-check.sh quick`
- **Thì** `.dk/stack.toml` không còn component `pipeline`; thư mục `pipeline/` và bước pytest/ruff trong CI đã bị gỡ; `dk-check` PASS
- Ưu tiên: Bắt buộc

### AC-HATANG-05: Không có bí mật trong repo
- **Cho** toàn bộ lịch sử git
- **Khi** CI chạy gitleaks
- **Thì** không có phát hiện; tài liệu chỉ ghi TÊN biến (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `REPORT_HMAC_KEY`, `GROUP_CHAT_ID`, `MEMBER_IDS`, `MEMBER_NAMES`), không ghi giá trị
- Ưu tiên: Bắt buộc
