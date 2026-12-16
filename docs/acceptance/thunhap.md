# Tiêu chí nghiệm thu - Thu nhập & số dư quỹ chung (THUNHAP)

> Một quỹ chung duy nhất. Số dư = số dư đầu kỳ + Σ thu − Σ chi, trên giao dịch chưa xoá có `txn_date` ≥ ngày đầu kỳ (mặc định OQ-7). Không lưu số dư rời: luôn tính khi đọc.
> Kiểm chứng: test worker qua webhook với `now` cố định, đọc D1.

### AC-THUNHAP-01: Thu nhập ghi người nhận
- **Cho** Chồng nhắn "thưởng 5tr", Vợ nhắn "nhận tiền freelance 3tr"
- **Khi** mỗi người bấm ✅
- **Thì** 2 giao dịch kind=thu, spender lần lượt Chồng, Vợ; danh mục Thưởng, Freelance; cả hai cộng vào cùng một quỹ (không có trường ví)
- Ưu tiên: Bắt buộc

### AC-THUNHAP-02: Xem số dư
- **Cho** đầu kỳ 50.000.000 ngày 01/12/2026; từ đó thu 25.000.000, chi 12.300.000 (gồm cả chi cố định); tháng 12 thu 25.000.000, chi 12.300.000
- **Khi** gõ `/sodu`
- **Thì** bot trả lời "Số dư quỹ: 62.700.000 ₫" và "Tháng 12/2026: Thu 25.000.000 ₫ · Chi 12.300.000 ₫"
- Ưu tiên: Bắt buộc

### AC-THUNHAP-03: Đặt số dư đầu kỳ
- **Cho** chưa có số dư đầu kỳ
- **Khi** gõ `/sodu dauky 50tr 01/12/2026`
- **Thì** `opening_balance` = 50000000, as_of_date = 2026-12-01; `change_log` entity=opening_balance action=tao; đặt lại lần 2 thì action=sua có before/after; bot xác nhận kèm số dư mới
- Ưu tiên: Bắt buộc

### AC-THUNHAP-04: Chưa đặt số dư đầu kỳ
- **Cho** chưa có `opening_balance`, có giao dịch
- **Khi** gõ `/sodu`
- **Thì** số dư tính với đầu kỳ 0 trên mọi giao dịch, kèm dòng "Chưa đặt số dư đầu kỳ: /sodu dauky <số tiền> <dd/mm/yyyy>"; khi chưa có giao dịch nào thì "Số dư quỹ: 0 ₫"
- Ưu tiên: Bắt buộc

### AC-THUNHAP-05: Số dư đầu kỳ không hợp lệ
- **Cho** thành viên gõ `/sodu dauky 50tr` (thiếu ngày), `/sodu dauky abc 01/12/2026`, `/sodu dauky 50tr 01/01/2030` (tương lai)
- **Khi** webhook xử lý
- **Thì** bot trả lời lỗi kèm cú pháp; `opening_balance` và `change_log` không đổi; số âm "-5tr" được chấp nhận (mặc định OQ-7)
- Ưu tiên: Bắt buộc

### AC-THUNHAP-06: Số dư phản ánh ngay khi sửa/xoá
- **Cho** số dư hiện là 62.700.000
- **Khi** xoá một khoản chi 300.000 ngày 10/12/2026; rồi sửa một khoản thu từ 5tr thành 6tr
- **Thì** `/sodu` lần lượt trả 63.000.000 và 64.000.000; không có bảng/cột nào lưu số dư
- Ưu tiên: Bắt buộc

### AC-THUNHAP-07: Giao dịch trước ngày đầu kỳ
- **Cho** đầu kỳ ngày 01/12/2026, có khoản chi 500.000 ngày 30/11/2026
- **Khi** gõ `/sodu`
- **Thì** khoản 30/11 không được tính vào số dư (vẫn hiện trong báo cáo tháng 11)
- Ưu tiên: Bắt buộc

### AC-THUNHAP-08: Người lạ bị bỏ qua
- **Cho** user_id ngoài `MEMBER_IDS`
- **Khi** gõ `/sodu` hoặc `/sodu dauky 1tr 01/12/2026`
- **Thì** trả 200, không gọi Telegram, D1 không đổi
- Ưu tiên: Bắt buộc
