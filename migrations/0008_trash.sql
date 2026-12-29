-- รายการที่ลบในแชต เก็บ 1 วันให้กด เลิกทำ ได้
CREATE TABLE trash (
  id          TEXT PRIMARY KEY,                          -- webhook event ที่สั่งลบ
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  data        TEXT NOT NULL,                             -- JSON array ของรายการที่ลบ
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_trash_user ON trash(user_id);
