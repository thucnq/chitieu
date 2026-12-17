# Sơ đồ dữ liệu (D1)

> Vẽ tay theo `worker/migrations/` (wrangler-seq). Kiểm lệch: `gen-erd.sh --check worker/migrations docs/db/erd.md` phải báo 0 drift.
> Quy ước: id `TEXT` (UUIDv7 hoặc khoá tự nhiên), thời điểm `INTEGER` epoch ms UTC, ngày `TEXT YYYY-MM-DD` giờ VN, tháng `TEXT YYYY-MM`, tiền `INTEGER` VND.
> Bảng `txn` là "bảng transaction" trong BRD/AC (`transaction` là từ khoá SQL).

```mermaid
erDiagram
    app_meta {
        TEXT key PK
        TEXT value
        INTEGER updated_at
    }
    member {
        TEXT id PK "Telegram user_id"
        TEXT role UK "chong | vo"
        TEXT display_name
        INTEGER updated_at
    }
    member_alias {
        TEXT alias PK
        TEXT role "chong | vo"
    }
    category {
        TEXT id PK "vd chi_di_cho"
        TEXT kind "chi | thu"
        TEXT name
        TEXT name_fold
        INTEGER sort_order
        INTEGER active
    }
    category_keyword {
        TEXT keyword PK
        TEXT category_id FK
    }
    draft {
        TEXT id PK
        TEXT status "cho | da_luu | huy | het_han"
        INTEGER message_id
        TEXT source_text "xoá sau 7 ngày"
        TEXT entered_by_id FK
        TEXT kind
        INTEGER amount
        TEXT category_id FK
        TEXT spender_id FK
        TEXT txn_date
        TEXT note
        TEXT parse_json
        INTEGER expires_at
        INTEGER created_at
        INTEGER updated_at
    }
    txn {
        TEXT id PK
        TEXT short_code UK
        TEXT kind "chi | thu"
        INTEGER amount
        TEXT category_id FK
        TEXT spender_id FK
        TEXT entered_by_id FK
        TEXT txn_date
        TEXT note
        TEXT note_fold
        TEXT draft_id FK "UNIQUE"
        TEXT fixed_occurrence_id FK "UNIQUE, null = linh hoạt"
        INTEGER message_id
        INTEGER version
        INTEGER deleted_at
        INTEGER created_at
        INTEGER updated_at
    }
    fixed_template {
        TEXT id PK
        TEXT short_code UK
        TEXT name
        TEXT category_id FK
        INTEGER due_day
        TEXT spender_id FK
        INTEGER amount "null = thay đổi"
        INTEGER active
        TEXT first_month
        INTEGER version
        INTEGER deleted_at
        INTEGER created_at
        INTEGER updated_at
    }
    fixed_occurrence {
        TEXT id PK
        TEXT template_id FK
        TEXT month "UNIQUE(template_id, month)"
        TEXT due_date
        TEXT status "cho | da_tra | bo_qua"
        INTEGER amount
        INTEGER message_id
        INTEGER reminded_at
        INTEGER created_at
        INTEGER updated_at
    }
    budget {
        TEXT id PK
        TEXT scope "tong | category id"
        TEXT category_id FK
        INTEGER amount "null = đã xoá"
        TEXT effective_month
        TEXT created_by_id FK
        INTEGER created_at
    }
    alert_sent {
        TEXT kind PK "moc80 | moc100 | tocdo"
        TEXT scope PK
        TEXT period PK
        INTEGER sent_at
    }
    opening_balance {
        TEXT id PK "current"
        INTEGER amount
        TEXT as_of_date
        INTEGER version
        TEXT updated_by_id FK
        INTEGER updated_at
    }
    change_log {
        TEXT id PK
        TEXT entity
        TEXT entity_id
        TEXT entity_code
        TEXT action
        TEXT actor_id FK
        INTEGER at
        TEXT before_json
        TEXT after_json
    }
    processed_update {
        INTEGER update_id PK
        INTEGER at
    }
    cron_run {
        TEXT job PK "tocdo | tongket"
        TEXT run_key PK
        INTEGER at
    }

    category ||--o{ category_keyword : "từ khoá"
    category ||--o{ txn : "phân loại"
    category ||--o{ draft : "phân loại"
    category ||--o{ fixed_template : "phân loại"
    category |o--o{ budget : "hạn mức"
    member ||--o{ txn : "chi / nhận (spender_id)"
    member ||--o{ txn : "nhập (entered_by_id)"
    member ||--o{ draft : "nhập"
    member ||--o{ fixed_template : "người chi"
    member ||--o{ change_log : "người thao tác"
    member ||--o{ budget : "người đặt"
    member ||--o{ opening_balance : "người đặt"
    draft |o--o| txn : "lưu thành"
    fixed_template ||--o{ fixed_occurrence : "phát sinh theo tháng"
    fixed_occurrence |o--o| txn : "xác nhận thành"
```

`member_alias.role` nối với `member.role` theo vai trò (không có khoá ngoại vì thành viên được nạp từ cấu hình lúc chạy).
`change_log.entity_id` trỏ tới `txn.id`, `budget.scope`, `fixed_template.id` hoặc `opening_balance.id` tuỳ `entity` (không có khoá ngoại).
