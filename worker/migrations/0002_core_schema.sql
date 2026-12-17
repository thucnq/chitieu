-- Migration number: 0002 	 2026-12-17T08:01:13.039Z
-- Core schema for the household expense bot (docs/brd.md section 5, docs/adr/0005-tien-ngay-han-muc.md).
-- Conventions: ids TEXT (UUIDv7 from the app, or a stable natural key); instants INTEGER epoch ms UTC;
-- calendar dates TEXT 'YYYY-MM-DD' in Asia/Ho_Chi_Minh; months TEXT 'YYYY-MM'; money INTEGER VND;
-- booleans INTEGER 0/1; JSON TEXT with json_valid. Expand-only: later changes add tables/columns.

-- The 2 members. Rows are upserted by the worker from config MEMBER_IDS / MEMBER_NAMES
-- (MEMBER_IDS order = chong, vo); real ids are never committed.
CREATE TABLE member (
  id TEXT PRIMARY KEY,                                  -- Telegram user_id as text
  role TEXT NOT NULL UNIQUE CHECK (role IN ('chong', 'vo')),
  display_name TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Aliases are keyed by family role, so they are seedable without knowing real user ids (AC-DANHMUC-03).
CREATE TABLE member_alias (
  alias TEXT PRIMARY KEY CHECK (alias = lower(alias)),  -- lower case, no diacritics
  role TEXT NOT NULL CHECK (role IN ('chong', 'vo'))
);

CREATE TABLE category (
  id TEXT PRIMARY KEY,                                  -- stable natural key, e.g. chi_di_cho
  kind TEXT NOT NULL CHECK (kind IN ('chi', 'thu')),
  name TEXT NOT NULL,
  name_fold TEXT NOT NULL,                              -- lower case, no diacritics (search, /hanmuc di cho)
  sort_order INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  UNIQUE (kind, name),
  UNIQUE (kind, name_fold)
);

CREATE TABLE category_keyword (
  keyword TEXT PRIMARY KEY CHECK (keyword = lower(keyword)),  -- one keyword belongs to one category
  category_id TEXT NOT NULL REFERENCES category (id)
);
CREATE INDEX idx_category_keyword_category ON category_keyword (category_id);

-- Preview card. Nothing becomes a transaction until a member presses the save button.
CREATE TABLE draft (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('cho', 'da_luu', 'huy', 'het_han')),
  message_id INTEGER,                                   -- bot card message in GROUP_CHAT_ID (reply "14/12")
  source_text TEXT,                                     -- original message; cleared by the 7-day cleanup (OQ-12)
  entered_by_id TEXT NOT NULL REFERENCES member (id),
  kind TEXT NOT NULL CHECK (kind IN ('chi', 'thu')),
  amount INTEGER NOT NULL CHECK (amount BETWEEN 1 AND 1000000000),
  category_id TEXT NOT NULL REFERENCES category (id),
  spender_id TEXT NOT NULL REFERENCES member (id),
  txn_date TEXT NOT NULL CHECK (txn_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  note TEXT,
  parse_json TEXT CHECK (parse_json IS NULL OR json_valid(parse_json)),  -- confidences, ai flag
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_draft_message ON draft (message_id);
CREATE INDEX idx_draft_status_created ON draft (status, created_at);

CREATE TABLE fixed_template (
  id TEXT PRIMARY KEY,
  short_code TEXT NOT NULL UNIQUE CHECK (length(short_code) = 4),
  name TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES category (id),
  due_day INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  spender_id TEXT NOT NULL REFERENCES member (id),
  amount INTEGER CHECK (amount IS NULL OR amount BETWEEN 1 AND 1000000000),  -- NULL = varies each month
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  first_month TEXT NOT NULL CHECK (first_month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),  -- no back-fill (OQ-25)
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE fixed_occurrence (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES fixed_template (id),
  month TEXT NOT NULL CHECK (month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  due_date TEXT NOT NULL CHECK (due_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  status TEXT NOT NULL CHECK (status IN ('cho', 'da_tra', 'bo_qua')),
  amount INTEGER CHECK (amount IS NULL OR amount BETWEEN 1 AND 1000000000),  -- copied or replied amount
  message_id INTEGER,                                   -- bot message holding the paid button / amount question
  reminded_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (template_id, month)
);
CREATE INDEX idx_fixed_occurrence_status ON fixed_occurrence (status, due_date);
CREATE INDEX idx_fixed_occurrence_message ON fixed_occurrence (message_id);

-- "transaction" is an SQL keyword: the table is txn (docs and ACs say "bảng transaction").
CREATE TABLE txn (
  id TEXT PRIMARY KEY,
  short_code TEXT NOT NULL UNIQUE CHECK (length(short_code) = 4),  -- unique incl. soft-deleted rows
  kind TEXT NOT NULL CHECK (kind IN ('chi', 'thu')),
  amount INTEGER NOT NULL CHECK (amount BETWEEN 1 AND 1000000000),
  category_id TEXT NOT NULL REFERENCES category (id),
  spender_id TEXT NOT NULL REFERENCES member (id),     -- payer (chi) or receiver (thu)
  entered_by_id TEXT NOT NULL REFERENCES member (id),
  txn_date TEXT NOT NULL CHECK (txn_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  note TEXT,
  note_fold TEXT,                                       -- lower case, no diacritics (/tim, report q)
  draft_id TEXT UNIQUE REFERENCES draft (id),           -- double save of one card inserts once
  fixed_occurrence_id TEXT UNIQUE REFERENCES fixed_occurrence (id),  -- NOT NULL = chi co dinh
  message_id INTEGER,                                   -- bot "Đã lưu" message (reply "sửa 70k")
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (fixed_occurrence_id IS NULL OR kind = 'chi')
);
CREATE INDEX idx_txn_date ON txn (txn_date, deleted_at);
CREATE INDEX idx_txn_category_date ON txn (category_id, txn_date);
CREATE INDEX idx_txn_spender_date ON txn (spender_id, txn_date);
CREATE INDEX idx_txn_message ON txn (message_id);

-- Append-only budget versions: the budget of scope S for month M is the newest row with
-- effective_month <= M; amount NULL means "removed from that month on" (ADR 0005, OQ-9).
CREATE TABLE budget (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,                                  -- 'tong' or a category id
  category_id TEXT REFERENCES category (id),            -- NULL for 'tong'
  amount INTEGER CHECK (amount IS NULL OR amount BETWEEN 1 AND 1000000000),
  effective_month TEXT NOT NULL CHECK (effective_month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  created_by_id TEXT NOT NULL REFERENCES member (id),
  created_at INTEGER NOT NULL,
  CHECK ((scope = 'tong' AND category_id IS NULL) OR (scope = category_id))
);
CREATE INDEX idx_budget_scope_month ON budget (scope, effective_month, created_at);

-- Anti-spam ledger. period = 'YYYY-MM' for moc80/moc100, 'YYYY-MM-DD' (VN) for tocdo.
CREATE TABLE alert_sent (
  kind TEXT NOT NULL CHECK (kind IN ('moc80', 'moc100', 'tocdo')),
  scope TEXT NOT NULL,                                  -- 'tong' or a category id
  period TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (kind, scope, period)
);

-- One current opening balance (single row id = 'current'); history lives in change_log.
CREATE TABLE opening_balance (
  id TEXT PRIMARY KEY CHECK (id = 'current'),
  amount INTEGER NOT NULL,                              -- may be negative (OQ-7)
  as_of_date TEXT NOT NULL CHECK (as_of_date GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  version INTEGER NOT NULL DEFAULT 1,
  updated_by_id TEXT NOT NULL REFERENCES member (id),
  updated_at INTEGER NOT NULL
);

-- Audit trail, insert-only (AC-LICHSU-08). Written in the same DB.batch as the change it records.
CREATE TABLE change_log (
  id TEXT PRIMARY KEY,                                  -- UUIDv7, sorts by time
  entity TEXT NOT NULL CHECK (entity IN ('transaction', 'budget', 'fixed_template', 'opening_balance')),
  entity_id TEXT NOT NULL,                              -- txn.id, budget scope, fixed_template.id, 'current'
  entity_code TEXT,                                     -- short code or category name for display
  action TEXT NOT NULL CHECK (action IN ('tao', 'sua', 'xoa', 'hoan_tac', 'xac_nhan')),
  actor_id TEXT NOT NULL REFERENCES member (id),
  at INTEGER NOT NULL,
  before_json TEXT CHECK (before_json IS NULL OR json_valid(before_json)),
  after_json TEXT CHECK (after_json IS NULL OR json_valid(after_json))
);
CREATE INDEX idx_change_log_entity ON change_log (entity, entity_id, at);
CREATE INDEX idx_change_log_at ON change_log (at);

-- Webhook idempotency: the update_id is claimed (INSERT OR IGNORE) before any side effect.
CREATE TABLE processed_update (
  update_id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL
);
CREATE INDEX idx_processed_update_at ON processed_update (at);

-- Cron idempotency for message-only jobs: one row per job and run key (tocdo/2026-12-12, tongket/2026-12).
-- Backup overwrites the same R2 keys and fixed costs rely on UNIQUE (template_id, month), so they need no row.
CREATE TABLE cron_run (
  job TEXT NOT NULL CHECK (job IN ('tocdo', 'tongket')),
  run_key TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (job, run_key)
);

