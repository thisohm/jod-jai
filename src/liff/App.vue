<script setup lang="ts">
import { onMounted, ref } from "vue";
import type { TransactionDto } from "../shared/api-types";
import { ApiFailure, api, messageOf, signIn } from "./api";
import BillsView from "./components/BillsView.vue";
import CalendarView from "./components/CalendarView.vue";
import PlanView from "./components/PlanView.vue";
import SettingsView from "./components/SettingsView.vue";
import CategoriesView from "./components/CategoriesView.vue";
import EntrySheet from "./components/EntrySheet.vue";
import LedgerView from "./components/LedgerView.vue";
import MonthHeader from "./components/MonthHeader.vue";
import SummaryView from "./components/SummaryView.vue";
import { PLAN_VIEWS, go, loadBills, loadCategories, loadMonth, loadPlan, openEdit, openNew, setMonth, store, toast, type View, undo } from "./store";

const state = ref<"loading" | "ready" | "no-account" | "error">("loading");
const problem = ref("");

const tabs: { view: View; label: string; icon: string }[] = [
  { view: "ledger", label: "สมุด", icon: "M6 3h13v18H6zM9 3v18M12 8h4M12 12h4" },
  { view: "calendar", label: "ปฏิทิน", icon: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" },
  { view: "summary", label: "สรุป", icon: "M5 20v-7M12 20V4M19 20v-11" },
  { view: "bills", label: "วางแผน", icon: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" },
];

/** หน้าที่ไม่ผูกกับเดือน */
const planViews = new Set<View>(PLAN_VIEWS.map((v) => v.view));
const standalone = new Set<View>([...planViews, "categories", "settings"]);
const isView = (view: string | null): view is View => view !== null && (standalone.has(view as View) || tabs.some((t) => t.view === view));
/** แท็บที่หน้านี้สังกัด */
const tabOf = (view: View): View => (planViews.has(view) ? "bills" : view === "categories" ? "summary" : view);

async function start() {
  state.value = "loading";
  try {
    if (!(await signIn())) return;
    // อ่านหลัง liff.init เพราะ LIFF เติม query ของลิงก์ให้ตอนนั้น
    const query = new URLSearchParams(location.search);
    const view = query.get("view");
    if (isView(view)) store.view = view;
    const month = query.get("month");
    if (month && /^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) setMonth(month);
    await Promise.all([loadCategories(), loadMonth(), loadBills(), loadPlan()]);
    history.replaceState({ view: store.view }, "");
    state.value = "ready";
    const id = query.get("tx");
    if (id) await openById(id);
  } catch (error) {
    if (error instanceof ApiFailure && error.message === "no-account") state.value = "no-account";
    else {
      problem.value = messageOf(error);
      state.value = "error";
    }
  }
}

async function openById(id: string) {
  history.replaceState({ view: store.view }, "", location.pathname);
  try {
    const tx = await api<TransactionDto>("GET", `/transactions/${encodeURIComponent(id)}`);
    setMonth(tx.occurredOn.slice(0, 7));
    openEdit(tx);
  } catch (error) {
    toast(messageOf(error));
  }
}

addEventListener("popstate", (event) => {
  if (isView(event.state?.view)) store.view = event.state.view;
});

onMounted(start);
</script>

<template>
  <p v-if="state === 'loading'" class="note" role="status">กำลังเปิดสมุด</p>

  <div v-else-if="state === 'no-account'" class="note">
    <strong>ยังไม่พบสมุดของคุณ</strong>
    เพิ่มจดจ่ายเป็นเพื่อน แล้วพิมพ์ในแชต เช่น กาแฟ 65 จากนั้นเปิดหน้านี้อีกครั้ง ถ้าเคยจดแล้วแต่ยังเห็นหน้านี้ ให้แจ้งผู้ดูแลบอต
    <br /><button class="primary" @click="start">ลองอีกครั้ง</button>
  </div>

  <div v-else-if="state === 'error'" class="note" role="alert">
    <strong>เปิดสมุดไม่ได้</strong>{{ problem }}
    <br /><button class="primary" @click="start">ลองอีกครั้ง</button>
  </div>

  <template v-else>
    <MonthHeader v-if="!standalone.has(store.view)" />
    <main>
      <div v-if="store.loadError && !standalone.has(store.view)" class="note" role="alert">
        <strong>โหลดเดือนนี้ไม่ได้</strong>{{ store.loadError }}
        <br /><button class="primary" @click="loadMonth">ลองอีกครั้ง</button>
      </div>
      <LedgerView v-else-if="store.view === 'ledger'" />
      <CalendarView v-else-if="store.view === 'calendar'" />
      <SummaryView v-else-if="store.view === 'summary'" />
      <BillsView v-else-if="store.view === 'bills'" />
      <CategoriesView v-else-if="store.view === 'categories'" />
      <SettingsView v-else-if="store.view === 'settings'" />
      <PlanView v-else />
    </main>

    <nav aria-label="หน้าหลัก">
      <template v-for="(tab, i) in tabs" :key="tab.view">
        <button v-if="i === 2" class="add" aria-label="จดรายการใหม่" @click="openNew(store.view === 'calendar' ? store.day : undefined)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
        </button>
        <button class="tab" :aria-current="tabOf(store.view) === tab.view ? 'page' : undefined" @click="go(tab.view)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="tab.icon" /></svg>{{ tab.label }}
        </button>
      </template>
    </nav>
    <EntrySheet v-if="store.editor" />
  </template>
  <div v-if="store.toast" class="toast" role="status">{{ store.toast.text }}<button v-if="store.toast.undo" @click="undo">เลิกทำ</button></div>
</template>

<style scoped>
nav { position: fixed; inset: auto 0 0; max-width: 560px; margin: 0 auto; height: var(--nav); padding: 0 6px env(safe-area-inset-bottom); display: grid; grid-template-columns: 1fr 1fr 72px 1fr 1fr; align-items: center; background: var(--paper); border-top: 1px solid var(--rule); z-index: 2; }
svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.tab { height: 60px; display: grid; justify-items: center; align-content: center; gap: 1px; font-size: 13px; font-weight: 600; color: var(--muted); }
.tab[aria-current] { color: var(--strong); }
.tab[aria-current] svg { stroke-width: 2.6; }
.add { width: 56px; height: 56px; margin: auto; display: grid; place-items: center; border-radius: 16px; background: var(--marigold); color: var(--ink); }
.add svg { width: 30px; height: 30px; stroke-width: 2.8; }
.toast button { min-height: 44px; margin: -10px -10px -10px 8px; padding: 0 10px; color: var(--marigold); font-weight: 700; }
.toast { display: flex; align-items: center; position: fixed; left: 50%; bottom: calc(var(--nav) + 14px); transform: translateX(-50%); background: var(--toast); color: #fff; padding: 10px 18px; border-radius: 10px; font-weight: 600; z-index: 3; width: max-content; max-width: calc(100% - 32px); }
</style>
