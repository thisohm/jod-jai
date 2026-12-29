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

const pad = (n: number) => String(n).padStart(2, "0");

/** วันที่ในเดือนนั้น ถ้าเกินให้ใช้วันสุดท้ายของเดือน (month เริ่มที่ 1 และเกิน 12 ได้) */
export function dateInMonth(year: number, month: number, day: number): string {
  const last = new Date(Date.UTC(year, month, 0));
  return `${last.getUTCFullYear()}-${pad(last.getUTCMonth() + 1)}-${pad(Math.min(day, last.getUTCDate()))}`;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

/** วันครบกำหนดของเดือนนี้และเดือนหน้า */
export function monthlyDueDates(today: string, day: number): [string, string] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return [dateInMonth(year, month, day), dateInMonth(year, month + 1, day)];
}

/** วันที่ day/month ครั้งถัดไป คืน null ถ้าไม่มีวันนั้นจริง */
export function resolveDate(today: string, day: number, month: number, year?: number): string | null {
  const exact = (y: number) => {
    const date = month >= 1 && month <= 12 ? dateInMonth(y, month, day) : "";
    return Number(date.slice(8)) === day ? date : null;
  };
  if (year !== undefined) return exact(year >= 2400 ? year - 543 : year);
  const thisYear = Number(today.slice(0, 4));
  const date = exact(thisYear);
  return date && date >= today ? date : exact(thisYear + 1);
}

/** วันที่ day/month ครั้งล่าสุดที่ผ่านมาหรือวันนี้ ใช้กับการจดย้อนหลัง */
export function resolvePastDate(today: string, day: number, month: number, year?: number): string | null {
  if (year !== undefined) return resolveDate(today, day, month, year);
  const thisYear = Number(today.slice(0, 4));
  const date = resolveDate(today, day, month, thisYear);
  return date && date <= today ? date : resolveDate(today, day, month, thisYear - 1);
}

/** เวลา HH:MM ตามเวลาไทย */
export function bangkokTime(epochMs: number): string {
  return new Date(epochMs + BANGKOK_OFFSET_MS).toISOString().slice(11, 16);
}
