# Tiêu chí nghiệm thu - Xem nhanh trong Telegram (XEMNHANH)

> Kiểm chứng: test worker qua webhook với `now` cố định, dữ liệu giả trong D1. Mọi khoảng thời gian tính theo `txn_date` (ngày giờ VN). Giao dịch xoá mềm không bao giờ xuất hiện.
> Mỗi dòng giao dịch: "<mã> · <số tiền> · <danh mục> · <người> · <ghi chú>". Tiền dạng "1.250.000 ₫".

### AC-XEMNHANH-01: /homnay
- **Cho** hôm nay 16/12/2026 có 3 khoản chi (tổng 230.000 ₫) và 1 khoản thu 500.000 ₫, hôm qua có 2 khoản
- **Khi** gõ `/homnay`
- **Thì** bot liệt kê đúng 4 giao dịch của hôm nay và dòng tổng "Chi: 230.000 ₫ · Thu: 500.000 ₫"
- Ưu tiên: Bắt buộc

### AC-XEMNHANH-02: /tuan
- **Cho** hôm nay thứ Tư 16/12/2026
- **Khi** gõ `/tuan`
- **Thì** bot tổng hợp giao dịch từ thứ Hai 14/12 đến Chủ nhật 20/12 (mặc định tuần thứ Hai - Chủ nhật): tổng chi, tổng thu, chi theo danh mục giảm dần
- Ưu tiên: Bắt buộc

### AC-XEMNHANH-03: /thang
- **Cho** dữ liệu tháng 11 và 12/2026
- **Khi** gõ `/thang` và `/thang 11/2026`
- **Thì** lần lượt tổng hợp tháng 12/2026 và 11/2026: tổng thu, tổng chi (tách cố định/linh hoạt), chi theo danh mục, chi theo người; các con số khớp API báo cáo tháng (AC-INV-03)
- Ưu tiên: Bắt buộc

### AC-XEMNHANH-04: /thang sai định dạng
- **Cho** thành viên gõ `/thang 13/2026`, `/thang abc`, `/thang 2026-12`
- **Khi** webhook xử lý
- **Thì** bot trả lời "Cú pháp: /thang hoặc /thang MM/YYYY"
- Ưu tiên: Bắt buộc

### AC-XEMNHANH-05: /cuatoi
- **Cho** tháng này Vợ chi 3 khoản (trong đó 1 khoản Chồng nhập hộ), Chồng chi 2 khoản
- **Khi** Vợ gõ `/cuatoi`
- **Thì** bot liệt kê đúng 3 khoản có spender=Vợ trong tháng hiện tại và tổng của chúng
- Ưu tiên: Bắt buộc

### AC-XEMNHANH-06: /tim
- **Cho** các giao dịch có ghi chú "rau muống", "Rau cải", danh mục Đi chợ, và 25 giao dịch khớp "an"
- **Khi** gõ `/tim rau` và `/tim an`
- **Thì** `/tim rau` trả 2 giao dịch (so khớp không dấu, không phân biệt hoa thường trên ghi chú và tên danh mục), mới nhất trước; `/tim an` hiện 20 kết quả và dòng "Còn 5 kết quả nữa"
- Ưu tiên: Bắt buộc

### AC-XEMNHANH-07: /tim thiếu từ khoá
- **Cho** thành viên gõ `/tim`
- **Khi** webhook xử lý
- **Thì** bot trả lời "Cú pháp: /tim <từ khoá>"
- Ưu tiên: Bắt buộc

### AC-XEMNHANH-08: Trạng thái rỗng
- **Cho** hôm nay/tuần này/tháng đã chọn không có giao dịch; `/tim` không có kết quả
- **Khi** gõ lệnh tương ứng
- **Thì** bot trả lời "Hôm nay chưa có khoản nào" / "Tuần này chưa có khoản nào" / "Tháng MM/YYYY chưa có khoản nào" / "Không tìm thấy giao dịch nào khớp '<từ khoá>'"
- Ưu tiên: Bắt buộc

### AC-XEMNHANH-09: Bỏ giao dịch đã xoá
- **Cho** 1 giao dịch hôm nay đã bị xoá mềm
- **Khi** gõ `/homnay`, `/tuan`, `/thang`, `/cuatoi`, `/tim`
- **Thì** giao dịch đó không xuất hiện và không được cộng vào tổng nào
- Ưu tiên: Bắt buộc

### AC-XEMNHANH-10: Ranh giới ngày giờ VN
- **Cho** giao dịch txn_date 2026-12-16
- **Khi** gõ `/homnay` lúc 16:59 UTC ngày 16/12 (23:59 VN) và lúc 17:01 UTC ngày 16/12 (00:01 VN ngày 17/12)
- **Thì** lần đầu có giao dịch đó, lần sau không có
- Ưu tiên: Bắt buộc

### AC-XEMNHANH-11: Tin quá dài
- **Cho** kết quả vượt 4.096 ký tự (giới hạn Telegram)
- **Khi** bot trả lời
- **Thì** nội dung được chia thành nhiều tin, mỗi tin ≤ 4.096 ký tự, không cắt giữa một dòng giao dịch
- Ưu tiên: Bắt buộc

### AC-XEMNHANH-12: Người lạ bị bỏ qua
- **Cho** user_id ngoài `MEMBER_IDS`
- **Khi** gõ bất kỳ lệnh xem nào
- **Thì** trả 200, không gọi Telegram
- Ưu tiên: Bắt buộc
