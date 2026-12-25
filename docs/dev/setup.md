# Cài đặt hạ tầng và máy dev - chitieu

Hướng dẫn cho người chưa làm DevOps: làm lần lượt từ trên xuống, mỗi mục là lệnh copy-paste hoặc đường dẫn giao diện.
Chạy lệnh trong WSL2 Ubuntu (repo ở `~/code/…`, không ở `/mnt/c`), từ thư mục gốc repo trừ khi ghi khác.

Quy ước:
- Có 2 môi trường, mỗi môi trường một bot, một D1, một R2 bucket, một bộ secrets: **staging** (`*.workers.dev`, nhóm Telegram thử nghiệm) và **production** (`chitieu.<domain>`, nhóm gia đình).
- Tài liệu chỉ ghi TÊN biến. Giá trị thật (token, chat_id, user_id, email) chỉ nằm trong Cloudflare secrets, GitHub Secrets hoặc trình quản lý mật khẩu của bạn, không bao giờ trong repo, issue hay ảnh chụp màn hình.
- Lệnh có `--env staging` agent được chạy. Lệnh production (không có `--env`) là **thao tác người**.

Chuẩn bị máy (một lần):

```bash
# Node 22, rồi cài phụ thuộc
npm --prefix worker ci && npm --prefix web ci
npx --prefix worker wrangler login      # mở trình duyệt, đăng nhập tài khoản Cloudflare
```

## Tạo 2 bot qua @BotFather (staging, production)

Trong Telegram, mở chat với `@BotFather`:

```text
/newbot
  Tên hiển thị: Chi tiêu (staging)
  Username:     <tên-bot>_staging_bot
/newbot
  Tên hiển thị: Chi tiêu
  Username:     <tên-bot>_bot
```

BotFather trả về token cho từng bot. Lưu ngay vào trình quản lý mật khẩu với nhãn `TELEGRAM_BOT_TOKEN (staging)` và `TELEGRAM_BOT_TOKEN (production)`. Không dán token vào chat, issue hay file trong repo.

## Tắt Privacy Mode

Bot phải đọc được mọi tin trong nhóm (không chỉ lệnh `/…`), nên tắt Privacy Mode cho **cả hai** bot:

```text
/setprivacy
  chọn bot → Disable
```

Kiểm tra: `/mybots` → chọn bot → Bot Settings → Group Privacy phải ghi "Privacy mode is disabled". Nếu bot đã ở trong nhóm trước khi tắt, xoá bot khỏi nhóm rồi thêm lại để Telegram áp thay đổi.

## Thêm bot vào nhóm, lấy chat_id và user_id

1. Tạo nhóm Telegram (nhóm thử cho staging, nhóm gia đình cho production), thêm 2 thành viên và bot tương ứng.
2. Mỗi người gửi 1 tin bất kỳ vào nhóm.
3. Lấy id bằng `getUpdates` (chỉ chạy được khi bot **chưa** đăng ký webhook; nếu đã đăng ký, chạy dòng `deleteWebhook` trước rồi đăng ký lại ở mục "Đăng ký webhook"):

```bash
read -rs BOT_TOKEN   # dán token của bot, Enter (không hiện ra màn hình, không lưu vào history)
curl -sS "https://api.telegram.org/bot${BOT_TOKEN}/deleteWebhook"
curl -sS "https://api.telegram.org/bot${BOT_TOKEN}/getUpdates" \
  | python3 -c 'import json,sys; [print("chat", u["message"]["chat"]["id"], "user", u["message"]["from"]["id"], u["message"]["from"].get("first_name","")) for u in json.load(sys.stdin)["result"] if "message" in u]'
```

- `chat` là số âm (ví dụ dạng `-100…`): đó là giá trị cho `GROUP_CHAT_ID`.
- `user` là id của từng người: ghép thành `MEMBER_IDS` theo thứ tự **chồng, vợ**, cách nhau bằng dấu phẩy.
- Tên gọi của 2 người cho `MEMBER_NAMES`, cùng thứ tự, cách nhau bằng dấu phẩy.

Ghi các giá trị vào trình quản lý mật khẩu, không ghi vào repo.

## Tạo D1 staging và production

```bash
cd worker
npx wrangler d1 create chitieu-staging
npx wrangler d1 create chitieu-prod
```

Mỗi lệnh in ra `database_id`. Chép vào `worker/wrangler.jsonc`: `chitieu-prod` vào `d1_databases` ở cấp ngoài cùng, `chitieu-staging` vào `env.staging.d1_databases`. `database_id` không phải bí mật, commit được.
`chitieu-staging` đã có `database_id` trong repo. Production còn giá trị placeholder `00000000-0000-0000-0000-000000000000`: phải thay bằng id thật trước khi deploy production.

Áp schema:

```bash
cd worker
npx wrangler d1 migrations apply DB --env staging --remote   # agent/người đều chạy được
npx wrangler d1 migrations apply DB --remote                 # production: thao tác người
```

## Tạo R2 bucket sao lưu

```bash
cd worker
npx wrangler r2 bucket create chitieu-backup-staging
npx wrangler r2 bucket create chitieu-backup
```

Tên bucket đã khai trong `wrangler.jsonc` (binding `BACKUP`). Bucket để riêng tư: **không** bật "Public access" hay `r2.dev`.
Đường dẫn: Cloudflare dashboard → R2 Object Storage → chọn bucket → Settings → Public access phải là "Not allowed".
Nếu tài khoản chưa dùng R2 lần nào, dashboard yêu cầu bật R2 (gói free, có thể phải nhập phương thức thanh toán dù không bị tính phí trong hạn mức free).

## Bật Workers AI

Không cần tạo tài nguyên: binding `AI` trong `wrangler.jsonc` là đủ. Kiểm tra tài khoản đã bật Workers AI:
Đường dẫn: Cloudflare dashboard → AI → Workers AI → (nếu có nút) Get started.
Hạn mức free là 10.000 neurons/ngày; tính năng phân tích bằng AI còn chờ chốt OQ-1 (`docs/open-questions.md`).

## Đặt wrangler secrets theo từng env

Mỗi môi trường một bộ riêng. Lệnh hỏi giá trị qua bàn phím, giá trị không vào history:

```bash
cd worker
for name in TELEGRAM_BOT_TOKEN TELEGRAM_WEBHOOK_SECRET REPORT_HMAC_KEY GROUP_CHAT_ID MEMBER_IDS MEMBER_NAMES REPORT_EMAILS ACCESS_AUD ACCESS_TEAM_DOMAIN PUBLIC_URL ACCESS_REQUIRED; do
  npx wrangler secret put "$name" --env staging
done
# production: thao tác người, cùng vòng lặp nhưng bỏ --env staging
```

| Tên | Giá trị |
|---|---|
| `TELEGRAM_BOT_TOKEN` | token BotFather của bot thuộc môi trường đó |
| `TELEGRAM_WEBHOOK_SECRET` | chuỗi ngẫu nhiên, chỉ gồm `A-Z a-z 0-9 _ -`: tạo bằng `openssl rand -hex 32` |
| `REPORT_HMAC_KEY` | chuỗi ngẫu nhiên: `openssl rand -hex 32` |
| `GROUP_CHAT_ID` | id nhóm (số âm) từ mục trên |
| `MEMBER_IDS` | 2 user_id, thứ tự chồng, vợ, cách nhau dấu phẩy |
| `MEMBER_NAMES` | 2 tên gọi, cùng thứ tự |
| `REPORT_EMAILS` | 2 email được xem báo cáo, cách nhau dấu phẩy |
| `PUBLIC_URL` | gốc link báo cáo, vd `https://chitieu.<domain>` (staging: `https://chitieu-staging.<subdomain>.workers.dev`); thiếu thì `/baocao` và tổng kết tháng không gửi link |
| `ACCESS_REQUIRED` | production: `true` (bắt buộc kiểm JWT Cloudflare Access); staging: `false`; giá trị khác thì API báo cáo trả 503 |
| `ACCESS_AUD`, `ACCESS_TEAM_DOMAIN` | lấy ở mục "Cấu hình Cloudflare Access" (staging có thể bỏ trống nếu không bật Access) |

Kiểm tra (chỉ hiện tên, không hiện giá trị): `npx wrangler secret list --env staging`.

## Đặt GitHub Secrets cho Actions

Workflow deploy cần 2 secret. Tạo API token tại:
Đường dẫn: Cloudflare dashboard → My Profile → API Tokens → Create Token → mẫu "Edit Cloudflare Workers" (thêm quyền D1 Edit).
Account ID ở: Cloudflare dashboard → Workers & Pages → cột phải "Account ID".

```bash
gh secret set CLOUDFLARE_API_TOKEN      # dán token khi được hỏi
gh secret set CLOUDFLARE_ACCOUNT_ID
```

Hoặc: Đường dẫn: GitHub repo → Settings → Secrets and variables → Actions → New repository secret.
Environment `production` (Settings → Environments) bật "Required reviewers" để deploy production luôn cần người duyệt.

Mỗi commit vào `main` chạy `.github/workflows/staging.yml`: test worker + web, áp migration và deploy `--env staging`, rồi gọi `/api/health` staging. Bước smoke cần biến (không phải secret) `STAGING_URL`, ví dụ `https://chitieu-staging.<subdomain>.workers.dev`:

```bash
gh variable set STAGING_URL --body "https://chitieu-staging.<subdomain>.workers.dev"
```

## Cấu hình Cloudflare Access

Chỉ 2 email trong gia đình được mở trang báo cáo; webhook Telegram phải đi qua không bị chặn.

Đường dẫn: Cloudflare dashboard → Zero Trust → Access → Applications → Add an application → Self-hosted.
1. Application 1 "chitieu": domain `chitieu.<domain>`; policy **Allow**, Include → Emails → 2 email (giống `REPORT_EMAILS`); phương thức đăng nhập One-time PIN.
2. Application 2 "chitieu-webhook": domain `chitieu.<domain>`, path `/api/telegram`; policy **Bypass**, Include → Everyone. Như vậy `/api/telegram` được loại trừ khỏi Access (Telegram không đăng nhập được), Worker tự kiểm header secret.
3. Mở Application 1 → Overview: chép "Application Audience (AUD) Tag" làm `ACCESS_AUD`. `ACCESS_TEAM_DOMAIN` là `<team>.cloudflareaccess.com` (Zero Trust → Settings → Custom Pages → Team domain).

Kiểm tra từ máy không đăng nhập:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://chitieu.<domain>/api/report/meta   # 302 sang trang đăng nhập Access
curl -sS -o /dev/null -w '%{http_code}\n' -X POST https://chitieu.<domain>/api/telegram  # 401 từ Worker (không bị Access chặn)
```

## Gắn custom domain

Production dùng tên miền riêng (domain đã thêm vào Cloudflare).
Đường dẫn: Cloudflare dashboard → Workers & Pages → `chitieu` → Settings → Domains & Routes → Add → Custom domain → `chitieu.<domain>`.
Staging giữ `chitieu-staging.<subdomain>.workers.dev`. Sau khi gắn domain, tắt `workers.dev` của production (cùng trang, mục workers.dev → Disable) để không ai vào vòng qua Access.

```bash
curl -sS https://chitieu.<domain>/api/health    # {"status":"ok",...}
```

## Đăng ký webhook

Làm cho từng môi trường sau khi deploy, dùng đúng token và `TELEGRAM_WEBHOOK_SECRET` của môi trường đó:

```bash
read -rs BOT_TOKEN        # token BotFather của môi trường
read -rs WEBHOOK_SECRET   # cùng giá trị đã đặt cho TELEGRAM_WEBHOOK_SECRET
HOST=chitieu.<domain>     # staging: chitieu-staging.<subdomain>.workers.dev
curl -sS "https://api.telegram.org/bot${BOT_TOKEN}/setWebhook" \
  --data-urlencode "url=https://${HOST}/api/telegram" \
  --data-urlencode "secret_token=${WEBHOOK_SECRET}" \
  --data-urlencode 'allowed_updates=["message","callback_query"]' \
  --data-urlencode "drop_pending_updates=true"
curl -sS "https://api.telegram.org/bot${BOT_TOKEN}/getWebhookInfo"   # url đúng, last_error_message trống
```

`secret_token` được Telegram gửi lại trong header `X-Telegram-Bot-Api-Secret-Token` ở mỗi lần gọi; Worker trả 401 nếu sai. `allowed_updates` chỉ nhận tin nhắn và bấm nút.

## Chạy cục bộ

```bash
npm --prefix worker run migrate:local                        # D1 cục bộ từ worker/migrations
npm --prefix web run build && npm --prefix worker run dev    # http://localhost:8787 (API + web)
npm --prefix web run dev                                     # http://localhost:5173 (hot reload, /api → 8787)
```

Biến chạy cục bộ nằm trong `worker/.dev.vars` (gitignore, chép từ `worker/.dev.vars.example`), tự điền bằng giá trị **giả** của bot staging; không commit file này.
Giả lập Telegram gọi webhook:

```bash
read -rs WEBHOOK_SECRET
curl -sS -X POST http://localhost:8787/api/telegram \
  -H 'Content-Type: application/json' \
  -H "X-Telegram-Bot-Api-Secret-Token: ${WEBHOOK_SECRET}" \
  -d '{"update_id":1,"message":{"message_id":1,"date":0,"chat":{"id":-1,"type":"group"},"from":{"id":1,"is_bot":false,"first_name":"Test"},"text":"/help"}}'
```

Kiểm tra như CI: `npm --prefix worker run typecheck && npx --prefix worker vitest run` (cùng với web: `npm --prefix web run typecheck && npx --prefix web vitest run`), hoặc `bash <plugin>/scripts/dk-check.sh quick`.

npm ≥ 11 chặn script cài đặt mặc định: cảnh báo `install-scripts` cho `workerd`/`esbuild` không làm hỏng test. Nếu `wrangler dev` báo thiếu binary, chạy `npm --prefix worker install-scripts approve workerd esbuild` (kiểm tra cú pháp với bản npm đang dùng).
