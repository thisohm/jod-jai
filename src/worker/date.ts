// ไทยใช้ UTC+7 ตลอดปี ไม่มี daylight saving
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** วันที่ตามเวลาไทยในรูปแบบ YYYY-MM-DD */
export function bangkokDate(epochMs: number, addDays = 0): string {
  return new Date(epochMs + BANGKOK_OFFSET_MS + addDays * DAY_MS).toISOString().slice(0, 10);
}

const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

export function formatMonth(date: string): string {
  return `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(0, 4)) + 543}`;
}

export function formatDate(date: string): string {
  return `${Number(date.slice(8, 10))} ${formatMonth(date)}`;
}
