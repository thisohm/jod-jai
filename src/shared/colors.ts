const DEFAULTS: Record<string, string> = {
  อาหาร: "#F28C28",
  เดินทาง: "#2F80ED",
  บ้านและบิล: "#6C5CE7",
  ช้อปปิ้ง: "#E84393",
  สุขภาพ: "#00A78E",
  บันเทิง: "#9B51E0",
  หนี้และผ่อนชำระ: "#B23A48",
  อื่นๆ: "#8792AB",
};
const CUSTOM = ["#0F8B8D", "#C06014", "#4A6FA5", "#A23B72", "#5B8E3E", "#7A5C99", "#B5832A", "#3D7EA6"];

/** สีประจำหมวด หมวดที่ผู้ใช้เพิ่มเองได้สีจากชื่อ จึงเหมือนเดิมทั้งในแชตและหน้าเว็บ */
export function categoryColor(name: string | null): string {
  if (!name) return DEFAULTS["อื่นๆ"]!;
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return DEFAULTS[name] ?? CUSTOM[hash % CUSTOM.length]!;
}
