# Tiêu chí nghiệm thu - Phân tích câu, tầng 2 Workers AI (AIPARSE)

> **Chặn bởi OQ-1**: quy tắc dự án "không gửi dữ liệu người dùng cho LLM". Chỉ build khi chủ dự án chốt cho phép gửi nội dung tin nhắn tới Workers AI (cùng tài khoản Cloudflare).
> Kiểm chứng: test worker thay binding `AI` bằng mock đếm lượt gọi và trả kết quả định sẵn. Ngưỡng "confidence thấp" mặc định 0.5, giới hạn mặc định `AI_DAILY_LIMIT` = 100 lượt/ngày VN (OQ-16).

### AC-AIPARSE-01: Không gọi AI khi tầng 1 đủ chắc
- **Cho** câu "rau 30k" (mọi confidence ≥ 0.5)
- **Khi** webhook xử lý
- **Thì** mock `AI.run` không được gọi; thẻ dựng từ kết quả tầng 1
- Ưu tiên: Tùy chọn

### AC-AIPARSE-02: Gọi AI khi thiếu số tiền hoặc confidence thấp
- **Cho** câu tầng 1 không ra số tiền ("tiền điện tháng này tám trăm rưỡi") hoặc có trường confidence < 0.5; `AI_ENABLED=true`
- **Khi** mock AI trả JSON hợp lệ `{items:[{amount:850000, kind:"chi", category:"Điện nước & Internet", spender:"self", date:"today"}]}`
- **Thì** `AI.run` được gọi đúng 1 lần; bot gửi thẻ xem trước với số tiền 850.000 ₫ và nhãn "(AI đoán, kiểm tra kỹ)"; không có giao dịch nào được lưu trước khi bấm ✅
- Ưu tiên: Tùy chọn

### AC-AIPARSE-03: Sai schema thì thử lại 1 lần
- **Cho** mock AI lần 1 trả chuỗi không phải JSON, lần 2 trả JSON hợp lệ
- **Khi** webhook xử lý
- **Thì** `AI.run` được gọi 2 lần; thẻ dựng từ kết quả lần 2
- Ưu tiên: Tùy chọn

### AC-AIPARSE-04: Thất bại cả 2 lần thì hỏi lại
- **Cho** mock AI trả sai schema cả 2 lần, hoặc ném lỗi/quá 5 giây
- **Khi** webhook xử lý
- **Thì** `AI.run` được gọi tối đa 2 lần; bot trả lời "Mình chưa hiểu, nhắn lại kiểu: rau 30k"; không tạo bản nháp; webhook trả 200
- Ưu tiên: Tùy chọn

### AC-AIPARSE-05: Kết quả AI vô lý bị loại
- **Cho** mock AI trả JSON đúng cú pháp nhưng amount ≤ 0, danh mục không tồn tại, hoặc người chi không phải 2 thành viên
- **Khi** webhook xử lý
- **Thì** xử lý như sai schema (thử lại 1 lần rồi hỏi lại)
- Ưu tiên: Tùy chọn

### AC-AIPARSE-06: Đếm lượt và tắt khi vượt ngưỡng
- **Cho** `ai_usage` của ngày VN hiện tại đã bằng `AI_DAILY_LIMIT`
- **Khi** một câu cần tầng 2 tới
- **Thì** `AI.run` không được gọi; bot hỏi lại như AC-AIPARSE-04; mỗi lượt gọi trước đó làm `ai_usage` tăng đúng 1 (kể cả lượt thử lại); sang 00:00 giờ VN ngày hôm sau thì gọi lại được
- Ưu tiên: Tùy chọn

### AC-AIPARSE-07: Tắt bằng cấu hình
- **Cho** `AI_ENABLED` khác `true`
- **Khi** câu cần tầng 2 tới
- **Thì** `AI.run` không được gọi; hành vi như AC-GHICHI-11
- Ưu tiên: Tùy chọn

### AC-AIPARSE-08: Dữ liệu gửi đi tối thiểu
- **Cho** câu cần tầng 2
- **Khi** gọi `AI.run`
- **Thì** payload chỉ chứa câu người dùng, danh sách tên danh mục, ngày hôm nay và ví dụ few-shot; không chứa Telegram user_id, chat_id, tên hiển thị, hay giao dịch cũ
- Ưu tiên: Tùy chọn
