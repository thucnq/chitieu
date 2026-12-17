# Tiêu chí nghiệm thu - Danh mục & bí danh cấu hình (DANHMUC)

> Danh mục, từ khoá, bí danh là dữ liệu trong D1, seed bằng migration (không hardcode trong mã). Danh sách cuối cùng chờ OQ-5 và OQ-6; mặc định theo ghi chú họp.
> Thành viên (user_id, tên, vai trò chồng/vợ) lấy từ cấu hình môi trường `MEMBER_IDS` + `MEMBER_NAMES`, không commit giá trị thật.
> Kiểm chứng: test worker sau khi áp migration lên D1 cục bộ.

### AC-DANHMUC-01: Danh mục mặc định
- **Cho** D1 rỗng
- **Khi** áp toàn bộ migration
- **Thì** có danh mục chi: Ăn uống, Đi chợ, Xăng xe, Điện nước & Internet, Con cái, Y tế, Mua sắm, Hiếu hỉ, Nhà cửa, Khác; danh mục thu: Lương, Thưởng, Freelance, Đầu tư, Khác; tên duy nhất trong cùng loại
- Ưu tiên: Bắt buộc

### AC-DANHMUC-02: Từ khoá danh mục
- **Cho** migration đã áp
- **Khi** đọc bảng `category_keyword`
- **Thì** mỗi danh mục trừ "Khác" có ≥ 3 từ khoá; mọi từ khoá ở dạng chữ thường không dấu; một từ khoá chỉ thuộc 1 danh mục (ràng buộc UNIQUE)
- Ưu tiên: Bắt buộc

### AC-DANHMUC-03: Bí danh thành viên
- **Cho** migration đã áp, cấu hình 2 thành viên vai trò chồng và vợ
- **Khi** đọc bí danh
- **Thì** vai trò chồng có {chong, anh, ck, bo}, vai trò vợ có {vo, em, vk, me} (không dấu); bí danh duy nhất; parser dùng đúng bảng này (đổi bí danh trong D1 test làm kết quả parser đổi theo)
- Ưu tiên: Bắt buộc

### AC-DANHMUC-04: Một nguồn duy nhất
- **Cho** danh mục trong D1
- **Khi** mở nút [🏷 Danh mục] trên thẻ, gõ `/hanmuc` với tên danh mục, gọi API báo cáo theo danh mục
- **Thì** cả ba nơi dùng cùng danh sách và cùng tên trong D1; thêm 1 danh mục bằng migration test thì nó xuất hiện ở cả ba nơi mà không sửa mã
- Ưu tiên: Bắt buộc

### AC-DANHMUC-05: Ngưng dùng danh mục không làm mất dữ liệu
- **Cho** danh mục "Hiếu hỉ" có 3 giao dịch cũ, sau đó một migration đặt active = 0
- **Khi** mở [🏷 Danh mục] và gọi báo cáo tháng cũ
- **Thì** "Hiếu hỉ" không còn trong lựa chọn mới và parser không gán vào nó; báo cáo tháng cũ vẫn hiện 3 giao dịch với tên "Hiếu hỉ"
- Ưu tiên: Bắt buộc

### AC-DANHMUC-06: Danh mục "Khác" luôn có
- **Cho** migration đã áp
- **Khi** kiểm tra danh mục
- **Thì** tồn tại "Khác" cho cả chi và thu, active = 1; parser dùng nó khi không khớp từ khoá
- Ưu tiên: Bắt buộc
