# Tiêu chí nghiệm thu - Khung chạy được (DUONGONG)

> Kiểm chứng: test vitest của worker gửi `POST /api/telegram` với update Telegram mẫu (dữ liệu giả), chặn `fetch` tới `api.telegram.org`, đọc D1 sau mỗi bước.
> Cấu hình dùng trong test: `GROUP_CHAT_ID`, `MEMBER_IDS` (2 user_id), secret `TELEGRAM_WEBHOOK_SECRET`.

### AC-DUONGONG-01: Từ chối webhook sai secret
- **Cho** Worker đã cấu hình `TELEGRAM_WEBHOOK_SECRET`
- **Khi** gọi `POST /api/telegram` thiếu header `X-Telegram-Bot-Api-Secret-Token` hoặc header sai giá trị
- **Thì** trả 401 `application/problem+json`; không gọi Telegram API; không ghi dòng nào vào D1 (kể cả `processed_update`)
- Ưu tiên: Bắt buộc

### AC-DUONGONG-02: Thành viên gõ /help
- **Cho** header secret đúng, tin nhắn `/help` từ một user_id trong `MEMBER_IDS` trong chat `GROUP_CHAT_ID`
- **Khi** gọi `POST /api/telegram`
- **Thì** trả 200; gọi đúng 1 lần `sendMessage` tới `GROUP_CHAT_ID` với nội dung liệt kê mọi lệnh đang có (tối thiểu `/help`) và ví dụ ghi chi "rau 30k"
- Ưu tiên: Bắt buộc

### AC-DUONGONG-03: Người lạ trong nhóm bị bỏ qua
- **Cho** header secret đúng, tin nhắn (`/help`, "rau 30k") hoặc bấm nút từ user_id KHÔNG thuộc `MEMBER_IDS` trong đúng nhóm
- **Khi** gọi `POST /api/telegram`
- **Thì** trả 200; không gọi bất kỳ phương thức Telegram nào (không `sendMessage`, không `answerCallbackQuery`); không ghi dữ liệu nghiệp vụ (bản nháp, giao dịch, lịch sử)
- Ưu tiên: Bắt buộc

### AC-DUONGONG-04: Chat khác bị bỏ qua
- **Cho** header secret đúng, tin từ thành viên nhưng ở chat riêng với bot hoặc ở một nhóm có chat_id khác `GROUP_CHAT_ID`
- **Khi** gọi `POST /api/telegram`
- **Thì** trả 200; không gọi Telegram; không ghi dữ liệu nghiệp vụ
- Ưu tiên: Bắt buộc

### AC-DUONGONG-05: Idempotent theo update_id
- **Cho** một update hợp lệ ("/help") đã được xử lý thành công
- **Khi** Telegram gửi lại đúng update đó (cùng `update_id`), kể cả 2 request đồng thời
- **Thì** cả hai trả 200; `sendMessage` chỉ được gọi tổng cộng 1 lần; bảng `processed_update` có đúng 1 dòng cho `update_id` đó
- Ưu tiên: Bắt buộc

### AC-DUONGONG-06: Update không hỗ trợ
- **Cho** header secret đúng, update loại `edited_message`, `my_chat_member`, tin chỉ có ảnh/sticker không có chữ
- **Khi** gọi `POST /api/telegram`
- **Thì** trả 200; không gọi Telegram; không ghi dữ liệu nghiệp vụ
- Ưu tiên: Bắt buộc

### AC-DUONGONG-07: Body không hợp lệ
- **Cho** header secret đúng
- **Khi** gửi body không phải JSON, hoặc JSON thiếu `update_id`
- **Thì** trả 400 `application/problem+json`; không gọi Telegram
- Ưu tiên: Bắt buộc

### AC-DUONGONG-08: Thiếu cấu hình
- **Cho** môi trường thiếu `GROUP_CHAT_ID` hoặc `MEMBER_IDS` không có đúng 2 user_id
- **Khi** gọi `POST /api/telegram` với header đúng
- **Thì** trả 503 `application/problem+json` có `title` nêu lỗi cấu hình (không lộ giá trị secret); không gọi Telegram
- Ưu tiên: Bắt buộc

### AC-DUONGONG-09: Không log nội dung ở production
- **Cho** `APP_ENV=production`, thành viên nhắn "rau 30k ck"
- **Khi** webhook xử lý xong
- **Thì** toàn bộ dòng log (`console.*`) không chứa chuỗi "rau", "30", tên hay user_id thành viên; có chứa `update_id` và loại xử lý
- Ưu tiên: Bắt buộc

### AC-DUONGONG-10: Lệnh không biết
- **Cho** thành viên gõ `/abcxyz` trong nhóm
- **Khi** gọi `POST /api/telegram`
- **Thì** trả 200; bot trả lời 1 tin "Không có lệnh /abcxyz. Gõ /help để xem danh sách lệnh."
- Ưu tiên: Bắt buộc

### AC-DUONGONG-11: Deploy staging tự động
- **Cho** workflow GitHub Actions của repo
- **Khi** có commit vào nhánh `main`
- **Thì** workflow chạy test worker + web, sau đó chạy `wrangler deploy --env staging` và áp migration `--env staging`; job deploy chỉ chạy khi job test thành công; sau deploy gọi `GET /api/health` staging nhận 200 (bước smoke trong workflow)
- Ưu tiên: Bắt buộc
