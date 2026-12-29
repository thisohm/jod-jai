-- เตือนให้จดประจำวัน ปิดไว้ก่อนเพราะกินโควตา push
ALTER TABLE users ADD COLUMN remind_daily INTEGER NOT NULL DEFAULT 0;

-- วันที่เพิ่มบิล (เวลาไทย) ใช้ข้ามการเตือนในวันที่เพิ่งเพิ่ม
ALTER TABLE bills ADD COLUMN created_on TEXT NOT NULL DEFAULT '';

CREATE TABLE budgets (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id    TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  amount_satang  INTEGER NOT NULL CHECK (amount_satang > 0), -- ต่อเดือนปฏิทิน
  PRIMARY KEY (user_id, category_id)
);

CREATE INDEX idx_bills_user ON bills(user_id);
