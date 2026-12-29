-- เงินเก็บเป็นสตางค์ (จำนวนเต็ม), วันที่เก็บเป็น YYYY-MM-DD ตามเวลาไทย
CREATE TABLE users (
  id             TEXT PRIMARY KEY,
  line_user_id   TEXT NOT NULL UNIQUE,
  display_name   TEXT,
  remind_time    TEXT NOT NULL DEFAULT '08:00',
  is_following   INTEGER NOT NULL DEFAULT 1,
  created_at     TEXT NOT NULL
);

CREATE TABLE categories (
  id        TEXT PRIMARY KEY,
  user_id   TEXT REFERENCES users(id) ON DELETE CASCADE, -- NULL = หมวดกลาง
  name      TEXT NOT NULL,
  type      TEXT NOT NULL CHECK (type IN ('income','expense')),
  keywords  TEXT NOT NULL DEFAULT '[]'                   -- JSON array
);

CREATE TABLE bills (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id    TEXT REFERENCES categories(id) ON DELETE SET NULL,
  name           TEXT NOT NULL,
  amount_satang  INTEGER CHECK (amount_satang > 0),      -- NULL = ยอดไม่คงที่
  repeat         TEXT NOT NULL CHECK (repeat IN ('once','monthly')),
  first_due_date TEXT NOT NULL,
  due_day        INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  remind_before  INTEGER NOT NULL DEFAULT 3,
  is_active      INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE bill_occurrences (
  id        TEXT PRIMARY KEY,
  bill_id   TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  due_date  TEXT NOT NULL,
  status    TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','skipped')),
  paid_at   TEXT,
  UNIQUE (bill_id, due_date)
);
CREATE INDEX idx_occ_due ON bill_occurrences(status, due_date);

CREATE TABLE transactions (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type               TEXT NOT NULL CHECK (type IN ('income','expense')),
  amount_satang      INTEGER NOT NULL CHECK (amount_satang > 0),
  category_id        TEXT REFERENCES categories(id) ON DELETE SET NULL,
  note               TEXT,
  occurred_on        TEXT NOT NULL,
  bill_occurrence_id TEXT UNIQUE REFERENCES bill_occurrences(id) ON DELETE SET NULL,
  webhook_event_id   TEXT UNIQUE,                        -- กันจดซ้ำ
  created_at         TEXT NOT NULL
);
CREATE INDEX idx_tx_user_date ON transactions(user_id, occurred_on);
CREATE INDEX idx_tx_user_created ON transactions(user_id, created_at);

CREATE TABLE reminder_sends (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  send_date  TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('pending','sent','failed')),
  retry_key  TEXT NOT NULL,
  sent_at    TEXT,
  PRIMARY KEY (user_id, send_date)
);

-- กัน "ลบล่าสุด" ทำงานซ้ำเมื่อ LINE ส่ง event เดิมมาอีก (ไม่งั้นจะลบรายการถัดไปด้วย)
CREATE TABLE processed_events (
  id          TEXT PRIMARY KEY,
  created_at  TEXT NOT NULL
);
