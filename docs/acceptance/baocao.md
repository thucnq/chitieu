# Tiêu chí nghiệm thu - Báo cáo web (BAOCAO)

> API báo cáo dưới `/api/report/*` (chi tiết đường dẫn chốt ở `/dk:design`). Token: `<exp>.<HMAC-SHA256(REPORT_HMAC_KEY, exp)>` base64url, hết hạn 7 ngày.
> Production: `chitieu.<domain>` sau Cloudflare Access (OTP email, đúng 2 email); worker kiểm thêm JWT `Cf-Access-Jwt-Assertion` khi `ACCESS_REQUIRED=true`. Staging (`*.workers.dev`): chỉ token.
> Kiểm chứng: test worker gọi API với `now` cố định và dữ liệu golden (`worker/test/golden/`); test web (vitest + Testing Library) cho hiển thị.

### AC-BAOCAO-01: Lấy link báo cáo
- **Cho** thành viên trong nhóm
- **Khi** gõ `/baocao`
- **Thì** bot gửi link `https://<host>/?t=<token>` với token hợp lệ, hết hạn đúng 7 ngày sau `now`; tin có ghi "Link hết hạn dd/mm HH:mm"
- Ưu tiên: Bắt buộc

### AC-BAOCAO-02: Token sai hoặc hết hạn
- **Cho** token thiếu, sai chữ ký, sửa phần exp, hoặc hết hạn 1 giây
- **Khi** gọi bất kỳ `GET /api/report/*`
- **Thì** trả 401 `application/problem+json`; web hiện "Link đã hết hạn, gõ /baocao trong nhóm để lấy link mới" (có `role="alert"`)
- Ưu tiên: Bắt buộc

### AC-BAOCAO-03: Kiểm Cloudflare Access ở production
- **Cho** `ACCESS_REQUIRED=true`, token hợp lệ
- **Khi** gọi API báo cáo không có `Cf-Access-Jwt-Assertion`, hoặc JWT sai `aud`/chữ ký (JWKS giả lập trong test), hoặc email trong JWT không thuộc 2 email cấu hình
- **Thì** trả 403 `application/problem+json`; JWT hợp lệ + token hợp lệ thì 200
- Ưu tiên: Bắt buộc

### AC-BAOCAO-04: Webhook nằm ngoài Access
- **Cho** `ACCESS_REQUIRED=true`
- **Khi** gọi `POST /api/telegram` không có header Access nhưng có secret header đúng
- **Thì** webhook vẫn được xử lý bình thường (không 403)
- Ưu tiên: Bắt buộc

### AC-BAOCAO-05: Header chống lưu và chống index
- **Cho** token hợp lệ
- **Khi** tải `GET /` (HTML) và mọi `GET /api/report/*`
- **Thì** response có `X-Robots-Tag: noindex, nofollow` và `Cache-Control: no-store`; HTML có `<meta name="robots" content="noindex">`
- Ưu tiên: Bắt buộc

### AC-BAOCAO-06: Thu - Chi - Tiết kiệm
- **Cho** dữ liệu golden tháng 11/2026 (thu 30tr, chi 21tr) và 12/2026 (thu 30tr, chi 18tr)
- **Khi** gọi API báo cáo tháng 2026-12
- **Thì** trả thu 30000000, chi 18000000, tiết kiệm 12000000, tỷ lệ tiết kiệm 40,0%, tháng trước 30,0%, chênh +10,0 điểm %; tháng có thu = 0 thì tỷ lệ = null và web hiện "-"
- Ưu tiên: Bắt buộc

### AC-BAOCAO-07: Số dư, cố định và linh hoạt
- **Cho** dữ liệu golden
- **Khi** gọi API báo cáo tháng
- **Thì** có số dư quỹ cuối tháng (cùng công thức THUNHAP, tính đến ngày cuối tháng hoặc hôm nay nếu là tháng hiện tại), tổng chi cố định và tổng chi linh hoạt; cố định + linh hoạt = tổng chi
- Ưu tiên: Bắt buộc

### AC-BAOCAO-08: Hạn mức theo màu
- **Cho** hạn mức 3 danh mục với tốc độ 0,9; 1,1; 1,4 và một danh mục đã tiêu 100%
- **Khi** gọi API báo cáo tháng hiện tại
- **Thì** mỗi hạn mức có đã tiêu, %, tốc độ, dự phóng và màu: xanh khi tốc độ ≤ 1,0; vàng khi 1,0 < tốc độ ≤ 1,2; đỏ khi tốc độ > 1,2 hoặc đã tiêu ≥ 100% (mặc định OQ-11); tháng đã qua thì tốc độ tính với 100% tháng
- Ưu tiên: Bắt buộc

### AC-BAOCAO-09: Chi theo danh mục, theo người, theo ngày
- **Cho** dữ liệu golden tháng 12/2026
- **Khi** gọi API báo cáo tháng
- **Thì** trả chi theo danh mục (giảm dần), theo người chi, và theo từng ngày 1-31 kèm luỹ kế và đường hạn mức luỹ kế = hạn mức × ngày ÷ số ngày của tháng (dùng hạn mức tổng; không có thì tổng hạn mức danh mục; không có hạn mức nào thì không có đường); các tổng khớp AC-INV-02
- Ưu tiên: Bắt buộc

### AC-BAOCAO-10: Xu hướng 6 tháng
- **Cho** dữ liệu golden từ 07/2026 đến 12/2026, tháng 08 không có giao dịch
- **Khi** gọi API báo cáo tháng 2026-12
- **Thì** trả đúng 6 điểm 07-12/2026 theo thứ tự thời gian, mỗi điểm có thu và chi; tháng 08 có thu = 0, chi = 0
- Ưu tiên: Bắt buộc

### AC-BAOCAO-11: Top 10 khoản chi lớn
- **Cho** tháng có 15 khoản chi, 2 khoản bằng tiền nhau ở vị trí 10-11
- **Khi** gọi API báo cáo tháng
- **Thì** trả đúng 10 khoản chi lớn nhất giảm dần; bằng tiền thì ngày mới hơn đứng trước, cùng ngày thì tạo sau đứng trước
- Ưu tiên: Bắt buộc

### AC-BAOCAO-12: Bảng chi tiết có lọc
- **Cho** tháng có 120 giao dịch
- **Khi** gọi API danh sách với lọc theo danh mục, người, loại (thu/chi/cố định/linh hoạt), từ khoá (không dấu), trang 1-3
- **Thì** chỉ trả giao dịch khớp mọi điều kiện, mới nhất trước, 50 dòng/trang kèm tổng số dòng và tổng tiền của tập đã lọc; tham số lọc sai (danh mục không tồn tại, trang ≤ 0) trả 400 `application/problem+json`
- Ưu tiên: Bắt buộc

### AC-BAOCAO-13: Tab lịch sử thay đổi
- **Cho** 70 dòng `change_log`
- **Khi** gọi API lịch sử trang 1 và 2
- **Thì** trả 50 rồi 20 dòng mới nhất trước, mỗi dòng có thời gian giờ VN, người, thực thể (mã), hành động, trước, sau
- Ưu tiên: Bắt buộc

### AC-BAOCAO-14: Tháng rỗng và tham số sai
- **Cho** tháng 01/2026 không có dữ liệu; tham số tháng "2026-13", "abc"
- **Khi** gọi API báo cáo tháng
- **Thì** tháng rỗng trả 200 với mọi tổng = 0 và danh sách rỗng, web hiện "Chưa có dữ liệu tháng này"; tham số sai trả 400 `application/problem+json`
- Ưu tiên: Bắt buộc

### AC-BAOCAO-15: Định dạng hiển thị
- **Cho** web nhận số 1250000 và -500000
- **Khi** render trang báo cáo (test web)
- **Thì** hiển thị "1.250.000 ₫" và "-500.000 ₫"; toàn bộ nhãn tiếng Việt; ở viewport 360 px không có thanh cuộn ngang trên trang chính
- Ưu tiên: Bắt buộc

### AC-BAOCAO-16: Tổng kết tháng lúc 08:00 ngày 1
- **Cho** dữ liệu golden tháng 12/2026
- **Khi** `scheduled()` cron `0 * * * *` chạy lúc 01:00 UTC 01/01/2027; rồi chạy lại cùng ngày
- **Thì** lần đầu gửi 1 tin: "Tổng kết 12/2026: Thu … · Chi … · Tiết kiệm … (…%)", 3 danh mục chi nhiều nhất, số hạn mức bị vượt, và link báo cáo (token 7 ngày); lần chạy lại không gửi thêm
- Ưu tiên: Bắt buộc

### AC-BAOCAO-17: Không lộ giao dịch đã xoá
- **Cho** 1 giao dịch đã xoá mềm trong tháng
- **Khi** gọi mọi API báo cáo (tổng, danh mục, người, ngày, top 10, bảng chi tiết)
- **Thì** giao dịch đó không xuất hiện và không được cộng; chỉ tab lịch sử có dòng xoa của nó
- Ưu tiên: Bắt buộc

### AC-BAOCAO-18: Người lạ không lấy được link
- **Cho** user_id ngoài `MEMBER_IDS`
- **Khi** gõ `/baocao`
- **Thì** trả 200, không gọi Telegram
- Ưu tiên: Bắt buộc
