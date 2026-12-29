<script setup lang="ts">
import { ref } from "vue";
import type { CategoryDto, TxType } from "../../shared/api-types";
import { categoryColor } from "../../shared/colors";
import { store } from "../store";
import CategorySheet from "./CategorySheet.vue";

const editing = ref<null | { category: CategoryDto | null; type: TxType }>(null);
const groups: { type: TxType; label: string }[] = [
  { type: "expense", label: "หมวดรายจ่าย" },
  { type: "income", label: "หมวดรายรับ" },
];
const of = (type: TxType, mine: boolean) => store.categories.filter((c) => c.type === type && c.mine === mine);
</script>

<template>
  <header><button class="back" @click="store.view = 'summary'">กลับไปสรุป</button><h1>หมวด</h1><p>ใส่คำที่ใช้บ่อยไว้ในหมวด แล้วบอตจะเลือกหมวดนั้นให้ตอนจดในแชต</p></header>
  <section v-for="group in groups" :key="group.type">
    <h2>{{ group.label }}</h2>
    <button v-for="c in of(group.type, true)" :key="c.id" class="row" @click="editing = { category: c, type: c.type }">
      <i class="dot" :style="{ background: categoryColor(c.name) }" />
      <span><b>{{ c.name }}</b><small>{{ c.keywords.join(", ") || "ยังไม่มีคำช่วยจำ" }}</small></span>
      <em>แก้ไข</em>
    </button>
    <button class="quiet" @click="editing = { category: null, type: group.type }">เพิ่ม{{ group.label }}</button>
    <h3>หมวดเริ่มต้น</h3>
    <ul>
      <li v-for="c in of(group.type, false)" :key="c.id"><i class="dot" :style="{ background: categoryColor(c.name) }" />{{ c.name }}</li>
    </ul>
  </section>
  <CategorySheet v-if="editing" :category="editing.category" :type="editing.type" @close="editing = null" />
</template>

<style scoped>
header { background: var(--ink); color: #fff; padding: 18px 18px 20px; }
.back { min-height: 44px; margin-top: -10px; color: var(--marigold); font-weight: 600; }
h1 { font-size: 22px; }
header p { color: var(--ink-soft); font-size: 15px; }
section { padding: 18px 16px 20px; }
section + section { border-top: 8px solid var(--field); }
h2 { font-size: 18px; }
h3 { font-size: 14px; font-weight: 600; color: var(--muted); margin: 18px 0 8px; }
.row { display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; padding: 12px 0; border-bottom: 1px solid var(--rule); }
.row span { flex: 1; min-width: 0; display: grid; }
.row b { font-weight: 600; }
.row small { color: var(--muted); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row em { font-style: normal; font-weight: 600; font-size: 14px; color: #2355cc; }
.quiet { margin-top: 14px; }
ul { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: 8px 18px; }
li { display: inline-flex; align-items: center; gap: 8px; }
</style>
