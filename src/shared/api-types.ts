export type TxType = "income" | "expense";

export interface CategoryDto {
  id: string;
  name: string;
  type: TxType;
  keywords: string[];
  /** ชื่อรายการที่จำจากการแก้ของผู้ใช้ (ตัวพิมพ์เล็ก) */
  learned: string[];
  /** หมวดอื่นๆ แก้ชื่อได้แต่ลบไม่ได้ */
  removable: boolean;
}

export interface TransactionDto {
  id: string;
  type: TxType;
  amountSatang: number;
  note: string | null;
  occurredOn: string;
  categoryId: string | null;
  category: string | null;
  /** มาจากการจ่ายบิล เปลี่ยนเป็นรายรับไม่ได้ */
  fromBill: boolean;
}

export interface TransactionInput {
  type: TxType;
  amountSatang: number;
  note: string | null;
  occurredOn: string;
  categoryId: string | null;
}

export interface TransactionPage {
  items: TransactionDto[];
  hasMore: boolean;
}

export interface CategoryTotal {
  categoryId: string | null;
  name: string;
  total: number;
}

/** เงินที่ใช้ได้ถึงสิ้นเดือน หน่วยสตางค์ */
export interface AllowanceDto {
  income: number;
  expense: number;
  saved: number;
  /** ให้ยืมสุทธิ ติดลบเมื่อยืมคนอื่นมามากกว่า */
  lent: number;
  /** บิลที่ยังไม่จ่ายและครบกำหนดไม่เกินสิ้นเดือน */
  bills: number;
  variableBills: number;
  remaining: number;
  daysLeft: number;
  perDay: number;
}

export interface MonthDto {
  month: string;
  income: number;
  expense: number;
  expenseByCategory: CategoryTotal[];
  incomeByCategory: CategoryTotal[];
  /** มีเฉพาะเดือนปัจจุบันที่จดรายรับแล้ว */
  allowance: AllowanceDto | null;
  days: { date: string; income: number; expense: number }[];
  /** 6 เดือนล่าสุดจนถึงเดือนนี้ เรียงเก่าไปใหม่ */
  trend: { month: string; income: number; expense: number }[];
  bills: { id: string; name: string; amountSatang: number | null; dueDate: string; paid: boolean; installment: string | null }[];
}

export interface BillDto {
  id: string;
  name: string;
  /** null = ยอดไม่คงที่ */
  amountSatang: number | null;
  categoryId: string | null;
  category: string | null;
  repeat: "once" | "monthly";
  dueDay: number;
  /** งวดเก่าที่สุดที่ยังไม่จ่าย */
  next: { occurrenceId: string; dueDate: string } | null;
  overdue: number;
  /** บิลผ่อน: งวดถัดไปที่ต้องจ่าย จากทั้งหมด */
  installments: { next: number; total: number } | null;
}

export interface BillInput {
  name: string;
  amountSatang: number | null;
  categoryId: string | null;
  repeat: "once" | "monthly";
  /** ใช้กับบิลรายเดือน 31 = สิ้นเดือน */
  dueDay: number;
  /** ใช้กับบิลครั้งเดียว */
  dueDate: string;
  /** ใช้กับบิลรายเดือน null = ไม่มีกำหนดจบ */
  installments: { next: number; total: number } | null;
}

export type ApiError = { error: string };

/** รายการที่เพิ่งลบ ส่งกลับมาทั้งก้อนเมื่อกด เลิกทำ */
export interface DeletedTransaction extends TransactionInput {
  id: string;
  billOccurrenceId: string | null;
  createdAt: string;
}

export interface GoalDto {
  id: string;
  name: string;
  target: number;
  saved: number;
  dueDate: string | null;
}

export interface LoanDto {
  id: string;
  person: string;
  /** lent = เขาติดเรา, borrowed = เราติดเขา */
  direction: "lent" | "borrowed";
  remaining: number;
  remindOn: string | null;
}

export interface IncomeDto {
  id: string;
  name: string;
  amount: number;
  dueDay: number;
  categoryId: string | null;
}

export interface PlanDto {
  budgets: { categoryId: string; category: string; limit: number; spent: number }[];
  goals: GoalDto[];
  loans: LoanDto[];
  incomes: IncomeDto[];
}

export interface SettingsDto {
  remindTime: string;
  remindDaily: boolean;
}
