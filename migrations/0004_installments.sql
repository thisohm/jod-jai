-- บิลผ่อน: จำนวนงวดทั้งหมด และเดือนของงวดสุดท้าย (YYYY-MM) NULL = ไม่มีกำหนดจบ
-- เลขงวดคำนวณจากระยะห่างถึงเดือนสุดท้าย จึงไม่ต้องเก็บในแต่ละงวด
ALTER TABLE bills ADD COLUMN installments_total INTEGER CHECK (installments_total > 0);
ALTER TABLE bills ADD COLUMN last_month TEXT;
