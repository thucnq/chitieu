# Tiêu chí nghiệm thu - Sửa/xoá giao dịch (SUAXOA)

> Kiểm chứng: test worker qua `POST /api/telegram`, chặn `fetch` Telegram, đọc D1. Giao dịch mẫu: mã `K7QX`, Chi 30.000 ₫ Đi chợ, spender=Chồng, entered_by=Chồng, version=1.
> Mã ngắn: 4 ký tự từ bảng `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (bỏ O, I, 0, 1), duy nhất trên mọi giao dịch kể cả đã xoá; gõ lệnh không phân biệt hoa thường.

### AC-SUAXOA-01: Sửa số tiền bằng reply
- **Cho** giao dịch `K7QX` và tin "✅ Đã lưu · K7QX" của bot
- **Khi** Chồng reply vào tin đó "sửa 70k"
- **Thì** amount = 70000, version = 2; `change_log` có dòng action=sua, actor=Chồng, before.amount=30000, after.amount=70000; bot trả lời "Đã sửa K7QX: 30.000 ₫ → 70.000 ₫"
- Ưu tiên: Bắt buộc

### AC-SUAXOA-02: Sửa người, danh mục, ngày
- **Cho** giao dịch `K7QX`, hôm nay 16/12/2026
- **Khi** reply lần lượt "sửa người vợ", "sửa danh mục y tế", "sua ngay 14/12"
- **Thì** spender = Vợ, danh mục = Y tế, txn_date = 2026-12-14; mỗi lần version tăng 1 và có 1 dòng `change_log` ghi đúng trường trước/sau
- Ưu tiên: Bắt buộc

### AC-SUAXOA-03: Sửa bằng lệnh và nút
- **Cho** giao dịch `K7QX`
- **Khi** gõ `/sua k7qx 70k`; hoặc bấm [✏️ Sửa] trên tin đã lưu
- **Thì** lệnh cho kết quả như AC-SUAXOA-01; nút ✏️ làm bot gửi hướng dẫn "Reply tin này: sửa 70k | sửa người vợ | sửa danh mục ... | sửa ngày dd/mm"
- Ưu tiên: Bắt buộc

### AC-SUAXOA-04: Mã không tồn tại
- **Cho** không có giao dịch mã `ZZZZ`
- **Khi** gõ `/sua ZZZZ 70k`
- **Thì** bot trả lời "Không tìm thấy giao dịch ZZZZ"; D1 không đổi
- Ưu tiên: Bắt buộc

### AC-SUAXOA-05: Nội dung sửa không hợp lệ
- **Cho** giao dịch `K7QX`
- **Khi** reply "sửa abc", "sửa danh mục xyz", "sửa ngày 31/02", "sửa ngày 20/12" (tương lai), "sửa 0k"
- **Thì** bot trả lời lỗi cụ thể cho từng trường hợp kèm cú pháp đúng; giao dịch, version, `change_log` không đổi
- Ưu tiên: Bắt buộc

### AC-SUAXOA-06: Sửa đồng thời (optimistic lock)
- **Cho** giao dịch `K7QX` version 1
- **Khi** Chồng gửi "sửa 70k" và Vợ gửi "sửa 50k" được xử lý đồng thời, cả hai đọc version 1
- **Thì** đúng 1 lệnh thành công, version = 2, có đúng 1 dòng `change_log` sua; người còn lại nhận "K7QX vừa được <tên> sửa, xem lại rồi thử lại"
- Ưu tiên: Bắt buộc

### AC-SUAXOA-07: Tag người kia khi sửa giao dịch của họ
- **Cho** giao dịch `K7QX` có spender=Chồng hoặc entered_by=Chồng
- **Khi** Vợ sửa số tiền thành 70k
- **Thì** tin xác nhận nhắc (mention theo user_id) Chồng kèm "30.000 ₫ → 70.000 ₫"; khi Chồng tự sửa giao dịch mà cả spender và entered_by đều là Chồng thì không có mention
- Ưu tiên: Bắt buộc

### AC-SUAXOA-08: Xoá cần xác nhận lần 2
- **Cho** giao dịch `K7QX`
- **Khi** bấm [🗑 Xoá]
- **Thì** bot hỏi "Xoá K7QX (30.000 ₫ Đi chợ)?" với nút [Xoá] [Không]; giao dịch chưa bị xoá; bấm [Không] thì không đổi gì
- Ưu tiên: Bắt buộc

### AC-SUAXOA-09: Xác nhận xoá là xoá mềm
- **Cho** câu hỏi xoá của AC-SUAXOA-08
- **Khi** bấm [Xoá] (bấm 2 lần cũng vậy)
- **Thì** `deleted_at` được đặt, dòng vẫn còn trong D1; đúng 1 dòng `change_log` action=xoa; bot báo "Đã xoá K7QX. Hoàn tác: /hoantac K7QX (trong 30 ngày)"; quy tắc tag của AC-SUAXOA-07 áp dụng; giao dịch không còn trong mọi tổng (xem AC-INV-04)
- Ưu tiên: Bắt buộc

### AC-SUAXOA-10: Hoàn tác trong 30 ngày
- **Cho** `K7QX` bị xoá lúc 16/12/2026 10:00 giờ VN
- **Khi** gõ `/hoantac K7QX` lúc 15/01/2027 09:59 giờ VN
- **Thì** `deleted_at` = null, version tăng 1, `change_log` action=hoan_tac; bot báo "Đã khôi phục K7QX"
- Ưu tiên: Bắt buộc

### AC-SUAXOA-11: Hoàn tác bị từ chối
- **Cho** `K7QX` bị xoá quá 30 ngày; hoặc `K7QX` chưa bị xoá
- **Khi** gõ `/hoantac K7QX`
- **Thì** bot trả lời "Đã quá 30 ngày, không hoàn tác được" / "K7QX chưa bị xoá"; D1 không đổi
- Ưu tiên: Bắt buộc

### AC-SUAXOA-12: Sửa giao dịch đã xoá
- **Cho** `K7QX` đang bị xoá mềm
- **Khi** gõ `/sua K7QX 70k`
- **Thì** bot trả lời "K7QX đã bị xoá, dùng /hoantac K7QX trước"; D1 không đổi
- Ưu tiên: Bắt buộc

### AC-SUAXOA-13: Mã ngắn
- **Cho** 2.000 giao dịch được tạo liên tiếp
- **Khi** kiểm tra `short_code`
- **Thì** mọi mã dài 4 ký tự, chỉ dùng bảng ký tự quy định, không trùng nhau (ràng buộc UNIQUE trong D1); khi sinh trùng thì sinh lại
- Ưu tiên: Bắt buộc

### AC-SUAXOA-14: Người lạ không sửa/xoá được
- **Cho** user_id ngoài `MEMBER_IDS`
- **Khi** gửi `/sua K7QX 70k`, `/hoantac K7QX`, hoặc bấm [🗑 Xoá]
- **Thì** trả 200, không gọi Telegram, D1 không đổi
- Ưu tiên: Bắt buộc

### AC-SUAXOA-15: Sửa làm vượt mốc hạn mức
- **Cho** hạn mức Đi chợ 3.000.000, đã tiêu 2.300.000 (77%), chưa báo mốc 80% tháng này
- **Khi** sửa một giao dịch Đi chợ tăng thêm 100.000
- **Thì** bot gửi cảnh báo mốc 80% như AC-HANMUC-07
- Ưu tiên: Bắt buộc
