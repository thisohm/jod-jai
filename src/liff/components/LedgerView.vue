<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { TransactionDto, TransactionPage } from "../../shared/api-types";
import { formatDate } from "../../worker/date";
import { api, messageOf } from "../api";
import { openNew, store, weekday } from "../store";
import EntryRow from "./EntryRow.vue";

const search = ref("");
const items = ref<TransactionDto[]>([]);
const hasMore = ref(false);
const state = ref<"loading" | "ready" | "error">("loading");
const problem = ref("");
const searching = computed(() => search.value.trim() !== "");

let latest = 0;
async function load(more = false) {
  const request = ++latest;
  if (!more) state.value = "loading";
  const query = new URLSearchParams({ offset: String(more ? items.value.length : 0) });
  // ค้นหาทุกเดือน ไม่งั้นต้องจำให้ได้ก่อนว่าจดไว้เดือนไหน
  if (searching.value) query.set("q", search.value.trim());
  else query.set("month", store.month);
  if (store.filter) query.set("category", store.filter);
  try {
    const page = await api<TransactionPage>("GET", `/transactions?${query}`);
    if (request !== latest) return;
    items.value = more ? [...items.value, ...page.items] : page.items;
    hasMore.value = page.hasMore;
    state.value = "ready";
  } catch (error) {
    if (request !== latest) return;
    problem.value = messageOf(error);
    state.value = "error";
  }
}

let timer = 0;
watch(search, () => {
  clearTimeout(timer);
  timer = window.setTimeout(load, 250);
});
watch(() => [store.month, store.filter, store.version], () => load(), { immediate: true });

const days = computed(() => {
  const groups: { date: string; items: TransactionDto[] }[] = [];
  for (const tx of items.value) {
    const last = groups.at(-1);
    if (last?.date === tx.occurredOn) last.items.push(tx);
    else groups.push({ date: tx.occurredOn, items: [tx] });
  }
  return groups;
});
</script>

<template>
  <div class="tools">
    <input v-model="search" class="field" type="search" placeholder="ค้นหาทุกเดือน" aria-label="ค้นหารายการทุกเดือน" />
    <select v-model="store.filter" class="field" aria-label="กรองตามหมวด">
      <option value="">ทุกหมวด</option>
      <option v-if="store.filter === 'none'" value="none">ไม่มีหมวด</option>
      <optgroup v-for="group in [{ type: 'expense', label: 'รายจ่าย' }, { type: 'income', label: 'รายรับ' }]" :key="group.type" :label="group.label">
        <option v-for="c in store.categories.filter((c) => c.type === group.type)" :key="c.id" :value="c.id">{{ c.name }}</option>
      </optgroup>
    </select>
  </div>

  <p v-if="state === 'loading' && items.length === 0" class="note" role="status">กำลังโหลดรายการ</p>
  <div v-else-if="state === 'error'" class="note" role="alert">
    <strong>โหลดรายการไม่ได้</strong>{{ problem }}
    <br /><button class="primary" @click="load()">ลองอีกครั้ง</button>
  </div>
  <div v-else-if="items.length === 0" class="note">
    <template v-if="searching || store.filter">
      <strong>ไม่พบรายการ</strong>ลองใช้คำสั้นลง หรือเลือกทุกหมวด
    </template>
    <template v-else>
      <strong>เดือนนี้ยังไม่ได้จด</strong>จดที่นี่ หรือพิมพ์ในแชต เช่น กาแฟ 65
      <br /><button class="primary" @click="openNew()">จดรายการ</button>
    </template>
  </div>

  <div v-else class="ledger" :class="{ stale: state === 'loading' }">
    <section v-for="day in days" :key="day.date" :aria-label="formatDate(day.date)">
      <div class="date" aria-hidden="true">
        <b>{{ Number(day.date.slice(8)) }}</b>
        <span>{{ searching ? formatDate(day.date).split(" ").slice(1).join(" ") : weekday(day.date) }}</span>
      </div>
      <div><EntryRow v-for="tx in day.items" :key="tx.id" :tx="tx" /></div>
    </section>
    <button v-if="hasMore" class="quiet more" @click="load(true)">ดูเพิ่ม</button>
  </div>
</template>

<style scoped>
.tools { display: grid; grid-template-columns: 1fr 132px; gap: 8px; padding: 12px 14px; }
select.field { padding-right: 6px; }
.ledger { border-top: 1px solid var(--rule); background: linear-gradient(var(--margin), var(--margin)) var(--gutter) 0 / 2px 100% no-repeat; }
.stale { opacity: .55; }
section { display: grid; grid-template-columns: var(--gutter) 1fr; padding-left: 0; }
section > div:last-child { padding-left: 2px; }
.date { display: grid; align-content: start; justify-items: center; padding-top: 9px; line-height: 1.15; border-bottom: 1px solid var(--rule); }
.date b { font-size: 23px; font-weight: 700; color: var(--strong); }
.date span { font-size: 12px; color: var(--muted); text-align: center; padding: 0 4px; }
.more { display: block; margin: 16px auto; }
</style>
