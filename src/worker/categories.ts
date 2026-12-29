import type { TxType } from "./parser";

export interface Category {
  id: string;
  userId: string | null;
  name: string;
  type: TxType;
  keywords: string[];
}

/** เลือกหมวดจากคำที่ยาวที่สุดที่พบ ถ้าไม่พบใช้ "อื่นๆ" ของประเภทนั้น */
export function guessCategory(note: string | null, type: TxType, all: Category[]): Category | null {
  const text = (note ?? "").toLowerCase();
  // คำยาวเท่ากันให้หมวดที่ผู้ใช้เพิ่มเองมาก่อน
  const candidates = all.filter((c) => c.type === type).sort((a, b) => Number(b.userId !== null) - Number(a.userId !== null));
  let best: Category | null = null;
  let bestLength = 0;
  for (const category of candidates) {
    for (const keyword of [category.name, ...category.keywords]) {
      if (keyword.length > bestLength && text.includes(keyword.toLowerCase())) {
        best = category;
        bestLength = keyword.length;
      }
    }
  }
  return best ?? candidates.find((c) => c.userId === null && c.name === "อื่นๆ") ?? null;
}
