export const MAX_SATANG = 9_999_999_999; // 99,999,999.99 บาท
const AMOUNT = /^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,2})?$/;

/** แปลงข้อความเป็นสตางค์ คืน null ถ้าอ่านไม่ได้ เป็นศูนย์ หรือเกินเพดาน */
export function toSatang(raw: string): number | null {
  if (!AMOUNT.test(raw)) return null;
  const [baht = "0", fraction = ""] = raw.replaceAll(",", "").split(".");
  const satang = Number(baht) * 100 + Number(fraction.padEnd(2, "0"));
  return satang > 0 && satang <= MAX_SATANG ? satang : null;
}

export function formatBaht(satang: number): string {
  const digits = satang % 100 === 0 ? 0 : 2;
  return (satang / 100).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
