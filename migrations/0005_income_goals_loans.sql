-- เดือนล่าสุด (YYYY-MM) ที่ส่งการ์ดเทียบเดือนให้แล้ว
ALTER TABLE users ADD COLUMN recap_month TEXT;

CREATE TABLE recurring_incomes (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id    TEXT REFERENCES categories(id) ON DELETE SET NULL,
  name           TEXT NOT NULL,
  amount_satang  INTEGER NOT NULL CHECK (amount_satang > 0),
  due_day        INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  done_month     TEXT NOT NULL                          -- YYYY-MM ล่าสุดที่จัดการแล้ว
);
CREATE INDEX idx_incomes_user ON recurring_incomes(user_id);

-- ข้อความที่รอแนบไปกับการตอบกลับครั้งถัดไป ใช้แทน push เพื่อไม่กินโควตา
CREATE TABLE notices (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_notices_user ON notices(user_id);

CREATE TABLE goals (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  target_satang  INTEGER NOT NULL CHECK (target_satang > 0),
  due_date       TEXT
);
CREATE INDEX idx_goals_user ON goals(user_id);

CREATE TABLE goal_entries (
  id             TEXT PRIMARY KEY,
  goal_id        TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  amount_satang  INTEGER NOT NULL CHECK (amount_satang <> 0), -- ลบ = ถอนออก
  occurred_on    TEXT NOT NULL,
  event_id       TEXT NOT NULL UNIQUE                          -- กันบันทึกซ้ำ
);
CREATE INDEX idx_goal_entries_goal ON goal_entries(goal_id);

CREATE TABLE loans (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person     TEXT NOT NULL,
  direction  TEXT NOT NULL CHECK (direction IN ('lent','borrowed')), -- lent = เขาติดเรา
  remind_on  TEXT
);
CREATE INDEX idx_loans_user ON loans(user_id);

CREATE TABLE loan_entries (
  id             TEXT PRIMARY KEY,
  loan_id        TEXT NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
  amount_satang  INTEGER NOT NULL CHECK (amount_satang <> 0), -- ลบ = คืนเงิน
  occurred_on    TEXT NOT NULL,
  event_id       TEXT NOT NULL UNIQUE
);
CREATE INDEX idx_loan_entries_loan ON loan_entries(loan_id);
