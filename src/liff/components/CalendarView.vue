<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { TransactionDto, TransactionPage } from "../../shared/api-types";
import { formatBaht } from "../../shared/money";
import { dateInMonth, formatDate } from "../../worker/date";
import { api, messageOf } from "../api";
import { openNew, store, today, WEEKDAYS, weekdayIndex } from "../store";
import EntryRow from "./EntryRow.vue";

const compact = (satang: number) => {
  const baht = Math.round(satang / 100);
  return baht < 100_000 ? baht.toLocaleString("en-US") : `${(baht / 1000).toLocaleString("en-US", { maximumFractionDigits: 0 })}k`;
};

const cells = computed(() => {
  const [year, month] = store.month.split("-").map(Number) as [number, number];
  const count = Number(dateInMonth(year, month, 31).slice(8));
  const totals = new Map(store.data?.days.map((d) => [d.date, d]));
  const highest = Math.max(1, ...(store.data?.days.map((d) => d.expense) ?? []));
  return Array.from({ length: count }, (_, i) => {
    const date = `${store.month}-${String(i + 1).padStart(2, "0")}`;
    const total = totals.get(date);
    const bills = store.data?.bills.filter((b) => b.dueDate === date) ?? [];
    return {
      date,
      day: i + 1,
      expense: total?.expense ?? 0,
      income: total?.income ?? 0,
      bills,
      openBill: bills.some((b) => !b.paid),
      // รากที่สอง ให้วันที่จ่ายน้อยยังเห็นสี แม้มีวันที่จ่ายก้อนใหญ่
      heat: total?.expense ? 0.12 + 0.5 * Math.sqrt(total.expense / highest) : 0,
    };
  });
});
const blanks = computed(() => weekdayIndex(`${store.month}-01`));
const selected = computed(() => cells.value.find((c) => c.date === store.day));

const describe = (cell: (typeof cells.value)[number]) =>
  [
    formatDate(cell.date),
    cell.expense ? `จ่าย ${formatBaht(cell.expense)} บาท` : "",
    cell.income ? `รับ ${formatBaht(cell.income)} บาท` : "",
    cell.bills.length ? `บิล ${cell.bills.map((b) => b.name).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" ");

const items = ref<TransactionDto[]>([]);
const problem = ref("");
let latest = 0;
watch(
  () => [store.day, store.version],
  async ([day], previous) => {
    const request = ++latest;
    if (day !== previous?.[0]) items.value = [];
    problem.value = "";
    try {
      const page = await api<TransactionPage>("GET", `/transactions?date=${store.day}`);
      if (request === latest) items.value = page.items;
    } catch (error) {
      if (request === latest) problem.value = messageOf(error);
    }
  },
  { immediate: true },
);
</script>

<template>
  <div class="grid head" aria-hidden="true"><span v-for="w in WEEKDAYS" :key="w">{{ w }}</span></div>
  <div class="grid">
    <span v-for="n in blanks" :key="`blank-${n}`" class="blank" />
    <button
      v-for="cell in cells"
      :key="cell.date"
      class="cell"
      :class="{ today: cell.date === today() }"
      :style="{ '--heat': cell.heat }"
      :aria-label="describe(cell)"
      :aria-pressed="cell.date === store.day"
      @click="store.day = cell.date"
    >
      <span class="day">{{ cell.day }}<i v-if="cell.bills.length" class="bill" :class="{ open: cell.openBill }" /></span>
      <span v-if="cell.income" class="income">+{{ compact(cell.income) }}</span>
      <span v-if="cell.expense" class="spent">{{ compact(cell.expense) }}</span>
    </button>
  </div>
  <p class="key muted"><span><i class="bill open" />บิลรอจ่าย</span><span><i class="bill" />บิลจ่ายแล้ว</span><span><i class="swatch" />ยิ่งเข้มยิ่งจ่ายมาก</span></p>

  <section v-if="selected" aria-live="polite">
    <h2>{{ formatDate(store.day) }}</h2>
    <button v-for="bill in selected.bills" :key="bill.id" class="due" :class="{ paid: bill.paid }" @click="store.view = 'bills'">
      <i class="bill" :class="{ open: !bill.paid }" />
      <span>{{ bill.name }}{{ bill.installment ? ` งวด ${bill.installment}` : "" }} {{ bill.paid ? "จ่ายแล้ว" : "ครบกำหนด" }}</span>
      <b>{{ bill.amountSatang === null ? "ยอดไม่คงที่" : formatBaht(bill.amountSatang) }}</b>
    </button>
    <EntryRow v-for="tx in items" :key="tx.id" :tx="tx" />
    <p v-if="problem" class="note" role="alert">{{ problem }}</p>
    <button class="quiet" @click="openNew(store.day)">จดเพิ่มในวันที่ {{ selected.day }}</button>
  </section>
</template>

<style scoped>
.grid { display: grid; grid-template-columns: repeat(7, 1fr); }
.head { padding: 10px 0 6px; font-size: 13px; font-weight: 600; color: var(--muted); text-align: center; }
.head span:first-child { color: var(--expense); }
.cell, .blank { min-height: 66px; border-top: 1px solid var(--rule); }
.cell { position: relative; display: flex; flex-direction: column; align-items: stretch; padding: 5px 4px 4px; text-align: right; font-size: 11.5px; line-height: 1.3; font-weight: 600; background: rgb(255 197 61 / var(--heat)); overflow: hidden; }
.cell + .cell { border-left: 1px solid var(--rule); }
.day { display: flex; justify-content: space-between; align-items: center; flex-direction: row-reverse; font-size: 15px; font-weight: 600; margin-bottom: auto; }
.today .day { color: var(--expense); font-weight: 700; }
.cell[aria-pressed="true"] { box-shadow: inset 0 0 0 2.5px var(--ink); }
.spent { color: var(--text); }
.bill { display: inline-block; flex: none; width: 9px; height: 9px; border-radius: 50%; border: 2px solid var(--muted); }
.bill.open { background: var(--expense); border-color: var(--expense); }
.key { display: flex; flex-wrap: wrap; gap: 4px 16px; padding: 10px 14px; font-size: 13px; border-top: 1px solid var(--rule); }
.key span { display: inline-flex; align-items: center; gap: 6px; }
.swatch { width: 14px; height: 14px; border-radius: 3px; background: var(--marigold); }
section { border-top: 8px solid var(--field); }
h2 { font-size: 18px; padding: 14px 18px 8px 14px; border-bottom: 1px solid var(--rule); }
.due { width: 100%; text-align: left; display: flex; align-items: center; gap: 9px; padding: 11px 18px 11px 14px; border-bottom: 1px solid var(--rule); }
.due span { flex: 1; }
.due.paid { color: var(--muted); }
section .quiet { margin: 14px; }
</style>
