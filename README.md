# chitieu

Khởi tạo từ golden path `py-ts-cloudflare` của plugin `dk`. Quy trình: `CLAUDE.md`. Vận hành: `docs/runbook.md`. Cài máy: `docs/dev/setup.md`.

| Thư mục | Nội dung |
|---|---|
| `worker/` | Cloudflare Worker (TypeScript): API `/api/*` + phục vụ `web/dist`; D1 `migrations/` |
| `web/` | React 19 + Vite |
| `docs/` | BRD, tiêu chí nghiệm thu, OpenAPI, ADR, runbook |
| `tools/` | Công cụ vận hành: `restore-backup.mjs` (SQL khôi phục từ sao lưu R2, xem runbook), `check-migrations.sh` (migration chỉ thêm), `ac-trace.py` (mọi AC bắt buộc có test) |
| `.github/workflows/` | `staging.yml` (push `main`: test, migrate, deploy staging), `deploy.yml` (deploy tay, production cần người duyệt), `ci.yml` |
