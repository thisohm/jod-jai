<script setup lang="ts">
import { computed, ref } from "vue";
import type { TxType } from "../../shared/api-types";
import { categoryColor } from "../../shared/colors";
import { formatBaht } from "../../shared/money";
import { formatMonth } from "../../worker/date";
import { setMonth, store } from "../store";

const type = ref<TxType>("expense");
const highest = computed(() => Math.max(1, ...(store.data?.trend.flatMap((m) => [m.income, m.expense]) ?? [])));
const rows = computed(() => (type.value === "expense" ? store.data?.expenseByCategory : store.data?.incomeByCategory) ?? []);
const total = computed(() => (type.value === "expense" ? store.data?.expense : store.data?.income) || 1);

function show(categoryId: string | null) {
  store.filter = categoryId ?? "none";
  store.view = "ledger";
  scrollTo(0, 0);
}
</script>

<template>
  <p v-if="!store.data" class="note" role="status">กำลังรวมยอด</p>
  <template v-else>
    <section>
      <h2>ย้อนหลัง 6 เดือน</h2>
      <div class="trend">
        <button
          v-for="m in store.data.trend"
          :key="m.month"
          :aria-pressed="m.month === store.month"
          :aria-label="`${formatMonth(m.month)} รับ ${formatBaht(m.income)} จ่าย ${formatBaht(m.expense)} บาท`"
          @click="setMonth(m.month)"
        >
          <span class="bars">
            <i class="in" :style="{ height: `${(m.income / highest) * 100}%` }" />
            <i class="out" :style="{ height: `${(m.expense / highest) * 100}%` }" />
          </span>
          {{ formatMonth(m.month).split(" ")[0] }}
        </button>
      </div>
      <p class="key muted"><span><i class="in" />รับ</span><span><i class="out" />จ่าย</span></p>
    </section>

    <section>
      <div class="title"><h2>แยกตามหมวด</h2><button @click="store.view = 'categories'">จัดการหมวด</button></div>
      <div class="segmented">
        <button :aria-pressed="type === 'expense'" @click="type = 'expense'">รายจ่าย</button>
        <button :aria-pressed="type === 'income'" @click="type = 'income'">รายรับ</button>
      </div>
      <p v-if="rows.length === 0" class="note">เดือนนี้ยังไม่มี{{ type === "expense" ? "รายจ่าย" : "รายรับ" }}</p>
      <button v-for="row in rows" :key="row.categoryId ?? 'none'" class="category" @click="show(row.categoryId)">
        <span>{{ row.name }}</span>
        <small>{{ Math.round((row.total / total) * 100) }}%</small>
        <b>{{ formatBaht(row.total) }}</b>
        <i class="track"><i :style="{ width: `${Math.max(1.5, (row.total / total) * 100)}%`, background: categoryColor(row.name) }" /></i>
      </button>
    </section>
  </template>
</template>

<style scoped>
section { padding: 18px 16px 20px; }
section + section { border-top: 8px solid var(--field); }
h2 { font-size: 18px; margin-bottom: 12px; }
.title { display: flex; justify-content: space-between; align-items: baseline; }
.title button { min-height: 44px; margin: -10px 0; font-weight: 600; color: #2355cc; }
.trend { display: grid; grid-template-columns: repeat(6, 1fr); }
.trend button { padding: 8px 0 6px; border-radius: 10px; font-size: 13px; font-weight: 600; color: var(--muted); }
.trend button[aria-pressed="true"] { background: var(--field); color: var(--ink); font-weight: 700; }
.bars { display: flex; justify-content: center; align-items: flex-end; gap: 3px; height: 116px; margin-bottom: 6px; }
.bars i { width: 13px; min-height: 2px; border-radius: 3px 3px 0 0; }
.in { background: var(--income); }
.out { background: var(--expense); }
.key { display: flex; gap: 16px; font-size: 13px; margin-top: 10px; }
.key span { display: inline-flex; align-items: center; gap: 6px; }
.key i { width: 11px; height: 11px; border-radius: 3px; }
.category { display: grid; grid-template-columns: 1fr auto minmax(92px, auto); gap: 5px 10px; align-items: baseline; width: 100%; padding: 13px 0 11px; text-align: left; border-bottom: 1px solid var(--rule); }
.category small { color: var(--muted); font-size: 13px; }
.category b { text-align: right; }
.track { grid-column: 1 / -1; height: 7px; border-radius: 4px; background: var(--field); overflow: hidden; }
.track i { display: block; height: 100%; border-radius: 4px; }
</style>
