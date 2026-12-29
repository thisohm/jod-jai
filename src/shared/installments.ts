export const MAX_INSTALLMENTS = 600;

const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

/** เดือนของงวดสุดท้าย เมื่องวดในเดือน month เป็นงวดที่ next จาก total */
export function lastMonth(month: string, next: number, total: number): string {
  const index = monthIndex(month) + total - next;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export function installmentNo(total: number, last: string, dueDate: string): number {
  return total - (monthIndex(last) - monthIndex(dueDate));
}

/** เช่น "4/5" คืน null ถ้าไม่ใช่บิลผ่อน */
export function installmentLabel(total: number | null, last: string | null, dueDate: string): string | null {
  return total && last ? `${installmentNo(total, last, dueDate)}/${total}` : null;
}
