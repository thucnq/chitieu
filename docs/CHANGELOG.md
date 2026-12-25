# Nhật ký thay đổi

## [Unreleased]
- Khởi tạo dự án từ golden path py-ts-cloudflare: Worker (API + web tĩnh) + D1, CI.
- Bỏ component pipeline Python; việc định kỳ chạy bằng 1 Cron Trigger mỗi giờ của Worker (ADR 0004).
- Bot ghi chi tiêu: tin nhắn thành thẻ xem trước với nút Lưu, Người, Danh mục, Ngày, Huỷ; lưu kèm mã ngắn và lịch sử.
- Sửa và xoá: sửa bằng reply vào thẻ, `/sua`, nút xoá 2 bước; `/hoantac <mã>` khôi phục trong 30 ngày; cảnh báo khi chạm 80% và 100% hạn mức.
- Xem nhanh: `/homnay`, `/tuan`, `/thang [MM/YYYY]`, `/cuatoi`, `/tim`; `/lichsu <mã>` và `/lichsu` xem lịch sử thay đổi (chỉ đọc).
- Hạn mức: `/hanmuc` đặt, xem, xoá hạn mức danh mục và tổng; 21:00 (giờ VN) bot gửi một tin cảnh báo tốc độ chi gộp.
- Chi cố định: `/codinh` thêm, xem, sửa, tắt, xoá mẫu; 07:00 (giờ VN) bot gửi nháp đến hạn, nhắc đúng 3 ngày sau hạn; không gửi bù khoản đã qua.
- Thu nhập và số dư: `/sodu` tính số dư quỹ chung đến hôm nay (giờ VN) kèm tổng thu chi của tháng; `/sodu dauky` đặt số dư đầu kỳ.
- Báo cáo web: `/baocao` gửi link báo cáo có hiệu lực 7 ngày; tổng kết tháng gửi lúc 08:00 (giờ VN) ngày 1 kèm link.
- `/help` liệt kê mọi lệnh; lệnh không biết được trả lời thay vì im lặng.
- Sao lưu: 03:00 (giờ VN) hằng đêm xuất dữ liệu sang R2, giữ 90 ngày; lỗi sao lưu được báo vào nhóm.
