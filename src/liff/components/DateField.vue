<script setup lang="ts">
import { computed, ref } from "vue";
import { addDays, formatDate } from "../../worker/date";
import { today } from "../store";

/** ช่องวันที่ของเบราว์เซอร์แสดงตามภาษาเครื่อง จึงแสดงวันแบบไทยเองแล้ววางช่องจริงไว้ข้างบนแบบโปร่งใส */
defineProps<{ label: string; quick?: boolean; optional?: boolean }>();
const model = defineModel<string>({ required: true });
const input = ref<HTMLInputElement>();
const shortcuts = computed(() => [
  { label: "วันนี้", date: today() },
  { label: "เมื่อวาน", date: addDays(today(), -1) },
]);

function open() {
  try {
    input.value?.showPicker();
  } catch {
    // เบราว์เซอร์รุ่นเก่าเปิดตัวเลือกเองเมื่อแตะช่อง
  }
}
</script>

<template>
  <fieldset class="date">
    <legend>{{ label }}</legend>
    <div class="row">
      <div v-if="quick" class="chips">
        <button v-for="s in shortcuts" :key="s.label" type="button" :aria-pressed="model === s.date" @click="model = s.date">{{ s.label }}</button>
      </div>
      <div class="field pick">
        <span aria-hidden="true" :class="{ muted: !model }">{{ model ? formatDate(model) : "ไม่กำหนด" }}</span>
        <input ref="input" v-model="model" type="date" min="2000-01-01" max="2099-12-31" :aria-label="label" @click="open" />
      </div>
      <button v-if="optional && model" type="button" class="clear" @click="model = ''">ล้าง</button>
    </div>
  </fieldset>
</template>

<style scoped>
.row { display: flex; flex-wrap: wrap; gap: 8px; }
.chips button { min-height: 48px; }
.pick { position: relative; flex: 1; min-width: 132px; display: flex; align-items: center; }
.pick:focus-within { outline: 3px solid #2f6bff; outline-offset: 2px; }
.pick input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.clear { min-width: 48px; font-weight: 600; color: var(--link); }
</style>
