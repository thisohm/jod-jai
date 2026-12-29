import type { TxType } from "../shared/api-types";
import type { Category } from "./categories";

/** หมวดของผู้ใช้ เรียงตามที่แสดง พร้อมชื่อรายการที่จำไว้ */
export async function loadCategories(d1: D1Database, userId: string): Promise<(Category & { learned: string[] })[]> {
  const { results } = await d1
    .prepare(
      `SELECT c.id, c.name, c.type, c.keywords,
         (SELECT json_group_array(l.note) FROM learned_categories l WHERE l.category_id = c.id AND l.type = c.type) AS learned
       FROM categories c WHERE c.user_id = ? ORDER BY c.position, c.name`,
    )
    .bind(userId)
    .all<{ id: string; name: string; type: TxType; keywords: string; learned: string }>();
  return results.map((c) => ({ ...c, keywords: JSON.parse(c.keywords), learned: JSON.parse(c.learned) }));
}
