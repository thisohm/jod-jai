import { reactive } from "vue";
import type { BillDto, CategoryDto, MonthDto, PlanDto, TransactionDto, TxType } from "../shared/api-types";
import { bangkokDate, dateInMonth } from "../worker/date";
import { api, messageOf } from "./api";

export type View = "ledger" | "calendar" | "summary" | "bills" | "budgets" | "goals" | "loans" | "incomes" | "categories" | "settings";
export const PLAN_VIEWS: { view: View; label: string }[] = [
  { view: "bills", label: "บิล" },
  { view: "budgets", label: "งบ" },
  { view: "goals", label: "เป้าออม" },
  { view: "loans", label: "ยืมเงิน" },
  { view: "incomes", label: "รายรับประจำ" },
];

export const today = () => bangkokDate(Date.now());
export const shiftMonth = (month: string, by: number) =>
  dateInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)) + by, 1).slice(0, 7);

const WEEKDAYS = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
export const weekdayIndex = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const weekday = (date: string) => WEEKDAYS[weekdayIndex(date)]!;
export { WEEKDAYS };

export const store = reactive({
  view: "ledger" as View,
  month: today().slice(0, 7),
  data: null as MonthDto | null,
  categories: [] as CategoryDto[],
  bills: null as BillDto[] | null,
  billsError: "",
  /** หมวดที่กรองในหน้าสมุด */
  filter: "",
  /** วันที่เลือกในปฏิทิน */
  day: today(),
  /** เพิ่มขึ้นทุกครั้งที่ข้อมูลเปลี่ยน ให้หน้าที่แสดงรายการโหลดใหม่ */
  version: 0,
  editor: null as null | { tx: TransactionDto | null; date: string; type: TxType },
  plan: null as PlanDto | null,
  planError: "",
  toast: null as null | { text: string; undo?: () => Promise<void> },
  loadError: "",
});

let latest = 0;
export async function loadMonth() {
  const request = ++latest;
  store.loadError = "";
  try {
    const data = await api<MonthDto>("GET", `/months/${store.month}`);
    // กดเปลี่ยนเดือนเร็ว ๆ คำตอบของเดือนเก่าต้องไม่มาทับ
    if (request === latest) store.data = data;
  } catch (error) {
    if (request === latest) store.loadError = messageOf(error);
  }
}

export async function loadBills() {
  store.billsError = "";
  try {
    store.bills = await api<BillDto[]>("GET", "/bills");
  } catch (error) {
    store.billsError = messageOf(error);
  }
}

export async function loadCategories() {
  store.categories = await api<CategoryDto[]>("GET", "/categories");
}

export function setMonth(month: string) {
  if (month === store.month || month < "2000-01" || month > "2099-12") return;
  store.month = month;
  store.data = null;
  store.day = today().startsWith(month) ? today() : `${month}-01`;
  void loadMonth();
}

export async function loadPlan() {
  store.planError = "";
  try {
    store.plan = await api<PlanDto>("GET", "/plan");
  } catch (error) {
    store.planError = messageOf(error);
  }
}

/** เปลี่ยนหน้าพร้อมบันทึกประวัติ ให้ปุ่มย้อนกลับของเครื่องกลับหน้าก่อนหน้า */
export function go(view: View) {
  if (view !== store.view) history.pushState({ view }, "");
  store.view = view;
  scrollTo(0, 0);
}

export function changed(message: string, undo?: () => Promise<void>) {
  store.version++;
  void loadMonth();
  void loadBills();
  void loadPlan();
  toast(message, undo);
}

let timer = 0;
export function toast(text: string, undo?: () => Promise<void>) {
  store.toast = { text, undo };
  clearTimeout(timer);
  // มีปุ่มให้กด ต้องอยู่นานพอให้อ่านและกดทัน
  timer = window.setTimeout(() => (store.toast = null), undo ? 6000 : 2500);
}

export async function undo() {
  const action = store.toast?.undo;
  store.toast = null;
  try {
    await action?.();
  } catch (error) {
    toast(messageOf(error));
  }
}

export function openNew(date?: string) {
  const fallback = today().startsWith(store.month) ? today() : `${store.month}-01`;
  store.editor = { tx: null, date: date ?? fallback, type: "expense" };
}

export function openEdit(tx: TransactionDto) {
  store.editor = { tx, date: tx.occurredOn, type: tx.type };
}
