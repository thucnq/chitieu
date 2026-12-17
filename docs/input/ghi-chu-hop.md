# Ghi chú yêu cầu - chitieu (Bot chi tiêu gia đình)

> Dự án cá nhân, không có khách hàng, không báo giá (/dk:estimate --no-quote). Người dùng: 2 vợ chồng. Chủ dự án tự viết/duyệt AC.
> Slug repo: chitieu. Domain: chitieu.<domain> (production), staging dùng *.workers.dev.
> Nguồn lực: 1 người, 10 giờ/tuần, bắt đầu 2026-12-21.

## 1. Bối cảnh
- Gia đình 2 người (chồng + vợ) cần ghi chép thu chi nhanh, xem báo cáo, đặt hạn mức.
- UI chính: một nhóm chat Telegram gồm 2 người + bot. UI phụ: trang báo cáo web tại chitieu.<domain>.
- Code: GitHub repo PUBLIC, CI/CD bằng GitHub Actions lên Cloudflare Workers.
- Chi phí: 0đ - chỉ dùng free tier (Workers, D1, R2, Workers AI, Cloudflare Access, GitHub Actions).
- Múi giờ Asia/Ho_Chi_Minh. Tiền VND, số nguyên.
- Chủ dự án là backend engineer (Java/Go), KHÔNG có kinh nghiệm DevOps: mọi bước hạ tầng (tạo 2 bot, D1, R2, Workers AI, secrets, Cloudflare Access, custom domain, đăng ký webhook) phải có hướng dẫn copy-paste trong docs/dev/setup.md và docs/runbook.md.

## 2. Nguyên tắc sản phẩm (ưu tiên khi đánh đổi)
1. Ghi 1 khoản chi trong ≤ 5 giây bằng câu tự nhiên tiếng Việt.
2. Không bao giờ tự lưu khi chưa xác nhận - số liệu sai một lần là cả nhà mất niềm tin.
3. Minh bạch hơn phân quyền: 2 người ngang quyền nhưng mọi thay đổi đều có lịch sử và được thông báo.

## 3. Thành viên & quyền
- Đúng 2 thành viên, NGANG QUYỀN: tạo/sửa/xoá MỌI giao dịch, hạn mức, khoản cố định, số dư đầu kỳ.
- Bot chỉ phục vụ đúng 1 chat_id nhóm + 2 user_id (cấu hình, không hardcode). Tin từ nơi khác: bỏ qua, không trả lời.
- Khi A sửa/xoá giao dịch do B chi hoặc B nhập → bot tag B kèm thay đổi trước → sau.

## 4. Tính năng (slug cho docs/acceptance/)
### duong-ong - Khung chạy được
- Webhook /api/telegram nhận update, whitelist, trả lời /help; /api/health; deploy staging qua Actions.

### ghi-chi - Ghi giao dịch bằng câu tự nhiên
- Nhắn trong nhóm, vd "rau 30k", "ck đổ xăng 200k hôm qua", "rau 30k, thịt 120k, ck xăng 80k".
- Bot trả thẻ xem trước + nút [✅ Lưu] [👤 Người] [🏷 Danh mục] [📅 Ngày] [❌ Huỷ]; chỉ lưu khi bấm ✅; thẻ hết hạn sau 10 phút.
- "Lưu hộ": người chi khác người nhập. Vợ nhắn "ck đổ xăng 200k" → người chi = chồng, người nhập = vợ. Mặc định người chi = người gửi.
- Một tin nhiều khoản → nhiều giao dịch, mỗi khoản người chi riêng.
- Sau khi lưu khoản chi linh hoạt: hiện tình trạng hạn mức danh mục đó (vd "Đi chợ: 2,1tr / 3tr · 70%").

### parser - Phân tích câu → trường (hàm thuần, test kỹ nhất)
- Tầng 1 rule-based (không tốn quota):
  - Số tiền: "50k", "50 nghìn/ngàn", "1tr2"=1.200.000, "1tr250", "1,5 triệu", "1.5tr", "200.000", "200,000", "2 lít"/"2 củ"=2 triệu, "500 cành"=500k.
  - Loại: chi (mặc định) | thu ("lương", "thưởng", "nhận", "được trả", "thu").
  - Người: theo bí danh (chồng/anh/ck/bố; vợ/em/vk/mẹ...), so khớp không dấu.
  - Ngày: "hôm nay/qua/kia", "tối qua", "thứ 2 tuần trước", "15/12"; mặc định hôm nay giờ VN.
  - Danh mục theo từ khoá, so khớp không dấu.
  - Trả confidence cho từng trường.
- Tầng 2 LLM fallback MIỄN PHÍ, chỉ gọi khi thiếu số tiền hoặc confidence thấp: Workers AI (binding AI, model instruct miễn phí đang hỗ trợ), few-shot tiếng Việt, ép JSON, validate schema; sai → thử lại 1 lần → thất bại thì hỏi lại người dùng. Đếm lượt gọi/ngày trong D1; vượt ngưỡng an toàn thì tắt tầng 2 trong ngày.
- Bộ test ≥ 60 câu thật, gồm câu mơ hồ, nhiều khoản, viết tắt, không dấu.

### sua-xoa - Sửa/xoá (kể cả hộ người kia)
- Reply vào tin "đã lưu" của bot: "sửa 70k", "sửa người vợ", "sửa danh mục y tế", "sửa ngày 14/12"; hoặc nút ✏️; hoặc /sua <mã ngắn> ...
- Xoá: nút 🗑 → xác nhận lần 2 → xoá mềm; /hoantac <mã ngắn> trong 30 ngày.
- Mỗi giao dịch có mã ngắn 4 ký tự để gõ lệnh. Sửa đồng thời: optimistic lock bằng version.

### lich-su - Lịch sử thay đổi
- Mọi tạo/sửa/xoá/hoàn tác/xác nhận trên giao dịch, hạn mức, khoản cố định, số dư đầu kỳ đều ghi: ai, lúc nào, trước, sau (ghi cùng batch với thay đổi).
- /lichsu <mã ngắn>: lịch sử 1 giao dịch. /lichsu: 20 thay đổi gần nhất.

### xem-nhanh - Xem nhanh trong Telegram
- /homnay, /tuan, /thang [MM/YYYY], /cuatoi (khoản tôi chi), /tim <từ khoá>, /help.

### han-muc - Hạn mức & cảnh báo theo tốc độ chi
- Hạn mức theo tháng dương lịch: tổng tháng (tuỳ chọn) + theo danh mục. Chỉ áp cho chi LINH HOẠT.
- Lệnh: /hanmuc (xem, có thanh tiến độ ký tự), /hanmuc <danh mục> <số tiền>, /hanmuc tong <số tiền>, /hanmuc xoa <danh mục>.
- Cảnh báo tức thì khi một giao dịch làm vượt mốc 80% hoặc 100%.
- Hằng ngày 21:00: tốc độ = %đã tiêu ÷ %tháng đã qua; dự phóng cuối tháng = đã tiêu ÷ số ngày đã qua × số ngày của tháng. Dự phóng > hạn mức → 1 tin gộp, vd "⚠️ Đi chợ: đã tiêu 70% khi tháng mới qua 40%. Cứ đà này cuối tháng vượt ~1,2tr."
- Chống spam: mỗi mốc/danh mục báo 1 lần/tháng; cảnh báo tốc độ tối đa 1 lần/tuần/danh mục.

### thu-nhap-so-du - Thu nhập & số dư quỹ chung
- MỘT quỹ chung duy nhất (không tách ví, không tách tiền riêng). Thu nhập gộp chung nhưng vẫn ghi ai nhận.
- Số dư = số dư đầu kỳ + tổng thu − tổng chi (tính từ dữ liệu, không lưu số dư rời).
- /sodu: số dư hiện tại + thu/chi tháng này. /sodu dauky <số tiền> <ngày>: đặt số dư đầu kỳ (có lịch sử).

### chi-co-dinh - Chi cố định định kỳ
- Mẫu: tên, danh mục, ngày đến hạn trong tháng, người chi, số tiền cố định HOẶC "thay đổi mỗi tháng" (điện, nước).
- 07:00 ngày đến hạn: bot gửi nháp. Số tiền cố định → [✅ Đã trả]; số tiền thay đổi → hỏi số tiền. Chưa xác nhận sau 3 ngày → nhắc 1 lần. Không tạo trùng nếu cron chạy lại.
- Không tính vào hạn mức linh hoạt nhưng có trong báo cáo và số dư.
- Lệnh: /codinh, /codinh them ..., /codinh sua|tat|xoa <mã>.

### bao-cao - Báo cáo web
- Web React của golden path (Worker phục vụ static assets), mobile-first, tiếng Việt, tiền dạng "1.250.000 ₫".
- Bảo vệ 2 lớp: Cloudflare Access (OTP email, chỉ 2 email) trên chitieu.<domain> + link có token ký HMAC hết hạn 7 ngày lấy qua /baocao. Webhook /api/telegram nằm ngoài Access (xác thực bằng secret header). Header noindex, no-store.
- Nội dung theo tháng: Thu – Chi – Tiết kiệm và tỷ lệ tiết kiệm so với tháng trước; số dư quỹ; chi cố định vs linh hoạt; hạn mức từng danh mục (xanh/vàng/đỏ theo tốc độ); chi theo danh mục; theo người; theo ngày kèm đường hạn mức luỹ kế; xu hướng thu/chi 6 tháng; top 10 khoản lớn; bảng chi tiết có lọc; tab lịch sử thay đổi.
- 08:00 ngày 1 hằng tháng: bot gửi tổng kết tháng trước + link báo cáo.

### sao-luu - Sao lưu sang R2
- 03:00 hằng đêm: Worker đọc toàn bộ bảng D1, ghi NDJSON vào R2 (binding BACKUP, prefix backup/YYYY-MM-DD/<bảng>.ndjson), giữ 90 ngày.
- Runbook: cách khôi phục từ bản sao lưu vào D1 staging để thử, và cách dùng D1 Time Travel cho sự cố trong 30 ngày.

## 5. Ràng buộc kỹ thuật
- Golden path py-ts-cloudflare của dk; bỏ component pipeline Python.
- Dữ liệu sống: D1 (binding DB, migration wrangler-seq, expand-only). R2: chỉ sao lưu. Workers AI: binding AI.
- Webhook Telegram: xác thực header X-Telegram-Bot-Api-Secret-Token; idempotent theo update_id.
- 2 bot riêng: bot staging (nhóm thử nghiệm) và bot production (nhóm gia đình); mỗi env có secrets riêng.
- Bí mật (token bot, webhook secret, khoá HMAC) chỉ ở wrangler secrets / GitHub Secrets. Repo public: tuyệt đối không commit dữ liệu thật, .dev.vars, ảnh chụp có số tiền thật.
- Không log nội dung tin nhắn hay số tiền ở production.
- Cron Triggers (giờ VN, khai báo theo UTC): 03:00 sao lưu, 07:00 nháp chi cố định, 21:00 kiểm tra hạn mức, 08:00 ngày 1 tổng kết tháng.
- Bot trong nhóm cần tắt Privacy Mode qua @BotFather (ghi vào setup.md).

## 6. Thứ tự ưu tiên giao (mỗi mốc phải dùng thật được trong nhóm)
1. duong-ong
2. ghi-chi + parser (tầng 1) + /homnay
3. sua-xoa + lich-su
4. xem-nhanh + han-muc
5. thu-nhap-so-du + chi-co-dinh
6. bao-cao + parser tầng 2 + sao-luu

## 7. Ngoài phạm vi
- Nhiều ví/tài khoản, đa tiền tệ, đồng bộ ngân hàng, OCR hoá đơn, app di động riêng, nhiều hơn 2 người dùng.

## 8. Câu hỏi còn mở
- Danh mục chi/thu cuối cùng (đề xuất: Ăn uống, Đi chợ, Xăng xe, Điện nước & Internet, Con cái, Y tế, Mua sắm, Hiếu hỉ, Nhà cửa, Khác / Lương, Thưởng, Freelance, Đầu tư, Khác).
- Bí danh thực tế hai vợ chồng gọi nhau trong nhóm.
- Ngày bắt đầu và giá trị số dư đầu kỳ.
