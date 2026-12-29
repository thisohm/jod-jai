import type { TxType } from "../shared/api-types";

export interface Category {
  id: string;
  name: string;
  type: TxType;
  keywords: string[];
  /** ชื่อรายการที่จำจากการแก้ของผู้ใช้ */
  learned?: string[];
}

export const learnKey = (note: string) => note.trim().toLowerCase();

/** id แม่แบบของหมวดเริ่มต้น เช่น "exp-home" ยังเหมือนเดิมแม้ผู้ใช้เปลี่ยนชื่อ หมวดที่เพิ่มเองได้ null */
export const templateOf = (id: string): string | null => id.split(":")[1] ?? null;

/** หมวดอื่นๆ เป็นที่ลงเมื่อเดาไม่ออก จึงลบไม่ได้ */
export const isOther = (id: string): boolean => templateOf(id)?.endsWith("-other") ?? false;

/** ใช้หมวดที่ผู้ใช้เคยแก้ให้ชื่อนี้ก่อน แล้วจึงเลือกจากคำที่ยาวที่สุดที่พบ ถ้าไม่พบใช้ "อื่นๆ" ของประเภทนั้น */
export function guessCategory<T extends Category>(note: string | null, type: TxType, all: T[]): T | null {
  const text = learnKey(note ?? "");
  const taught = text ? all.find((c) => c.type === type && c.learned?.includes(text)) : undefined;
  if (taught) return taught;
  // คำยาวเท่ากันให้หมวดที่ผู้ใช้เพิ่มเองมาก่อน
  const candidates = all.filter((c) => c.type === type).sort((a, b) => Number(templateOf(a.id) !== null) - Number(templateOf(b.id) !== null));
  let best: T | null = null;
  let bestLength = 0;
  for (const category of candidates) {
    for (const keyword of [category.name, ...category.keywords]) {
      if (keyword.length > bestLength && text.includes(keyword.toLowerCase())) {
        best = category;
        bestLength = keyword.length;
      }
    }
  }
  return best ?? candidates.find((c) => isOther(c.id)) ?? null;
}

/** หมวดของบิล: เดาไม่ออกให้ลงหมวดจ่ายบิล ดีกว่าอื่นๆ */
export function guessBillCategory<T extends Category>(name: string | null, all: T[]): T | null {
  const guess = guessCategory(name, "expense", all);
  if (guess && !isOther(guess.id)) return guess;
  return all.find((c) => templateOf(c.id) === "exp-home") ?? guess;
}
