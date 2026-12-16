# Tiêu chí nghiệm thu - Ghi giao dịch bằng câu tự nhiên (GHICHI)

> Kiểm chứng: test worker gửi update Telegram giả lên `POST /api/telegram`, chặn `fetch` Telegram, cố định đồng hồ (`now`) và đọc D1.
> Thành viên trong test: Chồng (bí danh "ck") và Vợ (bí danh "vk"). Danh mục từ DANHMUC.

### AC-GHICHI-01: Thẻ xem trước cho 1 khoản chi
- **Cho** Chồng nhắn "rau 30k" lúc 16/12/2026 10:00 giờ VN
- **Khi** webhook xử lý
- **Thì** bot gửi 1 thẻ: "Chi · 30.000 ₫ · Đi chợ · Người chi: Chồng · Ngày 16/12 · Ghi chú: rau", kèm 5 nút [✅ Lưu] [👤 Người] [🏷 Danh mục] [📅 Ngày] [❌ Huỷ]; bảng `draft` có 1 dòng trạng thái `cho` với `expires_at` = now + 10 phút; bảng `transaction` không đổi
- Ưu tiên: Bắt buộc

### AC-GHICHI-02: Bấm ✅ thì lưu
- **Cho** thẻ của AC-GHICHI-01 còn hạn
- **Khi** Chồng bấm [✅ Lưu]
- **Thì** bảng `transaction` có 1 dòng: kind=chi, amount=30000, danh mục Đi chợ, spender=Chồng, entered_by=Chồng, txn_date=2026-12-16, note "rau", version=1, `short_code` 4 ký tự; `change_log` có 1 dòng action=tao, actor=Chồng, before=null; thẻ được sửa thành "✅ Đã lưu · <mã>" kèm nút [✏️ Sửa] [🗑 Xoá]; `answerCallbackQuery` được gọi; bản nháp chuyển `da_luu`
- Ưu tiên: Bắt buộc

### AC-GHICHI-03: Lưu hộ người kia
- **Cho** Vợ nhắn "ck đổ xăng 200k"
- **Khi** Vợ bấm [✅ Lưu] trên thẻ
- **Thì** thẻ hiển thị "Người chi: Chồng · Người nhập: Vợ"; giao dịch lưu spender=Chồng, entered_by=Vợ, danh mục Xăng xe, amount=200000
- Ưu tiên: Bắt buộc

### AC-GHICHI-04: Một tin nhiều khoản
- **Cho** Vợ nhắn "rau 30k, thịt 120k, ck xăng 80k"
- **Khi** webhook xử lý, rồi Vợ bấm ✅ chỉ trên thẻ "thịt"
- **Thì** bot gửi 3 thẻ riêng (mặc định OQ-8), thẻ "xăng" có người chi Chồng, 2 thẻ kia người chi Vợ; sau khi bấm chỉ có đúng 1 giao dịch 120000 được lưu, 2 bản nháp còn lại vẫn `cho`
- Ưu tiên: Bắt buộc

### AC-GHICHI-05: Huỷ thẻ
- **Cho** thẻ còn hạn
- **Khi** thành viên bấm [❌ Huỷ]
- **Thì** thẻ sửa thành "❌ Đã huỷ" và không còn nút; bản nháp chuyển `huy`; không có giao dịch hay dòng `change_log` mới
- Ưu tiên: Bắt buộc

### AC-GHICHI-06: Thẻ hết hạn sau 10 phút
- **Cho** thẻ tạo lúc 10:00:00
- **Khi** bấm [✅ Lưu] lúc 10:10:01 (bấm lúc 10:09:59 thì vẫn lưu được)
- **Thì** không tạo giao dịch; `answerCallbackQuery` với chữ "Thẻ đã hết hạn, hãy nhắn lại"; thẻ sửa thành "⌛ Hết hạn"; bản nháp chuyển `het_han`
- Ưu tiên: Bắt buộc

### AC-GHICHI-07: Bấm ✅ hai lần hoặc đồng thời
- **Cho** thẻ còn hạn
- **Khi** cùng một người bấm ✅ hai lần, hoặc Chồng và Vợ bấm ✅ đồng thời (2 update khác `update_id`)
- **Thì** chỉ có đúng 1 giao dịch và 1 dòng `change_log`; lần xử lý sau nhận `answerCallbackQuery` "Đã lưu rồi"
- Ưu tiên: Bắt buộc

### AC-GHICHI-08: Đổi người chi trên thẻ
- **Cho** thẻ còn hạn, người chi Chồng
- **Khi** bấm [👤 Người] rồi chọn "Vợ"
- **Thì** thẻ hiển thị lại với người chi Vợ, vẫn còn 5 nút; bản nháp cập nhật spender; chưa có giao dịch nào được lưu
- Ưu tiên: Bắt buộc

### AC-GHICHI-09: Đổi danh mục trên thẻ
- **Cho** thẻ khoản chi còn hạn
- **Khi** bấm [🏷 Danh mục]
- **Thì** bot hiện nút cho mọi danh mục loại chi đang dùng (không có danh mục thu, không có danh mục ngưng dùng); chọn "Y tế" thì thẻ hiển thị lại với danh mục Y tế, chưa lưu
- Ưu tiên: Bắt buộc

### AC-GHICHI-10: Đổi ngày trên thẻ
- **Cho** thẻ còn hạn, hôm nay 16/12/2026
- **Khi** bấm [📅 Ngày], chọn [Hôm qua]; hoặc reply vào thẻ "14/12"
- **Thì** thẻ hiển thị ngày 15/12 (hoặc 14/12); reply ngày tương lai "20/12" bị từ chối với tin "Không ghi được ngày trong tương lai", thẻ giữ nguyên
- Ưu tiên: Bắt buộc

### AC-GHICHI-11: Gọi bot nhưng không có số tiền
- **Cho** tầng 2 (AIPARSE) tắt hoặc thất bại
- **Khi** thành viên reply vào tin của bot hoặc nhắc @bot với câu không có số tiền ("mua rau")
- **Thì** bot trả lời "Mình chưa thấy số tiền. Ví dụ: rau 30k"; không tạo bản nháp
- Ưu tiên: Bắt buộc

### AC-GHICHI-12: Tin trò chuyện bình thường không bị trả lời
- **Cho** hai thành viên đang trò chuyện trong nhóm
- **Khi** một người nhắn câu không có số tiền và không nhắc bot, không reply bot ("tối nay ăn gì anh")
- **Thì** trả 200; không gọi Telegram; không tạo bản nháp (mặc định OQ-17)
- Ưu tiên: Bắt buộc

### AC-GHICHI-13: Hiện tình trạng hạn mức sau khi lưu
- **Cho** hạn mức Đi chợ 3.000.000, chi linh hoạt Đi chợ tháng này đã có 2.070.000
- **Khi** lưu khoản "rau 30k"
- **Thì** thẻ "Đã lưu" có thêm dòng "Đi chợ: 2,1tr / 3tr · 70%"; nếu danh mục không có hạn mức, hoặc giao dịch là thu, thì không có dòng này
- Ưu tiên: Bắt buộc

### AC-GHICHI-14: Ghi khoản thu
- **Cho** Vợ nhắn "lương 20tr"
- **Khi** bấm ✅
- **Thì** thẻ ghi "Thu · 20.000.000 ₫ · Lương · Người nhận: Vợ"; giao dịch lưu kind=thu, spender=Vợ (người nhận); không có dòng hạn mức
- Ưu tiên: Bắt buộc

### AC-GHICHI-15: Số tiền không hợp lệ
- **Cho** thành viên nhắn "rau 0k" hoặc khoản lớn hơn 1.000.000.000 ₫ (mặc định OQ-15)
- **Khi** webhook xử lý
- **Thì** không tạo bản nháp; bot trả lời "Số tiền phải từ 1 ₫ đến 1.000.000.000 ₫"
- Ưu tiên: Bắt buộc

### AC-GHICHI-16: Nút của thẻ không tồn tại
- **Cho** callback_query có dữ liệu bản nháp không tồn tại hoặc bị sửa tay
- **Khi** webhook xử lý
- **Thì** `answerCallbackQuery` "Không tìm thấy thẻ"; không thay đổi dữ liệu
- Ưu tiên: Bắt buộc

### AC-GHICHI-17: Thời gian phản hồi
- **Cho** bộ 20 câu đơn giản (chỉ tầng 1), D1 cục bộ có 10.000 giao dịch
- **Khi** gửi lần lượt qua webhook
- **Thì** p95 thời gian xử lý request < 800 ms
- Ưu tiên: Bắt buộc
