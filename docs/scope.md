# Phạm vi đề xuất - chitieu (Bot chi tiêu gia đình)

> Trạng thái: Nháp - sửa trực tiếp file này (xóa dòng, đổi Ưu tiên, thêm ghi chú), rồi đổi thành "Đã chốt" và chạy lại /dk:spec
> Nguồn: docs/input/ghi-chu-hop.md, docs/input/README.md

| Mã | Tính năng | Mô tả ngắn | Nguồn | Ưu tiên | Cỡ | Hạng mục báo giá |
|---|---|---|---|---|---|---|
| DUONGONG | Khung chạy được | Webhook `/api/telegram` xác thực header secret, idempotent theo `update_id`, whitelist 1 chat_id + 2 user_id (cấu hình), tin lạ bỏ qua không trả lời; `/help`; deploy staging qua GitHub Actions. Mốc giao 1 | ghi-chu-hop.md §4 "duong-ong - Khung chạy được", §5 "idempotent theo update_id" | Bắt buộc | M | - |
| GHICHI | Ghi giao dịch bằng câu tự nhiên | Thẻ xem trước + nút Lưu/Người/Danh mục/Ngày/Huỷ, chỉ lưu khi bấm ✅, thẻ hết hạn 10 phút; lưu hộ (người chi khác người nhập); một tin nhiều khoản; sau khi lưu hiện tình trạng hạn mức danh mục. Dữ liệu thu chi gia đình: dữ liệu cá nhân cơ bản | ghi-chu-hop.md §4 "ghi-chi", §2 "Không bao giờ tự lưu khi chưa xác nhận" | Bắt buộc | L | - |
| PARSER | Phân tích câu - tầng 1 rule-based | Hàm thuần: số tiền (50k, 1tr2, 2 lít, 500 cành...), loại thu/chi, người theo bí danh, ngày tương đối, danh mục theo từ khoá, so khớp không dấu, confidence từng trường; bộ test ≥ 60 câu | ghi-chu-hop.md §4 "parser - Tầng 1 rule-based", "Bộ test ≥ 60 câu thật" | Bắt buộc | L | - |
| AIPARSE | Phân tích câu - tầng 2 Workers AI | Chỉ gọi khi thiếu số tiền/confidence thấp; few-shot, ép JSON, validate schema, thử lại 1 lần rồi hỏi lại; đếm lượt/ngày trong D1, vượt ngưỡng thì tắt trong ngày. Lưu ý: nội dung tin nhắn gửi tới Workers AI (cùng tài khoản Cloudflare) - cần chủ dự án xác nhận không vi phạm quy tắc "không gửi dữ liệu người dùng cho LLM" | ghi-chu-hop.md §4 "Tầng 2 LLM fallback MIỄN PHÍ"; §6 mốc 6 | Tùy chọn | M | - |
| SUAXOA | Sửa/xoá giao dịch | Reply "sửa 70k/người/danh mục/ngày", nút ✏️, `/sua <mã>`; xoá mềm có xác nhận lần 2, `/hoantac` trong 30 ngày; mã ngắn 4 ký tự; optimistic lock theo version; tag người kia khi sửa/xoá giao dịch của họ | ghi-chu-hop.md §4 "sua-xoa", §3 "bot tag B kèm thay đổi trước → sau" | Bắt buộc | M | - |
| LICHSU | Lịch sử thay đổi | Ghi ai/lúc nào/trước/sau cho mọi tạo/sửa/xoá/hoàn tác/xác nhận trên giao dịch, hạn mức, khoản cố định, số dư đầu kỳ, cùng batch với thay đổi; `/lichsu <mã>`, `/lichsu` 20 thay đổi gần nhất | ghi-chu-hop.md §4 "lich-su" | Bắt buộc | S | - |
| XEMNHANH | Xem nhanh trong Telegram | `/homnay`, `/tuan`, `/thang [MM/YYYY]`, `/cuatoi`, `/tim <từ khoá>`, `/help` (`/homnay` giao sớm ở mốc 2) | ghi-chu-hop.md §4 "xem-nhanh", §6 "+ /homnay" | Bắt buộc | M | - |
| HANMUC | Hạn mức & cảnh báo tốc độ chi | Hạn mức tháng tổng + theo danh mục (chỉ chi linh hoạt); lệnh `/hanmuc`; cảnh báo tức thì mốc 80%/100%; cron 21:00 tính tốc độ + dự phóng, tin gộp; chống spam 1 lần/mốc/tháng, 1 lần/tuần/danh mục | ghi-chu-hop.md §4 "han-muc" | Bắt buộc | M | - |
| THUNHAP | Thu nhập & số dư quỹ chung | Một quỹ chung, thu nhập ghi người nhận; số dư = đầu kỳ + thu − chi (tính, không lưu rời); `/sodu`, `/sodu dauky <số tiền> <ngày>` có lịch sử | ghi-chu-hop.md §4 "thu-nhap-so-du" | Bắt buộc | S | - |
| CODINH | Chi cố định định kỳ | Mẫu khoản cố định (số tiền cố định hoặc thay đổi mỗi tháng); cron 07:00 gửi nháp, nhắc sau 3 ngày, không tạo trùng khi cron chạy lại; không tính vào hạn mức linh hoạt; `/codinh` them/sua/tat/xoa | ghi-chu-hop.md §4 "chi-co-dinh" | Bắt buộc | M | - |
| BAOCAO | Báo cáo web | React mobile-first; Cloudflare Access (2 email) + link token HMAC 7 ngày qua `/baocao`; noindex, no-store; thu-chi-tiết kiệm, số dư, cố định vs linh hoạt, hạn mức xanh/vàng/đỏ, theo danh mục/người/ngày + đường hạn mức luỹ kế, xu hướng 6 tháng, top 10, bảng lọc, tab lịch sử; cron 08:00 ngày 1 gửi tổng kết tháng | ghi-chu-hop.md §4 "bao-cao" | Bắt buộc | L | - |
| SAOLUU | Sao lưu sang R2 | Cron 03:00 xuất toàn bộ bảng D1 ra NDJSON vào R2 `backup/YYYY-MM-DD/<bảng>.ndjson`, giữ 90 ngày; runbook khôi phục vào D1 staging + D1 Time Travel | ghi-chu-hop.md §4 "sao-luu" | Bắt buộc | S | - |
| DANHMUC | Danh mục & bí danh cấu hình | Danh sách danh mục chi/thu + từ khoá + bí danh người lưu dạng dữ liệu cấu hình (seed qua migration), parser và báo cáo dùng chung; không có lệnh quản lý trong Telegram ở bản đầu | suy luận: §8 còn mở danh mục và bí danh, parser/hạn mức/báo cáo đều phụ thuộc danh sách này | Bắt buộc | S | - |
| HATANG | Hướng dẫn hạ tầng copy-paste | `docs/dev/setup.md` + `docs/runbook.md`: tạo 2 bot, tắt Privacy Mode, D1, R2, Workers AI, secrets, Cloudflare Access, custom domain, đăng ký webhook, cron UTC; bỏ component pipeline Python khỏi stack | ghi-chu-hop.md §1 "phải có hướng dẫn copy-paste trong docs/dev/setup.md và docs/runbook.md", §5 "bỏ component pipeline Python" | Bắt buộc | S | - |

## Có sẵn trong golden path (không tính điểm)
- `GET /api/health` và trang trạng thái (AC-HEALTH-01/02); AC-HEALTH-03 thuộc pipeline Python sẽ bỏ cùng component pipeline.
- Lỗi RFC 9457 problem+json, D1 qua `prepare().bind()`, migration wrangler-seq expand-only.
- CI/CD GitHub Actions lên Cloudflare Workers, môi trường staging, Worker phục vụ static assets của web React.
- Không dùng: đăng nhập email/Google, phân quyền vai trò, đa tenant (2 người ngang quyền, xác thực bằng whitelist Telegram + Cloudflare Access).

## Đối chiếu báo giá
Chưa có báo giá - dự án cá nhân, chạy `/dk:estimate --no-quote` sau khi chốt phạm vi.
Ước lượng thô theo cỡ (S=2, M=7, L=15 ngày công) cho tính năng bắt buộc: 3 L + 5 M + 5 S ≈ 90 ngày công; với 10 giờ/tuần (~1,25 ngày công/tuần) là khoảng 72 tuần - rất lớn so với nguồn lực, nên cân nhắc cắt hoặc đơn giản hoá (vd BAOCAO chỉ giữ vài biểu đồ chính, HANMUC bỏ cảnh báo tốc độ ở bản đầu). Đây chỉ là kiểm tra thô.

## Cần hỏi trước khi chốt phạm vi
1. AIPARSE: gửi nội dung tin nhắn chi tiêu tới Workers AI có chấp nhận được không? (quy tắc dự án: "Never send user data to an LLM") - nếu không, bỏ hẳn tầng 2 và hỏi lại người dùng khi parser tầng 1 không chắc.
2. DANHMUC: có cần lệnh Telegram để thêm/sửa danh mục, từ khoá, bí danh không, hay sửa qua migration là đủ?
3. BAOCAO: cần đủ toàn bộ biểu đồ ở bản đầu, hay giao trước phần tổng kết tháng + theo danh mục + bảng chi tiết, còn lại để sau?
4. Ghi giao dịch có cần trường ghi chú tự do (vd "rau" là mô tả) để `/tim` tìm được không? (đề xuất: có, lưu phần chữ còn lại sau khi tách số tiền/người/ngày).
