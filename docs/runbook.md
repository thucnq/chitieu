# Runbook vận hành - chitieu

Cài đặt lần đầu: `docs/dev/setup.md`. Lệnh chạy trong `worker/` trừ khi ghi khác. Lệnh có `--env staging` agent được chạy; lệnh production (không `--env`) là **thao tác người**.

## Bí mật
Không bí mật nào nằm trong repo (repo có thể public). Tài liệu chỉ ghi TÊN, không ghi giá trị.

| Tên | Loại | Nơi lưu | Đặt bằng |
|---|---|---|---|
| `TELEGRAM_BOT_TOKEN` | secret | Cloudflare secret, mỗi env một giá trị | `npx wrangler secret put TELEGRAM_BOT_TOKEN --env staging` |
| `TELEGRAM_WEBHOOK_SECRET` | secret | Cloudflare secret | `openssl rand -hex 32 \| npx wrangler secret put TELEGRAM_WEBHOOK_SECRET --env staging` |
| `REPORT_HMAC_KEY` | secret | Cloudflare secret | `openssl rand -hex 32 \| npx wrangler secret put REPORT_HMAC_KEY --env staging` |
| `GROUP_CHAT_ID`, `MEMBER_IDS`, `MEMBER_NAMES` | cấu hình chứa dữ liệu cá nhân | Cloudflare secret | `npx wrangler secret put <tên> --env staging` |
| `REPORT_EMAILS`, `ACCESS_AUD`, `ACCESS_TEAM_DOMAIN`, `PUBLIC_URL`, `ACCESS_REQUIRED` | cấu hình báo cáo và Access | Cloudflare secret | như trên |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | secret CI | GitHub Secrets | `gh secret set <tên>` |
| Biến chạy cục bộ | giá trị giả | `worker/.dev.vars` (gitignore) | chép từ `worker/.dev.vars.example` |

> TODO(doc): `ADMIN_TOKEN` được khai báo trong `worker/src/env.d.ts` nhưng chưa thấy code nào dùng; xác nhận có cần làm secret và ghi vào bảng trên không.

Production: cùng lệnh, bỏ `--env staging`, người tự chạy.

## Môi trường
- `staging`: `wrangler.jsonc` → `env.staging`, bot và nhóm thử nghiệm. Mỗi commit vào `main` tự chạy `.github/workflows/staging.yml` (test, migrate, deploy, smoke `/api/health`). Deploy tay: workflow `deploy`, chọn `staging`. Agent có thể deploy bằng `/dk:ship staging`.
- Production: cấu hình cấp ngoài cùng, bot và nhóm gia đình, domain `chitieu.<domain>` sau Cloudflare Access.
- Cron: mỗi env đúng 1 Cron Trigger `0 * * * *` (gói free chỉ cho 5 trên cả tài khoản, ADR 0004). `scheduled()` chọn job theo giờ VN: 03:00 sao lưu, 07:00 chi cố định, 21:00 tốc độ chi, 08:00 ngày 1 tổng kết; các giờ khác không làm gì.

## Deploy production (thao tác người)

Cách 1 - GitHub Actions (khuyến nghị): Đường dẫn: GitHub repo → Actions → `deploy` → Run workflow → chọn `production` → người duyệt bấm Approve.

Cách 2 - từ máy (toàn bộ khối dưới là thao tác người, agent không chạy):

```bash
git switch main && git pull
npm --prefix web ci && npm --prefix web run build
cd worker && npm ci
npx wrangler d1 migrations apply DB --remote    # chỉ khi có migration mới, xem mục "Áp migration production"
npx wrangler deploy
curl -sS https://chitieu.<domain>/api/health
```

Sau deploy: gửi `/help` trong nhóm gia đình, bot phải trả lời trong vài giây.

## Rollback

Rollback chỉ quay lại **code**, không quay lại dữ liệu D1 (dữ liệu: xem "Khôi phục bằng D1 Time Travel").

```bash
npx wrangler deployments list --env staging                         # tìm version-id trước đó
bash <plugin>/scripts/deploy-cf.sh staging --rollback <version-id>  # staging
npx wrangler deployments list                                       # production: thao tác người
npx wrangler rollback <version-id>
```

Không rollback qua một migration đã áp nếu code cũ không chạy được với schema mới; migration luôn expand-only nên code cũ thường vẫn chạy.

## Áp migration production

```bash
npx wrangler d1 migrations list DB --env staging --remote   # đã áp ở staging và test xong
```

Production - toàn bộ khối dưới là thao tác người:

```bash
npx wrangler d1 time-travel info chitieu-prod                # ghi lại bookmark/thời điểm trước khi áp
npx wrangler d1 migrations list DB --remote
npx wrangler d1 migrations apply DB --remote
```

Migration trong `worker/migrations/` chỉ thêm (expand-only), không sửa file đã commit. Nếu áp lỗi giữa chừng: không sửa tay bằng `d1 execute`, khôi phục theo "Khôi phục bằng D1 Time Travel" về thời điểm đã ghi rồi sửa migration ở PR mới.

## Khôi phục sao lưu R2 vào staging

### Khôi phục từ sao lưu R2 vào D1 staging

Sao lưu nằm ở `backup/YYYY-MM-DD/<bảng>.ndjson` (ngày VN), giữ 90 ngày. Xem danh sách - Đường dẫn: Cloudflare dashboard → R2 → `chitieu-backup` → `backup/`. Dữ liệu tải về là dữ liệu thật: để ngoài repo, xoá sau khi xong, không commit, không gửi cho ai.

```bash
DAY=2026-12-16
mkdir -p ~/chitieu-restore/$DAY && cd ~/chitieu-restore/$DAY
for t in member member_alias category category_keyword draft fixed_template fixed_occurrence txn budget alert_sent opening_balance change_log processed_update cron_run app_meta; do
  npx --prefix ~/code/chitieu/worker wrangler r2 object get "chitieu-backup/backup/$DAY/$t.ndjson" --file "$t.ndjson" --remote
done
```

Nạp vào D1 staging bằng `tools/restore-backup.mjs` (Node 22, không cần cài gói). Công cụ sinh file SQL từ các file NDJSON, mở đầu bằng `DELETE FROM` từng bảng (theo thứ tự ngược khoá ngoại) để staging chỉ còn dữ liệu của bản sao lưu, không trộn với dữ liệu cũ. Bảng hoặc cột lạ trong file thì công cụ dừng với lỗi, không sinh SQL:

```bash
cd ~/code/chitieu/worker
npx wrangler d1 migrations apply DB --env staging --remote
node ../tools/restore-backup.mjs ~/chitieu-restore/2026-12-16 > ~/chitieu-restore/restore.sql
npx wrangler d1 execute DB --env staging --remote --file ~/chitieu-restore/restore.sql
rm -rf ~/chitieu-restore
```

Khôi phục vào **production** từ R2 là thao tác người, chỉ khi Time Travel không còn đủ (quá 30 ngày): cùng các bước, bỏ `--env staging`.

## D1 Time Travel

### Khôi phục bằng D1 Time Travel

D1 giữ lịch sử 30 ngày, khôi phục cả database về một thời điểm (mọi thay đổi sau thời điểm đó mất).

```bash
npx wrangler d1 time-travel info chitieu-staging --env staging --timestamp=2026-12-16T20:00:00Z
npx wrangler d1 time-travel restore chitieu-staging --env staging --timestamp=2026-12-16T20:00:00Z
# production: thao tác người
npx wrangler d1 time-travel info chitieu-prod --timestamp=2026-12-16T20:00:00Z
npx wrangler d1 time-travel restore chitieu-prod --timestamp=2026-12-16T20:00:00Z
```

Thời điểm ghi theo UTC (giờ VN trừ 7). Lệnh `restore` in ra bookmark trước khi khôi phục: lưu lại để có thể quay ngược lần khôi phục. Kiểm tra cú pháp hiện hành bằng `npx wrangler d1 time-travel --help` trước khi chạy.

## Xoay secret webhook và HMAC

`TELEGRAM_WEBHOOK_SECRET` (khi nghi lộ): đặt giá trị mới rồi **ngay lập tức** đăng ký lại webhook với giá trị đó, nếu không bot im lặng (Worker trả 401).

```bash
NEW=$(openssl rand -hex 32)
printf '%s' "$NEW" | npx wrangler secret put TELEGRAM_WEBHOOK_SECRET --env staging
# rồi làm mục "Đăng ký lại webhook" với WEBHOOK_SECRET="$NEW", xong thì xoá biến:
unset NEW
```

`REPORT_HMAC_KEY`: đặt giá trị mới làm mọi link báo cáo cũ hết hiệu lực; thành viên gõ `/baocao` để lấy link mới.

```bash
openssl rand -hex 32 | npx wrangler secret put REPORT_HMAC_KEY --env staging
```

`TELEGRAM_BOT_TOKEN` (khi lộ): BotFather → `/revoke` → chọn bot → đặt token mới bằng `npx wrangler secret put TELEGRAM_BOT_TOKEN --env staging` → đăng ký lại webhook. Production: thao tác người, bỏ `--env staging`.

## Đăng ký lại webhook

Cần khi đổi domain, xoay `TELEGRAM_WEBHOOK_SECRET`, đổi token bot hoặc `getWebhookInfo` báo URL sai.

```bash
read -rs BOT_TOKEN
read -rs WEBHOOK_SECRET
HOST=chitieu.<domain>     # staging: chitieu-staging.<subdomain>.workers.dev
curl -sS "https://api.telegram.org/bot${BOT_TOKEN}/setWebhook" \
  --data-urlencode "url=https://${HOST}/api/telegram" \
  --data-urlencode "secret_token=${WEBHOOK_SECRET}" \
  --data-urlencode 'allowed_updates=["message","callback_query"]'
curl -sS "https://api.telegram.org/bot${BOT_TOKEN}/getWebhookInfo"
```

## Bot im lặng

Làm theo thứ tự, dừng ở bước tìm ra lỗi:

```bash
read -rs BOT_TOKEN
curl -sS "https://api.telegram.org/bot${BOT_TOKEN}/getWebhookInfo"
```

| Thấy trong `getWebhookInfo` | Nguyên nhân | Xử lý |
|---|---|---|
| `url` rỗng hoặc sai domain | Chưa đăng ký / đổi domain | "Đăng ký lại webhook" |
| `last_error_message` "401 Unauthorized" | Secret webhook lệch giữa Telegram và Worker | Đăng ký lại với đúng `TELEGRAM_WEBHOOK_SECRET` |
| `last_error_message` "403" hoặc trang đăng nhập | Cloudflare Access chặn `/api/telegram` | Kiểm Application "chitieu-webhook" (Bypass) trong `docs/dev/setup.md` |
| `last_error_message` 5xx, `pending_update_count` tăng | Worker lỗi | `npx wrangler tail` (production) / `--env staging`, xem log; rollback nếu do bản mới |
| Không lỗi, `pending_update_count` = 0 | Telegram không gửi tin cho bot | Privacy Mode còn bật, hoặc người gửi/nhóm không nằm trong `MEMBER_IDS`/`GROUP_CHAT_ID` (bot im lặng có chủ đích với người lạ) |

Kiểm Worker còn sống: `curl -sS https://chitieu.<domain>/api/health`. Log không chứa nội dung tin nhắn hay số tiền; chỉ có `update_id` và mã lỗi.

## Vượt free tier

Hạn mức free (kiểm lại trang giá Cloudflare khi nghi ngờ): Workers 100.000 request/ngày và 10 ms CPU/lần gọi; D1 5 triệu dòng đọc, 100.000 dòng ghi/ngày, 5 GB; R2 10 GB, 1 triệu thao tác loại A/tháng; Workers AI 10.000 neurons/ngày.

Đường dẫn: Cloudflare dashboard → Workers & Pages → `chitieu` → Metrics (request, lỗi, CPU time); Storage & Databases → D1 → `chitieu-prod` → Metrics; R2 → Overview; AI → Workers AI → usage.

```bash
npx wrangler tail --format pretty            # production: thao tác người; staging thêm --env staging
npx wrangler d1 info chitieu-prod            # dung lượng, số dòng đọc/ghi gần đây
```

Xử lý:
- Request tăng bất thường: thường do webhook lặp lỗi (Telegram gửi lại khi nhận 5xx). Xem `getWebhookInfo`, sửa lỗi hoặc rollback; Worker luôn trả 200 cho lỗi nghiệp vụ để Telegram không gửi lại.
- CPU vượt 10 ms ở cron sao lưu (lỗi "Exceeded CPU limit" trong log): chia sao lưu theo bảng qua nhiều lần chạy (ADR 0004), không nâng gói khi chưa có ADR mới.
- Workers AI hết lượt: bot tự chuyển về phân tích bằng luật (khi AIPARSE được bật); chờ sang ngày UTC mới.
- Khi vượt hạn mức, Cloudflare trả lỗi cho đến hết ngày UTC; dữ liệu không mất. Không nâng gói trả phí nếu chưa có ADR chứng minh cần.

## Vận hành
- Log thời gian thực: `npx wrangler tail --env staging` (production: bỏ `--env`).
- Xem dữ liệu: `npx wrangler d1 execute DB --env staging --remote --command "select count(*) from txn"`.
- Sao lưu: cron 03:00 VN ghi `backup/<ngày VN>/<bảng>.ndjson` vào R2 `chitieu-backup-staging` (staging) / `chitieu-backup` (production). Kiểm tra bằng `npx wrangler r2 object get` hoặc Cloudflare dashboard → R2.
- API báo cáo `/api/report/*` trả 503 "Thiếu cấu hình báo cáo" khi thiếu `REPORT_HMAC_KEY` hoặc `ACCESS_REQUIRED` có giá trị khác `true`/`false`. Webhook `/api/telegram` trả 503 "Thiếu cấu hình bot" khi thiếu `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_TOKEN`, `GROUP_CHAT_ID` hoặc `MEMBER_IDS`/`MEMBER_NAMES`. Xử lý: đặt secret còn thiếu theo mục "Đặt wrangler secrets theo từng env" trong `docs/dev/setup.md`, rồi kiểm `npx wrangler secret list --env staging` (chỉ hiện tên).
- `/baocao` và tổng kết tháng không gửi link khi thiếu `PUBLIC_URL` (hoặc `REPORT_HMAC_KEY`); đặt `PUBLIC_URL` là gốc công khai của môi trường đó.
