# Câu hỏi còn mở - chitieu

> Dự án cá nhân: chủ dự án tự trả lời. Câu 1-4 chuyển từ `docs/scope.md`. Mỗi câu có mặc định; AC đã viết theo mặc định (ghi "OQ-n" trong AC). Trả lời khác mặc định thì sửa AC tương ứng trước `/dk:approve spec`.

| # | Câu hỏi | Vì sao cần chốt | Mặc định nếu khách không trả lời | Ảnh hưởng báo giá (Có/Không) |
|---|---|---|---|---|
| 1 | AIPARSE: có chấp nhận gửi nội dung tin nhắn chi tiêu tới Workers AI (cùng tài khoản Cloudflare) không? | Quy tắc dự án "Never send user data to an LLM" chặn tính năng này; cần chủ dự án ghi ngoại lệ vào ADR nếu đồng ý | Không gửi: AIPARSE tạm ngoài phạm vi, tầng 1 không chắc thì hỏi lại người dùng | Có |
| 2 | DANHMUC: có cần lệnh Telegram để thêm/sửa danh mục, từ khoá, bí danh không? | Thêm 1 nhóm lệnh + AC + lịch sử | Không: sửa qua migration mới | Có |
| 3 | BAOCAO: cần đủ mọi biểu đồ ở bản đầu, hay giao trước tổng kết tháng + theo danh mục + bảng chi tiết? | BAOCAO là tính năng lớn nhất (cỡ L); tổng phạm vi ~90 ngày công so với 10 giờ/tuần | Đủ như ghi chú, nhưng giao 2 đợt: đợt 1 AC-BAOCAO-01..07, 09, 12, 14-18; đợt 2 phần còn lại | Có |
| 4 | Giao dịch có trường ghi chú tự do (phần chữ còn lại sau khi tách số tiền/người/ngày) để `/tim` tìm được không? | Ảnh hưởng parser, bảng dữ liệu, `/tim` | Có (AC-PARSER-09) | Không |
| 5 | Danh sách danh mục chi/thu cuối cùng và từ khoá cho từng danh mục? | Seed migration; parser và hạn mức phụ thuộc | Chi: Ăn uống, Đi chợ, Xăng xe, Điện nước & Internet, Con cái, Y tế, Mua sắm, Hiếu hỉ, Nhà cửa, Khác. Thu: Lương, Thưởng, Freelance, Đầu tư, Khác | Không |
| 6 | Bí danh thực tế hai vợ chồng gọi nhau trong nhóm? | Parser nhận người chi | Chồng: chồng, anh, ck, bố. Vợ: vợ, em, vk, mẹ | Không |
| 7 | Ngày bắt đầu và số dư đầu kỳ? Giao dịch trước ngày đầu kỳ có tính vào số dư không? Số dư đầu kỳ được âm không? | Công thức số dư (AC-INV-01) | Nhập bằng `/sodu dauky` khi bắt đầu dùng; giao dịch trước ngày đầu kỳ không tính vào số dư; cho phép âm | Không |
| 8 | Một tin nhiều khoản: mỗi khoản một thẻ riêng, hay một thẻ chung có nút "Lưu tất cả"? | Thiết kế thẻ, số lần bấm (mục tiêu ≤ 5 giây) | Mỗi khoản một thẻ riêng | Không |
| 9 | Hạn mức đặt một lần áp cho mọi tháng sau, hay phải đặt lại mỗi tháng? | Mô hình dữ liệu `budget` | Áp cho mọi tháng đến khi đổi/xoá | Không |
| 10 | Khoản cố định có ngày đến hạn 29-31 ở tháng ngắn hơn thì xử lý thế nào? | Cron 07:00 | Gửi vào ngày cuối tháng | Không |
| 11 | Ngưỡng màu hạn mức trên báo cáo web? | AC-BAOCAO-08 | Xanh: tốc độ ≤ 1,0; Vàng: 1,0-1,2; Đỏ: > 1,2 hoặc đã tiêu ≥ 100% | Không |
| 12 | Giữ bản nháp (gồm nội dung tin gốc) bao lâu? | Dữ liệu cá nhân, dung lượng D1 | Xoá bản nháp và tin gốc sau 7 ngày | Không |
| 13 | Khi webhook lỗi nội bộ: trả 200 (Telegram không gửi lại, bot báo "Có lỗi, nhắn lại") hay 500 (Telegram tự gửi lại)? | Tránh lặp vô hạn hoặc mất tin | Trả 200 và báo lỗi trong nhóm | Không |
| 14 | Sao lưu thất bại thì báo ở đâu? | Vận hành | Gửi 1 tin vào nhóm gia đình | Không |
| 15 | Số tiền tối đa cho 1 khoản? | Chặn nhập nhầm ("2 lít" thành 2 tỷ) | 1.000.000.000 ₫ | Không |
| 16 | Ngưỡng an toàn số lượt Workers AI mỗi ngày? | Giữ trong free tier | 100 lượt/ngày VN (chỉ khi câu 1 = Có) | Không |
| 17 | Bot có trả lời tin không có số tiền mà không nhắc bot không? | Tránh bot chen vào mọi câu trò chuyện của hai người | Không trả lời; chỉ phản hồi khi tin có số tiền, là lệnh, nhắc @bot hoặc reply tin của bot | Không |
| 18 | Số không có đơn vị ("rau 30") hiểu thế nào? | Parser | Số < 1.000 nhân 1.000 (30 → 30.000) với confidence thấp; số ≥ 1.000 là đồng | Không |
| 19 | Câu vừa có từ chi vừa có từ thu ("trả lương osin 5tr") xếp loại nào? | Parser | Chi (từ "trả", "mua", "đóng" đứng trước thắng) | Không |
| 20 | Ngày "dd/mm" lớn hơn hôm nay thuộc năm nào? | Parser, tránh ghi ngày tương lai | Năm trước | Không |
| 21 | "Tuần" trong `/tuan` và "1 lần/tuần" của cảnh báo tốc độ nghĩa là gì? | AC-XEMNHANH-02, AC-HANMUC-12 | `/tuan`: thứ Hai - Chủ nhật; cảnh báo tốc độ: tối đa 1 lần trong 7 ngày trượt | Không |
| 22 | Giao dịch nhập muộn vào tháng đã qua làm vượt hạn mức tháng đó có cảnh báo không? | Chống spam | Không cảnh báo | Không |
| 23 | Cú pháp `/codinh them` mong muốn? | Trải nghiệm gõ lệnh | `/codinh them <tên>; <số tiền \| thay doi>; <ngày>; <danh mục>; <người>` | Không |
| 24 | Giao dịch chi cố định lấy ngày nào: ngày đến hạn hay ngày bấm "Đã trả"? | Báo cáo theo ngày/tháng | Ngày đến hạn | Không |
| 25 | Khoản cố định tạo sau ngày đến hạn của tháng này có gửi bù không? | Cron 07:00 | Không gửi bù, bắt đầu từ tháng sau | Không |
| 26 | Hai người có cùng bấm được nút trên thẻ của nhau không (vd Chồng bấm ✅ thẻ do Vợ nhắn)? | Nguyên tắc "ngang quyền" | Có, ai bấm cũng được; người bấm ghi vào lịch sử | Không |
| 27 | Sửa ngày hoặc reply ngày "dd/mm" lớn hơn hôm nay (vd gõ "28/12" lúc 03/01): hiểu là năm trước như parser (OQ-20) hay từ chối vì tương lai như AC-GHICHI/AC-SUAXOA-05? | Đầu tháng 1 không sửa được ngày cuối tháng 12 nếu không gõ năm | Từ chối, người dùng gõ đủ dd/mm/yyyy | Không |
| 28 | "rau 1,005 triệu" hiểu thế nào? AC-PARSER-01 coi "200,000" là dấu phân cách hàng nghìn, nhưng "1,5 triệu" là thập phân; hiện bot im lặng (không thẻ, không báo lỗi) | Nhập số lẻ hàng nghìn kèm "triệu" | 1.005.000 ₫ (phẩy trước đơn vị triệu/tr/k là thập phân); nếu không chắc thì trả "Số tiền không hợp lệ" thay vì im lặng | Không |
