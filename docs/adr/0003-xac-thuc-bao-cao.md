# 0003 - Báo cáo web: Cloudflare Access + token HMAC, không có đăng nhập riêng

- Trạng thái: Đề xuất
- Ngày: 2026-12-17

## Bối cảnh
Trang báo cáo chứa tài chính gia đình, chỉ 2 người xem. Golden path không có đăng nhập; làm đăng nhập riêng (mật khẩu, phiên) tốn công và thêm bề mặt tấn công. Yêu cầu chi phí 0đ.

## Quyết định
- Production: tên miền `chitieu.<domain>` đặt sau Cloudflare Access (OTP email, đúng 2 email, free tier); đường `/api/telegram` được loại trừ khỏi Access. Khi `ACCESS_REQUIRED=true`, Worker kiểm thêm JWT `Cf-Access-Jwt-Assertion` (aud = `ACCESS_AUD`, chữ ký theo JWKS của `ACCESS_TEAM_DOMAIN`, email thuộc `REPORT_EMAILS`; các giá trị này là cấu hình env, không phải secret, không commit email thật) để không ai vào thẳng qua `*.workers.dev`.
- Mọi `GET /api/report/*` cần token `<exp>.<base64url(HMAC-SHA256(REPORT_HMAC_KEY, exp))>` hết hạn 7 ngày, lấy bằng `/baocao`. Web đọc token từ `?t=` và gửi trong `Authorization: Bearer`, không ghi token vào `localStorage`.
- Mọi response báo cáo và HTML: `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`.
- Staging (`*.workers.dev`) không có Access, chỉ token, và chỉ chứa dữ liệu giả.
- API báo cáo dùng vai trò (`chong`/`vo`) thay cho Telegram user_id để không lộ id ra trình duyệt.

## Hệ quả
- Xoay `REPORT_HMAC_KEY` làm mọi link cũ hết hiệu lực (runbook).
- Test giả lập JWKS để kiểm JWT; không gọi Cloudflare thật.
- Lộ link trong 7 ngày vẫn bị Access chặn ở production.

## Phương án đã loại
- Đăng nhập email/Google của golden path Java: không có trong stack Cloudflare, quá nặng cho 2 người.
- Chỉ token, không Access: link bị lộ là xem được trong 7 ngày.
- Chỉ Access, không token: staging và `*.workers.dev` không có lớp bảo vệ nào.
