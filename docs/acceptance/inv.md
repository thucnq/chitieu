# Tiêu chí nghiệm thu - Bất biến nghiệp vụ (INV)

> Thuộc tính phải đúng với MỌI dữ liệu, không chỉ một ví dụ. Kiểm chứng trên **golden dataset** `worker/test/golden/`: dữ liệu giả sinh bởi bộ sinh có seed cố định (≥ 6 tháng, 2 thành viên, mọi danh mục, có chi cố định, xoá mềm, hoàn tác, giao dịch nhập muộn, giao dịch ở biên ngày giờ VN) + `expected.yaml` tính độc lập với mã production (script riêng hoặc tính tay). Không bao giờ dùng số liệu thật của gia đình.
> Với thuộc tính dạng "mọi chuỗi thao tác", dùng thêm property-based test (fast-check, seed cố định) sinh chuỗi update Telegram ngẫu nhiên.

### AC-INV-01: Công thức số dư
- **Cho** mọi trạng thái dữ liệu golden và mọi ngày D
- **Khi** tính số dư tại D qua `/sodu` (D = hôm nay) và API báo cáo (cuối tháng)
- **Thì** số dư = số dư đầu kỳ + Σ thu − Σ chi trên giao dịch chưa xoá có as_of_date ≤ txn_date ≤ D; khớp `expected.yaml`
- Ưu tiên: Bắt buộc

### AC-INV-02: Các cách chia tổng chi cộng lại bằng nhau
- **Cho** mọi tháng trong golden
- **Khi** gọi API báo cáo tháng
- **Thì** tổng chi = Σ theo danh mục = Σ theo người = Σ theo ngày = luỹ kế ngày cuối = chi cố định + chi linh hoạt; tổng thu = Σ thu theo danh mục
- Ưu tiên: Bắt buộc

### AC-INV-03: Telegram và web cùng con số
- **Cho** mọi tháng trong golden
- **Khi** so `/thang MM/YYYY`, API báo cáo tháng, và (tháng hiện tại) `/sodu` dòng thu/chi tháng
- **Thì** tổng thu, tổng chi, chi theo danh mục, chi theo người giống hệt nhau
- Ưu tiên: Bắt buộc

### AC-INV-04: Xoá mềm và hoàn tác
- **Cho** mọi giao dịch trong golden
- **Khi** xoá rồi hoàn tác giao dịch đó
- **Thì** sau khi xoá, giao dịch không có trong bất kỳ tổng nào (Telegram, web, hạn mức, số dư, top 10, `/tim`); sau khi hoàn tác, mọi tổng trở về đúng giá trị trước khi xoá
- Ưu tiên: Bắt buộc

### AC-INV-05: Không lưu khi chưa xác nhận
- **Cho** chuỗi update ngẫu nhiên (tin nhắn, bấm nút bất kỳ, hết hạn, huỷ) do property-based test sinh
- **Khi** phát chuỗi qua webhook
- **Thì** số giao dịch mới = số lần bấm ✅ Lưu / ✅ Đã trả thành công (lần đầu, còn hạn) của chuỗi; không có đường nào khác tạo giao dịch (kể cả kết quả AIPARSE)
- Ưu tiên: Bắt buộc

### AC-INV-06: Webhook idempotent
- **Cho** chuỗi update bất kỳ
- **Khi** phát chuỗi một lần, và phát lại chuỗi đó với mỗi update bị lặp 1-3 lần (cùng `update_id`)
- **Thì** trạng thái D1 (trừ `processed_update` và thời điểm) và danh sách tin gửi Telegram giống hệt nhau
- Ưu tiên: Bắt buộc

### AC-INV-07: Cron idempotent
- **Cho** cron `0 * * * *` ở mọi giờ chạy job (20:00, 00:00, 14:00 UTC hằng ngày; 01:00 UTC ngày 1) của mọi ngày trong golden
- **Khi** chạy mỗi cron 2 lần cho cùng thời điểm
- **Thì** không có thêm `fixed_occurrence`, `alert_sent`, tin Telegram, hay object R2 với khoá mới so với chạy 1 lần
- Ưu tiên: Bắt buộc

### AC-INV-08: Lịch sử đầy đủ và phát lại được
- **Cho** mọi chuỗi thao tác nghiệp vụ trong golden
- **Khi** đếm `change_log` và áp lần lượt `after_json` từ trạng thái rỗng
- **Thì** mỗi thay đổi trên giao dịch, hạn mức, khoản cố định, số dư đầu kỳ có đúng 1 dòng; phát lại cho ra đúng trạng thái hiện tại của các bảng đó
- Ưu tiên: Bắt buộc

### AC-INV-09: Tiền là số nguyên
- **Cho** mọi bảng và mọi response API
- **Khi** kiểm tra kiểu
- **Thì** mọi cột tiền là INTEGER; amount giao dịch và hạn mức > 0; mọi số tiền trong JSON thoả `Number.isInteger`; không phép tính nào dùng số thực cho tiền (phần trăm/tốc độ chỉ để hiển thị)
- Ưu tiên: Bắt buộc

### AC-INV-10: Ngày theo giờ VN
- **Cho** giao dịch tạo lúc 16:59:59 UTC và 17:00:00 UTC cùng ngày UTC
- **Khi** xác định "hôm nay", tuần, tháng ở parser, `/homnay`, `/tuan`, `/thang`, hạn mức, cron, báo cáo
- **Thì** hai giao dịch thuộc hai ngày VN khác nhau ở mọi nơi; giao dịch lúc 17:00 UTC 31/12 thuộc tháng 01 năm sau
- Ưu tiên: Bắt buộc

### AC-INV-11: Hạn mức nhất quán
- **Cho** mọi danh mục có hạn mức, mọi tháng
- **Khi** so % đã tiêu ở thẻ "Đã lưu", `/hanmuc`, API báo cáo
- **Thì** cả ba bằng Σ chi linh hoạt chưa xoá của danh mục trong tháng ÷ hạn mức, và bằng nhau
- Ưu tiên: Bắt buộc

### AC-INV-12: Mọi con số truy được tới dòng
- **Cho** mọi ô số trong API báo cáo tháng (danh mục, người, ngày, cố định/linh hoạt)
- **Khi** gọi bảng chi tiết với bộ lọc tương ứng
- **Thì** tổng tiền của các dòng trả về bằng đúng con số đó
- Ưu tiên: Bắt buộc

### AC-INV-13: Người lạ không để lại dấu vết
- **Cho** chuỗi update có xen tin và nút bấm của người lạ/chat lạ
- **Khi** phát chuỗi, và phát chuỗi đã loại các update đó
- **Thì** trạng thái D1 nghiệp vụ và danh sách tin gửi Telegram giống hệt nhau
- Ưu tiên: Bắt buộc

### AC-INV-14: Sao lưu khôi phục nguyên vẹn
- **Cho** D1 golden
- **Khi** sao lưu (AC-SAOLUU-01) rồi khôi phục vào D1 rỗng (AC-SAOLUU-06)
- **Thì** mọi bảng giống hệt; API báo cáo trên D1 khôi phục cho kết quả giống hệt D1 gốc
- Ưu tiên: Bắt buộc
