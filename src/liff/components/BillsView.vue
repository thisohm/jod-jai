<script setup lang="ts">
import { computed, ref } from "vue";
import type { BillDto } from "../../shared/api-types";
import { formatBaht } from "../../shared/money";
import { daysBetween, formatDate } from "../../worker/date";
import { loadBills, store, today } from "../store";
import BillSheet from "./BillSheet.vue";
import PaySheet from "./PaySheet.vue";

const editing = ref<null | { bill: BillDto | null }>(null);
const paying = ref<BillDto | null>(null);
const soon = computed(() => store.bills?.filter((b) => b.next && daysBetween(today(), b.next.dueDate) <= 7) ?? []);
const total = computed(() => soon.value.reduce((sum, b) => sum + (b.amountSatang ?? 0), 0));

const schedule = (bill: BillDto) =>
  bill.repeat === "once" ? "ครั้งเดียว" : bill.dueDay === 31 ? "ทุกสิ้นเดือน" : `ทุกวันที่ ${bill.dueDay}`;

function due(bill: BillDto): { text: string; tone: string } {
  if (!bill.next) return { text: "รองวดถัดไป", tone: "" };
  const days = daysBetween(today(), bill.next.dueDate);
  if (bill.overdue > 1) return { text: `ค้าง ${bill.overdue} งวด`, tone: "late" };
  if (days < 0) return { text: `เลย ${-days} วัน`, tone: "late" };
  if (days === 0) return { text: "ครบวันนี้", tone: "late" };
  return { text: `อีก ${days} วัน`, tone: days <= 3 ? "near" : "" };
}
</script>

<template>
  <header>
    <h1>บิล</h1>
    <p v-if="store.bills">
      {{ soon.length === 0 ? "ไม่มีบิลต้องจ่ายใน 7 วันนี้" : `ต้องจ่ายใน 7 วัน ${soon.length} บิล${total ? ` รวม ${formatBaht(total)} บาท` : ""}` }}
    </p>
  </header>

  <div v-if="store.billsError" class="note" role="alert">
    <strong>โหลดบิลไม่ได้</strong>{{ store.billsError }}
    <br /><button class="primary" @click="loadBills">ลองอีกครั้ง</button>
  </div>
  <p v-else-if="!store.bills" class="note" role="status">กำลังโหลดบิล</p>
  <div v-else-if="store.bills.length === 0" class="note">
    <strong>ยังไม่มีบิล</strong>เพิ่มไว้ แล้วบอตจะเตือนในแชตก่อนครบกำหนด 3 วัน
    <br /><button class="primary" @click="editing = { bill: null }">เพิ่มบิล</button>
  </div>
  <template v-else>
    <article v-for="bill in store.bills" :key="bill.id">
      <button class="info" :aria-label="`แก้ไขบิล ${bill.name}`" @click="editing = { bill }">
        <b>{{ bill.name }}</b>
        <span class="amount">{{ bill.amountSatang === null ? "ยอดไม่คงที่" : formatBaht(bill.amountSatang) }}</span>
        <small>{{ schedule(bill) }}<template v-if="bill.next">, {{ formatDate(bill.next.dueDate) }}</template></small>
        <span v-if="bill.installments" class="steps">
          <i><i :style="{ width: `${((bill.installments.next - 1) / bill.installments.total) * 100}%` }" /></i>
          งวด {{ bill.installments.next }}/{{ bill.installments.total }}
        </span>
      </button>
      <div class="actions">
        <span class="due" :class="due(bill).tone">{{ due(bill).text }}</span>
        <button class="quiet" @click="editing = { bill }">แก้ไข</button>
        <button v-if="bill.next" class="primary" @click="paying = bill">จ่ายแล้ว</button>
      </div>
    </article>
    <button class="quiet add" @click="editing = { bill: null }">เพิ่มบิล</button>
  </template>

  <BillSheet v-if="editing" :bill="editing.bill" @close="editing = null" />
  <PaySheet v-if="paying" :bill="paying" @close="paying = null" />
</template>

<style scoped>
header { background: var(--ink); color: #fff; padding: 18px 18px 20px; }
h1 { font-size: 22px; }
header p { color: var(--ink-soft); font-size: 15px; }
article { padding: 14px 16px; border-bottom: 1px solid var(--rule); }
.info { display: grid; grid-template-columns: 1fr auto; gap: 0 12px; width: 100%; text-align: left; font-size: 17px; }
.info b { overflow-wrap: anywhere; }
.amount { font-weight: 700; }
.info small { font-size: 14px; color: var(--muted); }
.steps { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; margin-top: 6px; font-size: 14px; font-weight: 600; }
.steps > i { flex: 1; height: 7px; border-radius: 4px; background: var(--rule); overflow: hidden; }
.steps > i > i { display: block; height: 100%; background: var(--income); }
.actions { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
.actions button { min-height: 44px; }
.due { margin-right: auto; font-weight: 600; font-size: 14px; color: var(--muted); }
.due.near { color: #8a5a00; }
.due.late { color: var(--expense); }
.add { margin: 16px; }
</style>
