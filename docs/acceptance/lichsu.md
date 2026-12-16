# Tiêu chí nghiệm thu - Lịch sử thay đổi (LICHSU)

> Bảng `change_log`: entity (transaction | budget | fixed_template | opening_balance), entity_id, action (tao | sua | xoa | hoan_tac | xac_nhan), actor_id, at (UTC ISO 8601), before_json, after_json.
> Kiểm chứng: test worker qua webhook và cron, đọc D1.

### AC-LICHSU-01: Ghi lịch sử giao dịch
- **Cho** chuỗi thao tác trên 1 giao dịch: tạo (✅), sửa số tiền, xoá, hoàn tác
- **Khi** từng thao tác hoàn tất
- **Thì** `change_log` có đúng 4 dòng theo thứ tự tao, sua, xoa, hoan_tac; mỗi dòng có actor đúng người bấm/gõ, `at` = thời điểm xử lý; before của dòng sau bằng after của dòng trước
- Ưu tiên: Bắt buộc

### AC-LICHSU-02: Ghi lịch sử các thực thể khác
- **Cho** thao tác đặt/sửa/xoá hạn mức, thêm/sửa/tắt/xoá khoản cố định, xác nhận chi cố định, đặt số dư đầu kỳ
- **Khi** mỗi thao tác hoàn tất
- **Thì** mỗi thao tác có đúng 1 dòng `change_log` với entity, action, before, after đúng (xác nhận chi cố định ghi action=xac_nhan cho giao dịch được tạo)
- Ưu tiên: Bắt buộc

### AC-LICHSU-03: Ghi cùng batch, không có thay đổi mồ côi
- **Cho** thao tác sửa giao dịch, và test làm câu lệnh ghi `change_log` thất bại (vd ràng buộc NOT NULL bị vi phạm)
- **Khi** webhook xử lý
- **Thì** giao dịch không bị thay đổi (cả 2 câu lệnh nằm trong cùng `DB.batch`); bot báo "Có lỗi, chưa lưu thay đổi"
- Ưu tiên: Bắt buộc

### AC-LICHSU-04: Bản nháp không ghi lịch sử
- **Cho** thành viên tạo thẻ xem trước, đổi người, rồi huỷ
- **Khi** các thao tác hoàn tất
- **Thì** `change_log` không có dòng mới
- Ưu tiên: Bắt buộc

### AC-LICHSU-05: Xem lịch sử 1 giao dịch
- **Cho** giao dịch `K7QX` có 3 dòng lịch sử
- **Khi** gõ `/lichsu k7qx`
- **Thì** bot trả lời 3 dòng theo thứ tự cũ → mới, mỗi dòng: "dd/mm HH:mm · <tên> · <hành động> · <trường>: <trước> → <sau>" (giờ VN)
- Ưu tiên: Bắt buộc

### AC-LICHSU-06: 20 thay đổi gần nhất
- **Cho** 25 dòng `change_log` thuộc nhiều thực thể
- **Khi** gõ `/lichsu`
- **Thì** bot hiện đúng 20 dòng mới nhất trước, mỗi dòng có mã/tên thực thể
- Ưu tiên: Bắt buộc

### AC-LICHSU-07: Trạng thái rỗng và không tìm thấy
- **Cho** chưa có thay đổi nào; hoặc mã `ZZZZ` không tồn tại
- **Khi** gõ `/lichsu` hoặc `/lichsu ZZZZ`
- **Thì** bot trả lời "Chưa có thay đổi nào" / "Không tìm thấy giao dịch ZZZZ"
- Ưu tiên: Bắt buộc

### AC-LICHSU-08: Lịch sử chỉ thêm, không sửa
- **Cho** toàn bộ route của worker và mã nguồn truy cập D1
- **Khi** chạy test kiểm tra tĩnh (tìm câu SQL `UPDATE change_log`/`DELETE FROM change_log`)
- **Thì** không có câu lệnh nào sửa hoặc xoá `change_log`; không có lệnh Telegram hay API nào làm việc đó
- Ưu tiên: Bắt buộc

### AC-LICHSU-09: Người lạ không xem được
- **Cho** user_id ngoài `MEMBER_IDS`
- **Khi** gõ `/lichsu`
- **Thì** trả 200, không gọi Telegram
- Ưu tiên: Bắt buộc
