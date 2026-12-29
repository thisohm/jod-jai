<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { store } from "../store";

defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();

// เพิ่มประวัติหนึ่งขั้นตอนเปิด ปุ่มย้อนกลับของเครื่องจึงปิดแผ่นนี้แทนการออกจากหน้าเว็บ
let popped = false;
function onPop() {
  popped = true;
  dialog.value?.close();
}
onMounted(() => {
  dialog.value?.showModal();
  history.pushState({ view: store.view, sheet: true }, "");
  addEventListener("popstate", onPop);
});
onBeforeUnmount(() => {
  removeEventListener("popstate", onPop);
  if (!popped) history.back();
});
</script>

<template>
  <!-- dialog ของเบราว์เซอร์จัดการ focus และปุ่ม Esc ให้ -->
  <dialog ref="dialog" :aria-label="title" @close="emit('close')" @click.self="dialog?.close()">
    <div class="sheet">
      <div class="top">
        <h2>{{ title }}</h2>
        <button class="x" aria-label="ปิด" @click="dialog?.close()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <slot />
    </div>
  </dialog>
</template>

<style scoped>
dialog { width: 100%; max-width: 560px; max-height: 94dvh; margin: auto auto 0; padding: 0; border: 0; border-radius: 20px 20px 0 0; background: var(--paper); color: inherit; }
dialog::backdrop { background: rgb(22 34 74 / .55); }
.sheet { padding: 8px 16px calc(16px + env(safe-area-inset-bottom)); }
.top { display: flex; align-items: center; justify-content: space-between; }
h2 { font-size: 20px; }
.x { width: 48px; height: 48px; margin-right: -12px; display: grid; place-items: center; }
svg { width: 24px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; }
@media (prefers-reduced-motion: no-preference) {
  dialog[open] { animation: rise .2s ease-out; }
  @keyframes rise { from { transform: translateY(40px); opacity: 0; } }
}
</style>
