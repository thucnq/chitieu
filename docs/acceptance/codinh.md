# Tiêu chí nghiệm thu - Chi cố định định kỳ (CODINH)

> Cú pháp thêm (mặc định, OQ-23): `/codinh them <tên>; <số tiền | thay doi>; <ngày 1-31>; <danh mục>; <người>`.
> Job 07:00 giờ VN = lần chạy 00:00 UTC của cron `0 * * * *`. Lần phát sinh: `fixed_occurrence` UNIQUE(template_id, tháng).
> Kiểm chứng: test worker qua webhook và `scheduled()` với `now` cố định, chặn `fetch` Telegram.

### AC-CODINH-01: Thêm khoản cố định
- **Cho** không có mẫu nào
- **Khi** gõ `/codinh them Tiền nhà; 5tr; 5; Nhà cửa; ck` và `/codinh them Tiền điện; thay doi; 10; Điện nước & Internet; vk`
- **Thì** `fixed_template` có 2 dòng active, mỗi dòng có mã ngắn; mẫu điện có amount null; mỗi mẫu 1 dòng `change_log` action=tao; bot xác nhận kèm mã
- Ưu tiên: Bắt buộc

### AC-CODINH-02: Thêm không hợp lệ
- **Cho** thành viên gõ thiếu trường, ngày 0 hoặc 32, danh mục không tồn tại hoặc là danh mục thu, người không khớp bí danh, số tiền 0
- **Khi** webhook xử lý
- **Thì** bot trả lời lỗi cụ thể kèm cú pháp; D1 không đổi
- Ưu tiên: Bắt buộc

### AC-CODINH-03: Xem danh sách
- **Cho** 3 mẫu: 1 đã trả tháng này, 1 đang chờ, 1 chưa tới hạn; 1 mẫu đang tắt
- **Khi** gõ `/codinh`
- **Thì** bot liệt kê mỗi mẫu: mã, tên, số tiền (hoặc "thay đổi"), ngày, người, trạng thái tháng này (Đã trả / Chờ xác nhận / Chưa tới hạn / Đang tắt) và tổng cố định tháng này; khi chưa có mẫu: "Chưa có khoản cố định. Ví dụ: /codinh them ..."
- Ưu tiên: Bắt buộc

### AC-CODINH-04: Sửa, tắt, xoá mẫu
- **Cho** mẫu mã `TN5A`
- **Khi** gõ `/codinh sua TN5A sotien 5,5tr`, `/codinh tat TN5A` (gõ lại để bật), `/codinh xoa TN5A`
- **Thì** số tiền mẫu = 5500000; trạng thái active đảo; xoá là xoá mềm và mẫu không còn được gửi nháp; giao dịch đã tạo từ mẫu không bị đổi; mỗi lệnh 1 dòng `change_log`; mã không tồn tại → "Không tìm thấy khoản cố định <mã>"
- Ưu tiên: Bắt buộc

### AC-CODINH-05: Gửi nháp số tiền cố định
- **Cho** mẫu "Tiền nhà" 5tr ngày 5, active
- **Khi** `scheduled()` cron `0 * * * *` chạy lúc 00:00 UTC 05/12/2026
- **Thì** tạo 1 `fixed_occurrence` (tháng 2026-12, trạng thái cho); gửi tin "📌 Tiền nhà 5.000.000 ₫ · Nhà cửa · Chồng · đến hạn 05/12" với nút [✅ Đã trả]; chưa có giao dịch nào
- Ưu tiên: Bắt buộc

### AC-CODINH-06: Xác nhận đã trả
- **Cho** tin nháp của AC-CODINH-05
- **Khi** thành viên bấm [✅ Đã trả] (bấm 2 lần cũng vậy)
- **Thì** đúng 1 giao dịch kind=chi, amount=5000000, danh mục Nhà cửa, spender=Chồng, entered_by=người bấm, txn_date=2026-12-05 (ngày đến hạn, mặc định OQ-24), gắn `fixed_occurrence_id`; `change_log` action=xac_nhan; occurrence chuyển da_tra; tin sửa thành "✅ Đã trả · <mã>"
- Ưu tiên: Bắt buộc

### AC-CODINH-07: Số tiền thay đổi mỗi tháng
- **Cho** mẫu "Tiền điện" thay đổi, ngày 10
- **Khi** cron 07:00 ngày 10/12 chạy; thành viên reply vào tin "850k"; rồi bấm [✅ Đã trả]
- **Thì** tin nháp hỏi "Tiền điện tháng 12 bao nhiêu? Reply số tiền"; sau reply bot sửa tin thành "Tiền điện 850.000 ₫" có nút [✅ Đã trả]; sau khi bấm, giao dịch 850000 được lưu như AC-CODINH-06; reply không phải số tiền thì bot hỏi lại, không lưu
- Ưu tiên: Bắt buộc

### AC-CODINH-08: Nhắc sau 3 ngày
- **Cho** occurrence Tiền nhà tháng 12 vẫn cho sau khi gửi ngày 05/12
- **Khi** cron 07:00 chạy các ngày 06/12 đến 10/12
- **Thì** chỉ ngày 08/12 gửi đúng 1 tin nhắc "⏰ Tiền nhà (05/12) chưa xác nhận" kèm nút [✅ Đã trả]; `reminded_at` được ghi; không nhắc lần nào nữa; đã xác nhận trước 08/12 thì không nhắc
- Ưu tiên: Bắt buộc

### AC-CODINH-09: Cron chạy lại không tạo trùng
- **Cho** cron 07:00 ngày 05/12 đã chạy
- **Khi** `scheduled()` chạy lại cùng ngày, hoặc 2 lần đồng thời
- **Thì** vẫn chỉ có 1 `fixed_occurrence` cho (Tiền nhà, 2026-12) và chỉ 1 tin nháp được gửi
- Ưu tiên: Bắt buộc

### AC-CODINH-10: Ngày đến hạn vượt số ngày của tháng
- **Cho** mẫu ngày 31, tháng 2/2027 có 28 ngày, tháng 11 có 30 ngày
- **Khi** cron 07:00 chạy
- **Thì** nháp được gửi ngày 28/02/2027 và 30/11 (ngày cuối tháng, mặc định OQ-10)
- Ưu tiên: Bắt buộc

### AC-CODINH-11: Mẫu tắt hoặc tạo sau ngày đến hạn
- **Cho** mẫu đang tắt; mẫu ngày 5 được tạo ngày 16/12
- **Khi** cron 07:00 chạy
- **Thì** mẫu tắt không có nháp; mẫu mới không gửi bù cho tháng 12, gửi từ 05/01/2027 (mặc định OQ-25)
- Ưu tiên: Bắt buộc

### AC-CODINH-12: Không tính vào hạn mức linh hoạt
- **Cho** hạn mức Nhà cửa 2tr; xác nhận tiền nhà 5tr
- **Khi** xem `/hanmuc`, `/sodu`, `/thang`
- **Thì** đã tiêu hạn mức Nhà cửa không tăng, không có cảnh báo mốc; `/sodu` và `/thang` có cộng 5tr (dòng "Cố định")
- Ưu tiên: Bắt buộc

### AC-CODINH-13: Người lạ bị bỏ qua
- **Cho** user_id ngoài `MEMBER_IDS`
- **Khi** gõ `/codinh them ...` hoặc bấm [✅ Đã trả]
- **Thì** trả 200, không gọi Telegram, D1 không đổi
- Ưu tiên: Bắt buộc
