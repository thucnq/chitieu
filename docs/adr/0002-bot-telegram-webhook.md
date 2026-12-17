# 0002 - Bot Telegram qua webhook, idempotent, chỉ lưu khi bấm xác nhận

- Trạng thái: Đề xuất
- Ngày: 2026-12-17

## Bối cảnh
Giao diện chính là một nhóm chat Telegram của 2 thành viên. Yêu cầu: ghi 1 khoản trong ≤ 5 giây, không bao giờ tự lưu khi chưa xác nhận, Telegram có thể gửi lại cùng một update, 2 người có thể bấm cùng một nút cùng lúc. Golden path không có đăng nhập; ở đây danh tính là Telegram user_id.

## Quyết định
- Webhook `POST /api/telegram` (không dùng long polling: Worker không chạy liên tục). Xác thực bằng header `X-Telegram-Bot-Api-Secret-Token` so sánh thời gian hằng; `setWebhook` với `allowed_updates=["message","callback_query"]`.
- Idempotent: giành `update_id` bằng `INSERT OR IGNORE processed_update` trước mọi tác dụng phụ; trùng thì trả 200 ngay. Sau khi đã giành, lỗi nội bộ vẫn trả 200 để Telegram không gửi lại vô hạn (OQ-13). Dọn `processed_update` cũ hơn 7 ngày trong cron 07:00.
- Whitelist: đúng 1 `GROUP_CHAT_ID` và 2 user trong `MEMBER_IDS` (thứ tự = chồng, vợ) + `MEMBER_NAMES`, cấu hình theo env, không commit giá trị thật. Worker upsert 2 dòng `member` từ cấu hình. Người lạ, chat lạ: 200, im lặng, không ghi dữ liệu nghiệp vụ.
- Câu tự nhiên → `draft` (hết hạn 10 phút) → thẻ có nút. Chỉ nút Lưu / Đã trả mới tạo `txn`; mọi đường tạo giao dịch đi qua một hàm duy nhất trong `DB.batch` cùng `change_log`. Bấm trùng hay đồng thời được chặn bởi `UNIQUE (draft_id)` / `UNIQUE (fixed_occurrence_id)` trên `txn`, không dựa vào đọc-rồi-ghi.
- Sửa dùng optimistic lock: `UPDATE txn ... WHERE id = ? AND version = ?`, 0 dòng đổi thì báo người kia vừa sửa.
- Định tuyến lệnh bằng bảng trong `src/features/telegram/router.ts`, mỗi tính năng một module dưới `src/features/<feature>/`; chỉ ~6 route HTTP nên không thêm Hono.

## Hệ quả
- Test chặn `fetch` tới `api.telegram.org` và gửi update giả; không cần mạng.
- `callback_data` ≤ 64 byte: `d:<draftId>:<action>`, `t:<txnId>:<action>`, `f:<occurrenceId>:paid` (UUID 36 ký tự vừa đủ).
- Bot phải tắt Privacy Mode để đọc được mọi tin trong nhóm (ghi ở `docs/dev/setup.md`).

## Phương án đã loại
- Lưu ngay rồi cho hoàn tác: vi phạm nguyên tắc "không bao giờ tự lưu khi chưa xác nhận".
- Khoá bằng Durable Object cho bấm đồng thời: thêm hạ tầng, ràng buộc UNIQUE của D1 đã đủ.
- Trả 5xx khi lỗi nội bộ: Telegram gửi lại liên tục, có thể gửi thẻ trùng.
