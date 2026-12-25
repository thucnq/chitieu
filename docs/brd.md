# BRD - chitieu (Bot chi tiêu gia đình)

> Phiên bản: 0.1 · Ngày: 2026-12-16 · Trạng thái: Nháp
> Nguồn: `docs/input/ghi-chu-hop.md`, `docs/scope.md` (đã chốt). Câu hỏi còn mở: `docs/open-questions.md`.

## 1. Bối cảnh và mục tiêu
- **Vấn đề:** Gia đình 2 người (chồng + vợ) cần ghi chép thu chi nhanh ngay trong nhóm chat Telegram chung, xem báo cáo và đặt hạn mức, mà không mất niềm tin vì số liệu sai.
- **Mục tiêu đo được:**
  - Ghi 1 khoản chi trong ≤ 5 giây bằng câu tự nhiên tiếng Việt: 1 tin nhắn + 1 lần bấm ✅; bot trả thẻ xem trước trong ≤ 2 giây (p95, tầng 1).
  - Parser tầng 1 đúng ≥ 90% trường số tiền và ≥ 80% toàn bộ trường trên bộ test ≥ 60 câu (`AC-PARSER-*`).
  - 0 giao dịch được lưu khi chưa bấm xác nhận; 100% thay đổi có bản ghi lịch sử (`AC-INV-*`).
  - Chi phí hạ tầng 0đ: chỉ dùng free tier Cloudflare (Workers, D1, R2, Workers AI, Access) và GitHub Actions.
- **Nguyên tắc khi đánh đổi (theo thứ tự):** (1) nhanh ≤ 5 giây; (2) không bao giờ tự lưu khi chưa xác nhận; (3) minh bạch hơn phân quyền.
- **Ngoài phạm vi:** nhiều ví/tài khoản, đa tiền tệ, đồng bộ ngân hàng, OCR hoá đơn, app di động riêng, hơn 2 người dùng, đăng nhập email/Google và phân quyền vai trò của golden path, component pipeline Python, lệnh Telegram quản lý danh mục/bí danh (bản đầu).

## 2. Người dùng và vai trò
| Vai trò | Mô tả | Quyền chính |
|---|---|---|
| Thành viên (2 người: chồng, vợ) | Telegram user_id nằm trong cấu hình `MEMBER_IDS`, gửi tin trong đúng nhóm `GROUP_CHAT_ID` | Ngang quyền: tạo/sửa/xoá/hoàn tác MỌI giao dịch, hạn mức, khoản cố định, số dư đầu kỳ; xem báo cáo web (email nằm trong danh sách Cloudflare Access) |
| Người lạ | Bất kỳ user_id/chat_id nào khác | Không có quyền: bot bỏ qua, không trả lời, không ghi dữ liệu |
| Chủ dự án (vận hành) | Một trong hai thành viên, quản trị Cloudflare/GitHub | Deploy production, đặt secrets, áp migration production (thao tác người, ngoài hệ thống) |

## 3. Danh sách tính năng
| Mã | Tính năng | Mô tả ngắn | Ưu tiên (Bắt buộc/Tùy chọn) | File tiêu chí |
|---|---|---|---|---|
| DUONGONG | Khung chạy được | Webhook `/api/telegram` xác thực header secret, idempotent theo `update_id`, whitelist 1 chat + 2 user, `/help`, deploy staging qua Actions | Bắt buộc | `docs/acceptance/duongong.md` |
| GHICHI | Ghi giao dịch bằng câu tự nhiên | Thẻ xem trước + nút Lưu/Người/Danh mục/Ngày/Huỷ, chỉ lưu khi bấm ✅, thẻ hết hạn 10 phút, lưu hộ, nhiều khoản/tin, hiện hạn mức sau khi lưu | Bắt buộc | `docs/acceptance/ghichi.md` |
| PARSER | Phân tích câu - tầng 1 rule-based | Hàm thuần tách số tiền, loại, người, ngày, danh mục, ghi chú, confidence từng trường; bộ test ≥ 60 câu | Bắt buộc | `docs/acceptance/parser.md` |
| AIPARSE | Phân tích câu - tầng 2 Workers AI | Gọi Workers AI khi thiếu số tiền/confidence thấp, ép JSON, validate, thử lại 1 lần, giới hạn lượt/ngày. **Chờ chốt OQ-1** | Tùy chọn | `docs/acceptance/aiparse.md` |
| SUAXOA | Sửa/xoá giao dịch | Sửa qua reply/nút/`/sua`; xoá mềm 2 bước, `/hoantac` 30 ngày; mã ngắn 4 ký tự; optimistic lock; tag người kia | Bắt buộc | `docs/acceptance/suaxoa.md` |
| LICHSU | Lịch sử thay đổi | Ghi ai/lúc nào/trước/sau cùng batch với thay đổi; `/lichsu <mã>`, `/lichsu` | Bắt buộc | `docs/acceptance/lichsu.md` |
| XEMNHANH | Xem nhanh trong Telegram | `/homnay`, `/tuan`, `/thang [MM/YYYY]`, `/cuatoi`, `/tim`, `/help` | Bắt buộc | `docs/acceptance/xemnhanh.md` |
| HANMUC | Hạn mức & cảnh báo tốc độ chi | Hạn mức tháng tổng + danh mục cho chi linh hoạt; `/hanmuc`; cảnh báo 80%/100%; cron 21:00 tốc độ + dự phóng; chống spam | Bắt buộc | `docs/acceptance/hanmuc.md` |
| THUNHAP | Thu nhập & số dư quỹ chung | Một quỹ chung; số dư = đầu kỳ + thu − chi (tính khi đọc); `/sodu`, `/sodu dauky` | Bắt buộc | `docs/acceptance/thunhap.md` |
| CODINH | Chi cố định định kỳ | Mẫu khoản cố định; cron 07:00 gửi nháp, nhắc sau 3 ngày, không trùng; `/codinh` | Bắt buộc | `docs/acceptance/codinh.md` |
| BAOCAO | Báo cáo web | React mobile-first, Cloudflare Access + token HMAC 7 ngày, báo cáo tháng đầy đủ, tổng kết 08:00 ngày 1 | Bắt buộc | `docs/acceptance/baocao.md` |
| SAOLUU | Sao lưu sang R2 | Cron 03:00 xuất NDJSON mọi bảng vào R2, giữ 90 ngày; runbook khôi phục | Bắt buộc | `docs/acceptance/saoluu.md` |
| DANHMUC | Danh mục & bí danh cấu hình | Danh mục chi/thu, từ khoá, bí danh seed qua migration; dùng chung cho parser, hạn mức, báo cáo | Bắt buộc | `docs/acceptance/danhmuc.md` |
| HATANG | Hướng dẫn hạ tầng copy-paste | `docs/dev/setup.md`, `docs/runbook.md`; cron UTC; bỏ component pipeline Python | Bắt buộc | `docs/acceptance/hatang.md` |
| INV | Bất biến nghiệp vụ | Thuộc tính phải đúng với mọi dữ liệu (số dư, tổng báo cáo, idempotent, lịch sử) | Bắt buộc | `docs/acceptance/inv.md` |
| HEALTH | Sức khỏe hệ thống (golden path) | `GET /api/health` + trang trạng thái | Bắt buộc | `docs/acceptance/health.md` |

**Thứ tự giao (mỗi mốc phải dùng thật được trong nhóm):**
1. DUONGONG, HATANG (phần staging), HEALTH, DANHMUC
2. GHICHI + PARSER + `/homnay` (XEMNHANH-01)
3. SUAXOA + LICHSU
4. XEMNHANH còn lại + HANMUC
5. THUNHAP + CODINH
6. BAOCAO + AIPARSE + SAOLUU

## 4. Luồng nghiệp vụ chính

### L1. Ghi khoản chi (GHICHI, PARSER)
1. Thành viên A nhắn trong nhóm: "rau 30k, ck xăng 80k hôm qua".
2. Telegram gọi `POST /api/telegram` kèm header secret. Worker kiểm header, kiểm `update_id` chưa xử lý, kiểm chat_id + user_id thuộc whitelist.
3. Parser tầng 1 tách thành 2 khoản; mỗi khoản có số tiền, loại, người chi, ngày, danh mục, ghi chú và confidence.
4. Nếu thiếu số tiền hoặc confidence thấp và AIPARSE bật: gọi tầng 2; vẫn thất bại thì bot hỏi lại.
5. Bot gửi thẻ xem trước (bản nháp, hết hạn 10 phút) cho mỗi khoản với nút [✅ Lưu] [👤 Người] [🏷 Danh mục] [📅 Ngày] [❌ Huỷ].
6. Thành viên bấm ✅: hệ thống lưu giao dịch (người nhập = A, người chi theo câu), cấp mã ngắn 4 ký tự, ghi lịch sử cùng batch, sửa thẻ thành "Đã lưu <mã>" kèm tình trạng hạn mức danh mục (nếu là chi linh hoạt có hạn mức).
7. Nếu giao dịch làm vượt mốc 80%/100% lần đầu trong tháng: gửi thêm cảnh báo.
- Ngoại lệ: thẻ quá 10 phút → bấm ✅ báo "Thẻ đã hết hạn, nhắn lại"; bấm ✅ hai lần → chỉ lưu một lần; bấm ❌ → thẻ chuyển "Đã huỷ", không lưu gì.

### L2. Sửa/xoá (SUAXOA, LICHSU)
1. Thành viên reply vào tin "Đã lưu" bằng "sửa 70k" (hoặc bấm ✏️, hoặc `/sua <mã> 70k`).
2. Hệ thống kiểm version, cập nhật, tăng version, ghi lịch sử trước/sau.
3. Nếu người sửa khác người chi hoặc người nhập của giao dịch: bot tag người kia kèm "trước → sau".
4. Xoá: bấm 🗑 → bot hỏi xác nhận → bấm xác nhận → xoá mềm, ghi lịch sử; `/hoantac <mã>` trong 30 ngày khôi phục.
- Ngoại lệ: version đã đổi → báo "Giao dịch vừa được sửa bởi <tên>, thử lại"; mã không tồn tại → báo không tìm thấy.

### L3. Cảnh báo hạn mức hằng ngày (HANMUC)
1. Cron 21:00 giờ VN (14:00 UTC): với mỗi danh mục có hạn mức và hạn mức tổng, tính đã tiêu, tốc độ, dự phóng cuối tháng.
2. Danh mục có dự phóng > hạn mức và chưa được báo tốc độ trong 7 ngày: đưa vào 1 tin gộp gửi nhóm.

### L4. Chi cố định (CODINH)
1. Cron 07:00 giờ VN (00:00 UTC): với mỗi mẫu đang bật có ngày đến hạn = hôm nay và chưa có lần phát sinh tháng này: tạo lần phát sinh, gửi nháp.
2. Số tiền cố định → nút [✅ Đã trả]; số tiền thay đổi → bot hỏi số tiền, thành viên reply số tiền, rồi xác nhận.
3. Sau 3 ngày chưa xác nhận: nhắc 1 lần.

### L5. Báo cáo (BAOCAO)
1. Thành viên gõ `/baocao` → bot gửi link `https://chitieu.<domain>/?t=<token>` hết hạn 7 ngày.
2. Mở link: Cloudflare Access yêu cầu OTP email (chỉ 2 email). Web gọi API báo cáo kèm token.
3. 08:00 ngày 1 hằng tháng (01:00 UTC): bot gửi tổng kết tháng trước + link.

### L6. Sao lưu (SAOLUU)
1. Cron 03:00 giờ VN (20:00 UTC hôm trước): đọc mọi bảng D1, ghi `backup/YYYY-MM-DD/<bảng>.ndjson` vào R2, xoá thư mục cũ hơn 90 ngày.

## 5. Dữ liệu

### 5.1 Thực thể chính
| Thực thể | Thuộc tính quan trọng | Ghi chú |
|---|---|---|
| member | id, telegram_user_id, tên hiển thị, vai trò gia đình (chồng/vợ), email báo cáo | Đúng 2 dòng; seed theo cấu hình môi trường |
| alias | member_id, bí danh (đã chuẩn hoá không dấu) | "ck, chồng, anh, bố" / "vk, vợ, em, mẹ" - chờ OQ-6 |
| category | id, tên, loại (chi/thu), thứ tự, đang dùng | Seed qua migration (DANHMUC) |
| category_keyword | category_id, từ khoá không dấu | Parser dùng |
| draft | id, tin nhắn nguồn, người nhập, các trường đã phân tích, trạng thái (chờ/đã lưu/huỷ/hết hạn), expires_at | Thẻ xem trước; hết hạn 10 phút |
| transaction | id, short_code (4 ký tự, duy nhất), kind (chi/thu), amount (INTEGER VND > 0), category_id, spender_id (người chi/người nhận), entered_by_id, txn_date (ngày VN), note, fixed_occurrence_id (null nếu linh hoạt), version, deleted_at, created_at | Chi cố định = có fixed_occurrence_id |
| budget | category_id hoặc null (= tổng), amount, hiệu lực từ tháng | Áp cho mọi tháng đến khi đổi/xoá (OQ-9) |
| alert_sent | loại (moc80/moc100/tocdo), category_id/tổng, tháng, sent_at | Chống spam |
| fixed_template | id, short_code, tên, category_id, due_day, spender_id, amount hoặc null (thay đổi), active | |
| fixed_occurrence | template_id, tháng, trạng thái (chờ/đã trả/bỏ qua), reminded_at, transaction_id | UNIQUE(template_id, tháng) chống trùng |
| opening_balance | amount (số nguyên, có thể âm?), as_of_date | Một giá trị hiện hành; thay đổi có lịch sử |
| change_log | id, entity, entity_id, action (tạo/sửa/xoá/hoàn tác/xác nhận), actor_id, at, before_json, after_json | Ghi cùng `DB.batch` với thay đổi |
| processed_update | update_id, at | Idempotent webhook; dọn sau 7 ngày |
| ai_usage | ngày VN, số lượt | Chỉ khi AIPARSE bật |

### 5.2 Dữ liệu cá nhân
Phân loại theo Luật BVDLCN 2025 + NĐ 356/2025: chỉ có **dữ liệu cá nhân cơ bản**. Không có dữ liệu nhạy cảm theo danh mục luật (không có số tài khoản ngân hàng, CCCD, sinh trắc). Lưu ý: ghi chú tự do và danh mục "Y tế", "Con cái" có thể ngầm chứa thông tin sức khỏe/trẻ em; hệ thống không thu thập có chủ đích, người dùng là chính chủ thể dữ liệu và xử lý cho mục đích gia đình.

| Trường | Loại (cơ bản/nhạy cảm) | Mục đích xử lý | Thời gian lưu | Biện pháp bảo vệ |
|---|---|---|---|---|
| Telegram user_id, tên hiển thị | Cơ bản | Whitelist, ghi người chi/người nhập, tag | Suốt vòng đời hệ thống | Cấu hình qua secrets/vars, không commit giá trị thật |
| Email 2 thành viên | Cơ bản | Cloudflare Access OTP | Suốt vòng đời | Chỉ cấu hình trong Cloudflare Access, không lưu trong repo |
| Giao dịch thu chi (số tiền, ghi chú, ngày, người) | Cơ bản (tài chính gia đình) | Ghi chép, báo cáo, hạn mức | Không tự xoá (xoá mềm giữ lịch sử) | Không log nội dung tin nhắn/số tiền ở production; báo cáo sau Access + token; noindex, no-store |
| Nội dung tin nhắn gốc | Cơ bản | Phân tích câu | Chỉ trong bản nháp, xoá cùng bản nháp sau 7 ngày (mặc định, OQ-12) | Không log; chỉ gửi Workers AI nếu OQ-1 cho phép |
| Bản sao lưu NDJSON | Cơ bản | Khôi phục | 90 ngày | R2 bucket riêng tư, không public |

## 6. Tích hợp bên ngoài
| Hệ thống | Chiều | Phương thức | Tần suất | Xử lý khi lỗi |
|---|---|---|---|---|
| Telegram Bot API (webhook vào) | Telegram → Worker | HTTPS POST `/api/telegram`, header `X-Telegram-Bot-Api-Secret-Token` | Mỗi tin/nút bấm | Sai header → 401, không xử lý; lỗi nội bộ → vẫn trả 200 sau khi ghi `update_id` để Telegram không gửi lại vô hạn (OQ-13); trùng `update_id` → 200, bỏ qua |
| Telegram Bot API (gửi ra) | Worker → Telegram | `sendMessage`, `editMessageText`, `answerCallbackQuery` | Mỗi phản hồi, cron | Thử lại 1 lần khi 5xx/429 (tôn trọng `retry_after` ≤ 5 giây); thất bại ghi log mức lỗi không kèm nội dung |
| Workers AI (binding `AI`) | Worker → Cloudflare | Gọi model instruct miễn phí | Chỉ khi tầng 1 không chắc, ≤ ngưỡng/ngày | Sai schema → thử lại 1 lần → hỏi lại người dùng; vượt ngưỡng → tắt trong ngày |
| R2 (binding `BACKUP`) | Worker → R2 | `put`/`list`/`delete` | 03:00 hằng ngày | Lỗi → gửi tin "Sao lưu thất bại <ngày>" vào nhóm (mặc định, OQ-14) |
| Cloudflare Access | Trình duyệt → Access → Worker | OTP email trên `chitieu.<domain>` | Mỗi phiên | Không qua Access → không tới Worker; `/api/telegram` được loại trừ khỏi Access |
| Cron Triggers | Cloudflare → Worker | `scheduled()` | 20:00, 00:00, 14:00 UTC hằng ngày; 01:00 UTC ngày 1 | Idempotent: chạy lại không tạo trùng |

## 7. Yêu cầu phi chức năng
Lấy từ `nfr-defaults` của dk, điều chỉnh theo ghi chú họp (Cloudflare Workers + D1, free tier, 2 người dùng). Chỉ ghi khác biệt.

| Nhóm | Yêu cầu | Kiểm chứng bằng |
|---|---|---|
| Hiệu năng | Webhook trả 200 trong p95 < 800 ms khi chỉ dùng tầng 1 (để thẻ xem trước tới trong ≤ 2 giây); API báo cáo p95 < 300 ms với 2 năm dữ liệu (~10k giao dịch) | Test thời gian trong vitest với dữ liệu golden; k6 smoke trên staging trong `/dk:ship` |
| Tải | 2 người dùng, ≤ 5k giao dịch/năm; không cần cache hay hàng đợi. Phải nằm trong free tier: ≤ 100k request/ngày Workers, CPU ≤ 10 ms/request trung bình, D1 ≤ 5 GB | Kiểm tra trong `/dk:ship` (CPU time từ observability) |
| Khả dụng | Best-effort theo Cloudflare; `GET /api/health` | AC-HEALTH-01 |
| Sao lưu | Khác mặc định: NDJSON vào R2 hằng đêm, giữ 90 ngày; D1 Time Travel 30 ngày; runbook khôi phục thử vào staging | AC-SAOLUU-* |
| Bảo mật | OWASP ASVS L1; khác mặc định: không có đăng nhập/JWT - xác thực webhook bằng secret header (so sánh thời gian hằng), báo cáo bằng Cloudflare Access + token HMAC-SHA256 hết hạn 7 ngày; header `X-Robots-Tag: noindex`, `Cache-Control: no-store` cho web và API báo cáo; secrets chỉ trong wrangler secrets / GitHub Secrets | Semgrep, gitleaks, test `AC-DUONGONG-*`, `AC-BAOCAO-*` |
| Phân quyền | Khác mặc định: không có RBAC/tenant. Whitelist 1 chat_id + 2 user_id; người lạ bị bỏ qua im lặng | `AC-*` "người lạ" trong mỗi tính năng |
| Audit | Khác mặc định: ghi MỌI tạo/sửa/xoá/hoàn tác/xác nhận trên giao dịch, hạn mức, khoản cố định, số dư đầu kỳ, cùng batch với thay đổi; lưu vĩnh viễn (dữ liệu nhỏ) | AC-LICHSU-*, AC-INV-* |
| Dữ liệu cá nhân | Không log nội dung tin nhắn, số tiền, tên ở production (chỉ update_id, loại lệnh, mã lỗi); không có chức năng xuất/xoá theo yêu cầu chủ thể (2 người là chủ hệ thống, xuất qua bản sao lưu) | Test log ở AC-DUONGONG; review |
| Khả năng bảo trì | Worker TypeScript package-by-feature; parser là hàm thuần (không đọc đồng hồ, không mạng: `now` truyền vào); độ phủ dòng ≥ 70% ở worker | `npm --prefix worker run test -- --run` + coverage |
| Quan sát | Log JSON có `update_id`/`cron`, không PII; Workers observability bật | Kiểm tra trong `/dk:ship` |
| Tương thích | Web: Chrome/Safari mobile 2 phiên bản gần nhất, responsive ≥ 360 px; tiền hiển thị "1.250.000 ₫"; múi giờ Asia/Ho_Chi_Minh | Test định dạng trong web; AC-BAOCAO-* |

## 8. Giả định và ràng buộc
- Golden path `py-ts-cloudflare` của dk, bỏ component pipeline Python; còn `web` (React + Vite) và `worker` (TypeScript, D1).
- Dữ liệu sống chỉ ở D1 (binding `DB`, migration wrangler-seq expand-only). R2 (binding `BACKUP`) chỉ để sao lưu. Workers AI (binding `AI`) chỉ khi AIPARSE được duyệt.
- Tiền VND, số nguyên dương trong mọi bảng (không dùng số thực). Ngày giao dịch là ngày lịch theo Asia/Ho_Chi_Minh.
- 2 môi trường, 2 bot riêng: staging (`*.workers.dev`, nhóm thử nghiệm) và production (`chitieu.<domain>`, nhóm gia đình); mỗi môi trường có secrets riêng (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `REPORT_HMAC_KEY`) và cấu hình `GROUP_CHAT_ID`, `MEMBER_IDS`.
- Staging không có Cloudflare Access (dùng `*.workers.dev`); chỉ token HMAC bảo vệ báo cáo staging, và staging chỉ chứa dữ liệu giả.
- Privacy Mode của bot phải tắt qua @BotFather để bot đọc được mọi tin trong nhóm.
- Cron (cập nhật 2026-12-17): mỗi env đúng 1 Cron Trigger `0 * * * *` (gói Workers Free giới hạn 5 Cron Trigger mỗi tài khoản); `scheduled()` đổi giờ UTC sang giờ VN rồi chạy job đến giờ: 03:00 sao lưu (20:00 UTC hôm trước), 07:00 chi cố định (00:00 UTC), 21:00 tốc độ chi (14:00 UTC), 08:00 ngày 1 tổng kết (01:00 UTC).
- Repo public: không commit dữ liệu thật, `.dev.vars*`, ảnh chụp có số tiền thật.
- Nguồn lực: 1 người, 10 giờ/tuần, bắt đầu 2026-12-21. Ước lượng thô ~90 ngày công cho phần bắt buộc - cần `/dk:estimate --no-quote` và có thể cắt bớt theo OQ-3.
- Quy tắc dự án "không gửi dữ liệu người dùng cho LLM" chặn AIPARSE cho tới khi OQ-1 được chốt.

## 9. Lịch sử thay đổi
| Ngày | Phiên bản | Nội dung | Người duyệt |
|---|---|---|---|
| 2026-12-16 | 0.1 | Bản nháp đầu từ `docs/scope.md` đã chốt | - |
| 2026-12-17 | 0.1 | Cron: mỗi env đúng 1 Cron Trigger `0 * * * *` (gói Free giới hạn 5 trigger mỗi tài khoản, ADR 0004); `scheduled()` đổi giờ UTC sang giờ VN để chọn job | - |
| 2026-12-25 | 0.1 | THUNHAP/INV: `/sodu` số dư và tổng thu chi tháng chỉ tính giao dịch đến hôm nay (giờ VN); chốt OQ-28 | - |
