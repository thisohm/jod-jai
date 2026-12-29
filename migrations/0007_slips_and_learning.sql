-- หมวดที่จำจากการแก้ของผู้ใช้: รายการชื่อนี้ให้ลงหมวดนี้
CREATE TABLE learned_categories (
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type         TEXT NOT NULL CHECK (type IN ('income','expense')),
  note         TEXT NOT NULL,                            -- ตัวพิมพ์เล็ก
  category_id  TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, type, note)
);
CREATE INDEX idx_learned_category ON learned_categories(category_id);

-- ผลที่อ่านได้จากสลิป รอผู้ใช้ยืนยันก่อนจด ไม่เก็บรูป
CREATE TABLE slips (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_satang  INTEGER NOT NULL CHECK (amount_satang > 0),
  occurred_on    TEXT NOT NULL,
  note           TEXT,
  ref            TEXT,                                   -- เลขอ้างอิง ใช้เตือนเมื่อส่งสลิปเดิมซ้ำ
  event_id       TEXT NOT NULL UNIQUE,
  created_at     TEXT NOT NULL
);
CREATE INDEX idx_slips_user ON slips(user_id, ref);
