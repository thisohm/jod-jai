-- หมวดเริ่มต้นชุดใหม่ และให้ทุกคนมีหมวดเป็นของตัวเอง จึงแก้ชื่อหรือลบได้ทุกหมวด
-- แถวที่ user_id เป็น NULL เป็นแม่แบบสำหรับผู้ใช้ใหม่ หมวดที่คัดลอกมาใช้ id "<user_id>:<id แม่แบบ>"
ALTER TABLE categories ADD COLUMN position INTEGER NOT NULL DEFAULT 100;
CREATE INDEX idx_categories_user ON categories(user_id);

INSERT INTO categories (id, user_id, name, type, keywords, position) VALUES
  ('exp-spend', NULL, 'ใช้จ่าย', 'expense', '["ของใช้","ตัดผม","ทำผม","ซักผ้า","ของขวัญ","ทำบุญ","ค่ายา","ซื้อยา","หมอ","โรงพยาบาล","คลินิก","ทำฟัน","ฟิตเนส"]', 6);

UPDATE categories SET position = 1 WHERE id = 'exp-food';
UPDATE categories SET position = 2, keywords = '["เสื้อ","กางเกง","รองเท้า","กระเป๋า","shopee","lazada","tiktok shop","เครื่องสำอาง"]' WHERE id = 'exp-shopping';
UPDATE categories SET position = 3, name = 'จ่ายบิล', keywords = '["บิล","ค่าไฟ","ค่าน้ำ","ค่าเน็ต","ค่าโทรศัพท์","เติมเงิน","ค่าเช่า","ค่าห้อง","ค่าหอ","ส่วนกลาง","ผ่อน","บัตรเครดิต","ดอกเบี้ย","คืนเงินกู้"]' WHERE id = 'exp-home';
UPDATE categories SET position = 4, name = 'เดินทาง/รถ', keywords = '["น้ำมัน","แท็กซี่","วิน","bts","mrt","รถไฟ","รถเมล์","ทางด่วน","ที่จอดรถ","ค่ารถ","grab","bolt","ตั๋ว","ประกันรถ","ซ่อมรถ","ล้างรถ","ภาษีรถ","พ.ร.บ.","เช็คระยะ","ยางรถ"]' WHERE id = 'exp-transport';
UPDATE categories SET position = 5 WHERE id = 'exp-fun';
UPDATE categories SET position = 1000 WHERE id = 'exp-other';
UPDATE categories SET position = 1 WHERE id = 'inc-salary';
UPDATE categories SET position = 2 WHERE id = 'inc-extra';
UPDATE categories SET position = 3 WHERE id = 'inc-return';
UPDATE categories SET position = 1000 WHERE id = 'inc-other';

-- รวมหมวดที่เลิกใช้: สุขภาพ → ใช้จ่าย, หนี้และผ่อนชำระ → จ่ายบิล (งบบวกรวมกัน)
UPDATE transactions SET category_id = 'exp-spend' WHERE category_id = 'exp-health';
UPDATE transactions SET category_id = 'exp-home' WHERE category_id = 'exp-debt';
UPDATE bills SET category_id = 'exp-spend' WHERE category_id = 'exp-health';
UPDATE bills SET category_id = 'exp-home' WHERE category_id = 'exp-debt';
INSERT INTO budgets (user_id, category_id, amount_satang)
  SELECT user_id, 'exp-home', amount_satang FROM budgets WHERE category_id = 'exp-debt'
  ON CONFLICT (user_id, category_id) DO UPDATE SET amount_satang = amount_satang + excluded.amount_satang;
UPDATE budgets SET category_id = 'exp-spend' WHERE category_id = 'exp-health';
DELETE FROM budgets WHERE category_id = 'exp-debt';
DELETE FROM categories WHERE id IN ('exp-health', 'exp-debt');

-- คัดลอกให้ผู้ใช้เดิม ถ้าเคยเพิ่มหมวดชื่อเดียวกันเองไว้ ให้ชื่อต่างกันเพื่อไม่ให้สับสน
INSERT INTO categories (id, user_id, name, type, keywords, position)
  SELECT u.id || ':' || c.id, u.id,
    CASE WHEN EXISTS (SELECT 1 FROM categories m WHERE m.user_id = u.id AND m.type = c.type AND lower(m.name) = lower(c.name))
      THEN c.name || ' (2)' ELSE c.name END,
    c.type, c.keywords, c.position
  FROM users u CROSS JOIN categories c WHERE c.user_id IS NULL;

UPDATE transactions SET category_id = user_id || ':' || category_id WHERE category_id IN (SELECT id FROM categories WHERE user_id IS NULL);
UPDATE bills SET category_id = user_id || ':' || category_id WHERE category_id IN (SELECT id FROM categories WHERE user_id IS NULL);
UPDATE budgets SET category_id = user_id || ':' || category_id WHERE category_id IN (SELECT id FROM categories WHERE user_id IS NULL);
UPDATE recurring_incomes SET category_id = user_id || ':' || category_id WHERE category_id IN (SELECT id FROM categories WHERE user_id IS NULL);
