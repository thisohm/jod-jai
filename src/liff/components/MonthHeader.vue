<script setup lang="ts">
import { formatBaht } from "../../shared/money";
import { formatMonth } from "../../worker/date";
import type { AllowanceDto } from "../../shared/api-types";
import { go, setMonth, shiftMonth, store, today } from "../store";

const allowanceLine = (a: AllowanceDto) =>
  a.remaining < 0
    ? `ขาดอีก ${formatBaht(-a.remaining)} บาท เมื่อรวมบิลที่ยังไม่จ่าย`
    : `ใช้ได้วันละ ${formatBaht(a.perDay)} บาท อีก ${a.daysLeft} วัน`;
</script>

<template>
  <header>
    <div class="month">
      <button aria-label="เดือนก่อน" @click="setMonth(shiftMonth(store.month, -1))">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      </button>
      <h1>{{ formatMonth(store.month) }}</h1>
      <button aria-label="เดือนถัดไป" @click="setMonth(shiftMonth(store.month, 1))">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
      </button>
      <button v-if="!today().startsWith(store.month)" class="now" @click="setMonth(today().slice(0, 7))">เดือนนี้</button>
      <button class="gear" aria-label="ตั้งค่า" @click="go('settings')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4" /></svg>
      </button>
    </div>
    <dl :aria-busy="!store.data">
      <div><dt>รับ</dt><dd>{{ store.data ? formatBaht(store.data.income) : "…" }}</dd></div>
      <div><dt>จ่าย</dt><dd>{{ store.data ? formatBaht(store.data.expense) : "…" }}</dd></div>
      <div class="left"><dt>คงเหลือ</dt><dd>{{ store.data ? formatBaht(store.data.income - store.data.expense) : "…" }}</dd></div>
    </dl>
    <p v-if="store.data?.allowance" class="daily" :class="{ short: store.data.allowance.remaining < 0 }">
      {{ allowanceLine(store.data.allowance) }}
    </p>
  </header>
</template>

<style scoped>
header { background: var(--header); color: #fff; padding: 10px 14px 16px; }
.month { display: flex; align-items: center; }
.month button { width: 44px; height: 44px; display: grid; place-items: center; }
h1 { font-size: 20px; font-weight: 700; min-width: 104px; text-align: center; }
svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
.gear { margin-left: auto; }
.now + .gear { margin-left: 0; }
.month .now { width: auto; margin-left: auto; padding: 0 8px; color: var(--marigold); font-weight: 600; }
.daily { margin: 12px 10px 0; padding-top: 10px; border-top: 1px solid #3a4878; font-weight: 600; }
.daily.short { color: #ffb4ae; }
dl { display: grid; grid-template-columns: 1fr 1fr 1.15fr; gap: 8px; padding: 6px 10px 0; }
dt { font-size: 13px; color: var(--ink-soft); }
dd { font-size: clamp(14px, 4.5vw, 17px); font-weight: 600; overflow-wrap: anywhere; }
.left dd { font-weight: 700; color: var(--marigold); }
:focus-visible { outline-color: var(--marigold); }
</style>
