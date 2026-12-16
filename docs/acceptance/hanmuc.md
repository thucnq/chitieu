# Tiêu chí nghiệm thu - Hạn mức & cảnh báo tốc độ chi (HANMUC)

> Hạn mức theo tháng dương lịch, áp cho mọi tháng đến khi đổi/xoá (mặc định OQ-9). Chỉ tính **chi linh hoạt** (giao dịch chi không gắn chi cố định, chưa xoá) theo `txn_date`.
> Công thức: %đã tiêu = đã tiêu ÷ hạn mức; %tháng đã qua = số ngày đã qua (tính cả hôm nay) ÷ số ngày của tháng; tốc độ = %đã tiêu ÷ %tháng đã qua; dự phóng = đã tiêu ÷ số ngày đã qua × số ngày của tháng (làm tròn xuống tới đồng).
> Kiểm chứng: test worker qua webhook và `scheduled()` với `now` cố định, chặn `fetch` Telegram.

### AC-HANMUC-01: Đặt hạn mức danh mục
- **Cho** chưa có hạn mức Đi chợ
- **Khi** gõ `/hanmuc di cho 3tr` (hoặc "Đi chợ")
- **Thì** bảng `budget` có hạn mức Đi chợ = 3000000; `change_log` entity=budget action=tao; bot trả lời "Hạn mức Đi chợ: 3.000.000 ₫/tháng"; gõ lại với số khác thì cập nhật (action=sua, before/after)
- Ưu tiên: Bắt buộc

### AC-HANMUC-02: Đặt hạn mức tổng
- **Cho** chưa có hạn mức tổng
- **Khi** gõ `/hanmuc tong 15tr`
- **Thì** hạn mức tổng = 15000000 (category null); có `change_log`; bot xác nhận
- Ưu tiên: Bắt buộc

### AC-HANMUC-03: Xem hạn mức
- **Cho** hạn mức tổng 15tr và Đi chợ 3tr; tháng này đã tiêu Đi chợ 2.100.000, tổng linh hoạt 6.000.000
- **Khi** gõ `/hanmuc`
- **Thì** bot liệt kê mỗi hạn mức một dòng có thanh tiến độ 10 ký tự, ví dụ "Đi chợ ▓▓▓▓▓▓▓░░░ 70% · 2,1tr / 3tr" và "Tổng ▓▓▓▓░░░░░░ 40% · 6tr / 15tr"; khi chưa có hạn mức nào: "Chưa đặt hạn mức. Ví dụ: /hanmuc di cho 3tr"
- Ưu tiên: Bắt buộc

### AC-HANMUC-04: Xoá hạn mức
- **Cho** có hạn mức Đi chợ
- **Khi** gõ `/hanmuc xoa di cho`
- **Thì** hạn mức Đi chợ không còn áp dụng; `change_log` action=xoa; nếu danh mục chưa có hạn mức thì bot trả lời "Đi chợ chưa có hạn mức", D1 không đổi
- Ưu tiên: Bắt buộc

### AC-HANMUC-05: Lệnh hạn mức không hợp lệ
- **Cho** thành viên gõ `/hanmuc abc 3tr` (danh mục không tồn tại), `/hanmuc luong 3tr` (danh mục thu), `/hanmuc di cho 0`, `/hanmuc di cho`
- **Khi** webhook xử lý
- **Thì** bot trả lời lỗi cụ thể kèm cú pháp; bảng `budget` và `change_log` không đổi
- Ưu tiên: Bắt buộc

### AC-HANMUC-06: Chỉ tính chi linh hoạt
- **Cho** tháng này có chi linh hoạt Nhà cửa 1.000.000, chi cố định Nhà cửa (tiền nhà) 5.000.000, khoản thu 20.000.000, và 1 khoản chi linh hoạt đã xoá 500.000
- **Khi** gõ `/hanmuc` với hạn mức Nhà cửa 2tr
- **Thì** đã tiêu Nhà cửa = 1.000.000 (50%)
- Ưu tiên: Bắt buộc

### AC-HANMUC-07: Cảnh báo tức thì khi vượt mốc
- **Cho** hạn mức Đi chợ 3tr, đã tiêu 2.300.000 (77%), chưa báo mốc nào tháng 12
- **Khi** lưu giao dịch Đi chợ 100.000 (lên 80%), sau đó lưu tiếp 700.000 (lên 103%)
- **Thì** lần 1 bot gửi "⚠️ Đi chợ đã dùng 80% hạn mức tháng (2,4tr / 3tr)"; lần 2 gửi "🚨 Đi chợ đã vượt hạn mức tháng (3,1tr / 3tr)"; `alert_sent` ghi mốc 80 và 100 cho (Đi chợ, 2026-12); khi một giao dịch vượt cả 80% và 100% cùng lúc chỉ gửi 1 tin mốc 100% và ghi cả 2 mốc
- Ưu tiên: Bắt buộc

### AC-HANMUC-08: Mỗi mốc báo 1 lần/tháng
- **Cho** đã báo mốc 80% Đi chợ tháng 12
- **Khi** xoá rồi lưu lại giao dịch làm đã tiêu xuống dưới rồi lên lại trên 80%
- **Thì** không gửi lại cảnh báo mốc 80% trong tháng 12; tháng 1/2027 vượt 80% thì báo lại
- Ưu tiên: Bắt buộc

### AC-HANMUC-09: Giao dịch tháng cũ không cảnh báo
- **Cho** hôm nay 16/12, nhập muộn một khoản ngày 30/11 làm tháng 11 vượt hạn mức
- **Khi** bấm ✅
- **Thì** giao dịch được lưu vào tháng 11; không gửi cảnh báo mốc (mặc định OQ-22)
- Ưu tiên: Bắt buộc

### AC-HANMUC-10: Cảnh báo tốc độ lúc 21:00
- **Cho** 12/12/2026 (31 ngày, đã qua 12 ngày = 38,7%); hạn mức Đi chợ 3tr đã tiêu 2.100.000 (70%, tốc độ 1,81, dự phóng 5.425.000); Ăn uống 2tr đã tiêu 1.500.000 (dự phóng 3.875.000); Xăng xe 1tr đã tiêu 200.000 (không vượt)
- **Khi** chạy `scheduled()` với cron `0 14 * * *` lúc 14:00 UTC 12/12
- **Thì** gửi đúng 1 tin gộp gồm 2 dòng, ví dụ "⚠️ Đi chợ: đã tiêu 70% khi tháng mới qua 39%. Cứ đà này cuối tháng vượt ~2,4tr." và dòng tương tự cho Ăn uống; không có dòng Xăng xe; `alert_sent` ghi loại tocdo cho 2 danh mục
- Ưu tiên: Bắt buộc

### AC-HANMUC-11: Không gửi khi không có gì vượt
- **Cho** mọi danh mục có dự phóng ≤ hạn mức, hoặc chưa có hạn mức nào
- **Khi** cron 21:00 chạy
- **Thì** không gọi `sendMessage`
- Ưu tiên: Bắt buộc

### AC-HANMUC-12: Cảnh báo tốc độ tối đa 1 lần/7 ngày/danh mục
- **Cho** Đi chợ đã được báo tốc độ lúc 21:00 ngày 12/12
- **Khi** cron 21:00 chạy các ngày 13/12 đến 18/12 và 19/12, Đi chợ vẫn vượt dự phóng
- **Thì** 13-18/12 không có dòng Đi chợ (các danh mục khác vẫn được báo nếu đủ điều kiện); 19/12 báo lại (mặc định 7 ngày trượt, OQ-21)
- Ưu tiên: Bắt buộc

### AC-HANMUC-13: Cron chạy lại không gửi trùng
- **Cho** cron 21:00 đã gửi tin gộp hôm nay
- **Khi** `scheduled()` chạy lại cùng ngày
- **Thì** không gửi thêm tin nào
- Ưu tiên: Bắt buộc

### AC-HANMUC-14: Hạn mức tổng cũng được cảnh báo
- **Cho** hạn mức tổng 15tr, tổng chi linh hoạt từ 11.900.000 lên 12.100.000
- **Khi** lưu giao dịch làm vượt 80%
- **Thì** gửi "⚠️ Tổng chi linh hoạt đã dùng 80% hạn mức tháng"; cron 21:00 cũng xét tốc độ của hạn mức tổng
- Ưu tiên: Bắt buộc

### AC-HANMUC-15: Người lạ bị bỏ qua
- **Cho** user_id ngoài `MEMBER_IDS`
- **Khi** gõ `/hanmuc di cho 1tr`
- **Thì** trả 200, không gọi Telegram, D1 không đổi
- Ưu tiên: Bắt buộc
