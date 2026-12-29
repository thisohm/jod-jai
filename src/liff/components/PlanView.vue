<script setup lang="ts">
import { computed, ref } from "vue";
import type { GoalDto, IncomeDto, LoanDto, PlanDto } from "../../shared/api-types";
import { formatBaht } from "../../shared/money";
import { guessCategory } from "../../worker/categories";
import { daysBetween, formatDate, formatMonth } from "../../worker/date";
import { api } from "../api";
import { loadPlan, store, today } from "../store";
import FieldsSheet, { type Field, type Values } from "./FieldsSheet.vue";
import PlanHeader from "./PlanHeader.vue";

type Sheet = InstanceType<typeof FieldsSheet>["$props"];
const sheet = ref<null | { props: Sheet; id: number }>(null);
let opened = 0;
const open = (props: Sheet) => (sheet.value = { props, id: ++opened });
const plan = computed(() => store.plan);
const percent = (part: number, whole: number) => Math.max(0, Math.floor((part * 100) / whole));
const sum = (list: { remaining: number }[]) => list.reduce((n, l) => n + l.remaining, 0);

const head = computed(() => {
  const p = plan.value;
  if (store.view === "budgets") {
    const left = p?.budgets.reduce((n, b) => n + b.limit - b.spent, 0) ?? 0;
    return { title: "งบต่อเดือน", detail: !p?.budgets.length ? formatMonth(today()) : `${formatMonth(today())} ${left < 0 ? `เกิน ${formatBaht(-left)}` : `เหลือ ${formatBaht(left)}`} บาท` };
  }
  if (store.view === "goals") return { title: "เป้าออม", detail: p?.goals.length ? `ออมแล้ว ${formatBaht(p.goals.reduce((n, g) => n + g.saved, 0))} บาท` : "เก็บเงินไว้ทำสิ่งที่อยากทำ" };
  if (store.view === "loans") {
    const lent = sum(p?.loans.filter((l) => l.direction === "lent") ?? []);
    const borrowed = sum(p?.loans.filter((l) => l.direction === "borrowed") ?? []);
    return { title: "ยืมเงิน", detail: [lent && `คนติดเรา ${formatBaht(lent)}`, borrowed && `เราติด ${formatBaht(borrowed)}`].filter(Boolean).join(", ") || "ไม่มียอดค้าง" };
  }
  return { title: "รายรับประจำ", detail: p?.incomes.length ? `${formatBaht(p.incomes.reduce((n, i) => n + i.amount, 0))} บาทต่อเดือน` : "ลงรายรับให้เองทุกเดือน" };
});

const empty = computed(() => ({
  budgets: { title: "ยังไม่ได้ตั้งงบ", text: "ตั้งแล้วจะเห็นยอดที่เหลือทุกครั้งที่จด", action: "ตั้งงบ", run: () => editBudget() },
  goals: { title: "ยังไม่มีเป้า", text: "ตั้งยอดและวันที่อยากได้ แล้วดูว่าต้องเก็บเดือนละเท่าไร", action: "ตั้งเป้า", run: () => editGoal() },
  loans: { title: "ไม่มียอดค้าง", text: "จดว่าใครยืมใคร และตั้งวันเตือนได้", action: "จดยอดยืม", run: addLoan },
  incomes: { title: "ยังไม่มีรายรับประจำ", text: "เช่น เงินเดือนทุกวันที่ 25 ระบบจะลงให้เอง", action: "เพิ่มรายรับประจำ", run: () => editIncome() },
}));
const kind = computed(() => store.view as "budgets" | "goals" | "loans" | "incomes");

// ---- งบ ----

function editBudget(budget?: PlanDto["budgets"][number]) {
  const money: Field = { key: "amount", kind: "money", label: "งบต่อเดือน", placeholder: "เช่น 5,000" };
  open({
    title: budget ? `งบ${budget.category}` : "ตั้งงบ",
    fields: budget ? [money] : [{ key: "category", kind: "category", label: "หมวด", type: "expense" }, money],
    initial: { category: budget?.categoryId ?? "", amount: budget ? formatBaht(budget.limit) : "" },
    submit: budget ? "บันทึก" : "ตั้งงบ",
    save: async (v, satang) => {
      await api("PUT", `/budgets/${encodeURIComponent(v.category!)}`, { amountSatang: satang.amount });
      return "ตั้งงบแล้ว";
    },
    remove: budget && {
      warning: "ลบเฉพาะงบ รายการที่จดไว้ยังอยู่",
      run: async () => {
        await api("DELETE", `/budgets/${encodeURIComponent(budget.categoryId)}`);
        return "ลบงบแล้ว";
      },
    },
  });
}

// ---- เป้าออม ----

function goalStatus(goal: GoalDto): string {
  const left = goal.target - goal.saved;
  if (left <= 0) return "ครบเป้าแล้ว";
  if (!goal.dueDate) return `เหลืออีก ${formatBaht(left)} บาท`;
  if (goal.dueDate < today()) return `เลยกำหนด ${formatDate(goal.dueDate)}`;
  const [y, m] = today().split("-").map(Number) as [number, number];
  const months = Math.max(1, (Number(goal.dueDate.slice(0, 4)) - y) * 12 + Number(goal.dueDate.slice(5, 7)) - m);
  return `เก็บเดือนละ ${formatBaht(Math.ceil(left / months / 100) * 100)} บาท ถึง ${formatDate(goal.dueDate)}`;
}

function editGoal(goal?: GoalDto) {
  open({
    title: goal ? "แก้ไขเป้า" : "ตั้งเป้าออม",
    fields: [
      { key: "name", kind: "text", label: "ชื่อเป้า", placeholder: "เช่น เที่ยวญี่ปุ่น" },
      { key: "amount", kind: "money", label: "ยอดที่ต้องการ", placeholder: "เช่น 20,000" },
      { key: "dueDate", kind: "date", label: "อยากได้ภายใน (ไม่บังคับ)" },
    ],
    initial: { name: goal?.name ?? "", amount: goal ? formatBaht(goal.target) : "", dueDate: goal?.dueDate ?? "" },
    submit: goal ? "บันทึก" : "ตั้งเป้า",
    save: async (v, satang) => {
      await api(goal ? "PATCH" : "POST", goal ? `/goals/${goal.id}` : "/goals", { name: v.name, amountSatang: satang.amount, dueDate: v.dueDate || null });
      return goal ? "แก้ไขเป้าแล้ว" : "ตั้งเป้าแล้ว";
    },
    remove: goal && {
      warning: `ลบเป้าและยอดที่ออมไว้ ${formatBaht(goal.saved)} บาท ยอดนี้จะกลับไปนับในเงินที่ใช้ได้`,
      run: async () => {
        await api("DELETE", `/goals/${goal.id}`);
        return "ลบเป้าแล้ว";
      },
    },
  });
}

const moveGoal = (goal: GoalDto) =>
  open({
    title: goal.name,
    note: `ออมไว้ ${formatBaht(goal.saved)} จาก ${formatBaht(goal.target)} บาท`,
    fields: [
      { key: "move", kind: "choice", label: "ออมหรือถอน", options: [{ value: "save", label: "ออมเพิ่ม" }, { value: "withdraw", label: "ถอนออก" }] },
      { key: "amount", kind: "money", label: "ยอด", placeholder: "เช่น 1,000" },
    ],
    initial: { move: "save", amount: "" },
    submit: "บันทึก",
    save: async (v, satang) => {
      const withdraw = v.move === "withdraw";
      await api("POST", `/goals/${goal.id}/entries`, { amountSatang: satang.amount, withdraw });
      return withdraw ? "ถอนแล้ว" : "ออมแล้ว";
    },
  });

// ---- ยืมเงิน ----

function addLoan() {
  open({
    title: "จดยอดยืม",
    note: "ไม่นับเป็นรายรับรายจ่าย แต่มีผลกับยอดที่ใช้ได้ต่อวัน",
    fields: [
      { key: "direction", kind: "choice", label: "ใครยืม", options: [{ value: "lent", label: "เขายืมเรา" }, { value: "borrowed", label: "เรายืมเขา" }] },
      { key: "person", kind: "text", label: "ชื่อ", placeholder: "เช่น บอย" },
      { key: "amount", kind: "money", label: "ยอด", placeholder: "เช่น 500" },
      { key: "remindOn", kind: "date", label: "เตือนวันที่ (ไม่บังคับ)" },
    ],
    initial: { direction: "lent", person: "", amount: "", remindOn: "" },
    submit: "จดยอดยืม",
    save: async (v, satang) => {
      await api("POST", "/loans", { direction: v.direction, person: v.person, amountSatang: satang.amount, remindOn: v.remindOn || null });
      return "จดยอดยืมแล้ว";
    },
  });
}

const editLoan = (loan: LoanDto) =>
  open({
    title: loan.direction === "lent" ? `${loan.person} ติดเรา` : `เราติด ${loan.person}`,
    fields: [{ key: "remindOn", kind: "date", label: "เตือนวันที่" }],
    initial: { remindOn: loan.remindOn ?? "" },
    submit: "บันทึก",
    save: async (v) => {
      await api("PATCH", `/loans/${loan.id}`, { remindOn: v.remindOn || null });
      return "ตั้งวันเตือนแล้ว";
    },
    remove: {
      warning: "ลบประวัติยืมทั้งหมดของรายการนี้ ถ้าคืนเงินแล้วให้ใช้ปุ่ม คืนเงิน แทน",
      run: async () => {
        await api("DELETE", `/loans/${loan.id}`);
        return "ลบแล้ว";
      },
    },
  });

const repay = (loan: LoanDto) =>
  open({
    title: loan.direction === "lent" ? `${loan.person} คืนเงิน` : `คืนเงิน ${loan.person}`,
    note: `ค้าง ${formatBaht(loan.remaining)} บาท`,
    fields: [{ key: "amount", kind: "money", label: "ยอดที่คืน" }],
    initial: { amount: formatBaht(loan.remaining) },
    submit: "บันทึก",
    save: async (_: Values, satang) => {
      await api("POST", `/loans/${loan.id}/repay`, { amountSatang: satang.amount });
      return satang.amount === loan.remaining ? "คืนครบแล้ว" : "บันทึกยอดคืนแล้ว";
    },
  });

function reminder(loan: LoanDto): { text: string; late: boolean } {
  if (!loan.remindOn) return { text: "ไม่ได้ตั้งวันเตือน", late: false };
  const days = daysBetween(today(), loan.remindOn);
  return days < 0 ? { text: `เลยวันที่ตกลงไว้ ${-days} วัน`, late: true } : { text: days === 0 ? "ครบกำหนดวันนี้" : `เตือน ${formatDate(loan.remindOn)}`, late: days === 0 };
}

// ---- รายรับประจำ ----

const editIncome = (income?: IncomeDto) =>
  open({
    title: income ? "แก้ไขรายรับประจำ" : "เพิ่มรายรับประจำ",
    note: "เดือนไหนจดชื่อเดียวกันเองแล้ว ระบบจะไม่ลงซ้ำ",
    fields: [
      { key: "name", kind: "text", label: "ชื่อ", placeholder: "เช่น เงินเดือน" },
      { key: "amount", kind: "money", label: "ยอด", placeholder: "เช่น 30,000" },
      { key: "dueDay", kind: "day", label: "เงินเข้า" },
    ],
    initial: { name: income?.name ?? "", amount: income ? formatBaht(income.amount) : "", dueDay: String(income?.dueDay ?? 25) },
    submit: income ? "บันทึก" : "เพิ่ม",
    save: async (v, satang) => {
      const categoryId = income?.categoryId ?? guessCategory(v.name!, "income", store.categories)?.id ?? null;
      await api(income ? "PATCH" : "POST", income ? `/incomes/${income.id}` : "/incomes", { name: v.name, amountSatang: satang.amount, dueDay: Number(v.dueDay), categoryId });
      return income ? "แก้ไขแล้ว" : "เพิ่มแล้ว";
    },
    remove: income && {
      warning: "หยุดลงให้ตั้งแต่เดือนถัดไป รายรับที่ลงไปแล้วยังอยู่",
      run: async () => {
        await api("DELETE", `/incomes/${income.id}`);
        return "ลบแล้ว";
      },
    },
  });
</script>

<template>
  <PlanHeader :title="head.title" :detail="head.detail" />

  <div v-if="store.planError && !plan" class="note" role="alert">
    <strong>โหลดไม่ได้</strong>{{ store.planError }}
    <br /><button class="primary" @click="loadPlan">ลองอีกครั้ง</button>
  </div>
  <p v-else-if="!plan" class="note" role="status">กำลังโหลด</p>
  <div v-else-if="plan[kind].length === 0" class="note">
    <strong>{{ empty[kind].title }}</strong>{{ empty[kind].text }}
    <br /><button class="primary" @click="empty[kind].run">{{ empty[kind].action }}</button>
  </div>

  <template v-else>
    <template v-if="kind === 'budgets'">
      <button v-for="b in plan.budgets" :key="b.categoryId" class="item" :aria-label="`แก้ไขงบ${b.category}`" @click="editBudget(b)">
        <span class="line"><b>{{ b.category }}</b><b :class="{ error: b.spent > b.limit }">{{ b.spent > b.limit ? `เกิน ${formatBaht(b.spent - b.limit)}` : `เหลือ ${formatBaht(b.limit - b.spent)}` }}</b></span>
        <i class="track"><i :class="{ over: b.spent > b.limit, near: percent(b.spent, b.limit) >= 80 }" :style="{ width: `${Math.min(100, percent(b.spent, b.limit))}%` }" /></i>
        <small>ใช้ {{ formatBaht(b.spent) }} จาก {{ formatBaht(b.limit) }} บาท ({{ percent(b.spent, b.limit) }}%)</small>
      </button>
    </template>

    <template v-else-if="kind === 'goals'">
      <article v-for="g in plan.goals" :key="g.id" class="item">
        <span class="line"><b>{{ g.name }}</b><b>{{ percent(g.saved, g.target) }}%</b></span>
        <i class="track"><i :style="{ width: `${Math.min(100, percent(g.saved, g.target))}%` }" /></i>
        <small>{{ formatBaht(g.saved) }} จาก {{ formatBaht(g.target) }} บาท</small>
        <p>{{ goalStatus(g) }}</p>
        <div class="actions"><button class="quiet" @click="editGoal(g)">แก้ไข</button><button class="quiet" @click="moveGoal(g)">ออมหรือถอน</button></div>
      </article>
    </template>

    <template v-else-if="kind === 'loans'">
      <article v-for="l in plan.loans" :key="l.id" class="item">
        <span class="line"><b>{{ l.direction === "lent" ? `${l.person} ติดเรา` : `เราติด ${l.person}` }}</b><b :class="{ income: l.direction === 'lent' }">{{ formatBaht(l.remaining) }}</b></span>
        <small :class="{ error: reminder(l).late }">{{ reminder(l).text }}</small>
        <div class="actions"><button class="quiet" @click="editLoan(l)">วันเตือน</button><button class="quiet" @click="repay(l)">คืนเงิน</button></div>
      </article>
    </template>

    <template v-else>
      <button v-for="i in plan.incomes" :key="i.id" class="item" :aria-label="`แก้ไข ${i.name}`" @click="editIncome(i)">
        <span class="line"><b>{{ i.name }}</b><b class="income">+{{ formatBaht(i.amount) }}</b></span>
        <small>{{ i.dueDay === 31 ? "ทุกสิ้นเดือน" : `ทุกวันที่ ${i.dueDay}` }}</small>
      </button>
    </template>

    <button class="quiet add" @click="empty[kind].run">{{ empty[kind].action }}</button>
  </template>

  <FieldsSheet v-if="sheet" :key="sheet.id" v-bind="sheet.props" @close="sheet = null" />
</template>

<style scoped>
.item { display: grid; gap: 4px; width: 100%; padding: 14px 16px; text-align: left; border-bottom: 1px solid var(--rule); }
.line { display: flex; justify-content: space-between; gap: 12px; font-size: 17px; }
.line b:first-child { overflow-wrap: anywhere; }
.line b:last-child { white-space: nowrap; }
small { font-size: 14px; color: var(--muted); }
small.error { color: var(--danger); font-weight: 600; }
.track { height: 8px; margin: 4px 0; border-radius: 4px; background: var(--rule); overflow: hidden; }
.track i { display: block; height: 100%; border-radius: 4px; background: var(--income); }
.track .near { background: var(--spend); }
.track .over { background: var(--danger); }
.actions { display: flex; gap: 8px; margin-top: 8px; }
.actions button { flex: 1; min-height: 44px; }
.add { margin: 16px; }
</style>
