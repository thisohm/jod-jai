<script setup lang="ts">
import { reactive, ref } from "vue";
import { toSatang } from "../../shared/money";
import { categoryColor } from "../../shared/colors";
import { messageOf } from "../api";
import { changed, store } from "../store";
import BottomSheet from "./BottomSheet.vue";
import DateField from "./DateField.vue";

export type Field =
  | { key: string; kind: "text"; label: string; placeholder?: string }
  | { key: string; kind: "money"; label: string; placeholder?: string }
  | { key: string; kind: "date"; label: string }
  | { key: string; kind: "day"; label: string }
  | { key: string; kind: "choice"; label: string; options: { value: string; label: string }[] }
  | { key: string; kind: "category"; label: string; type: "income" | "expense" };

export type Values = Record<string, string>;

/** ฟอร์มสั้นของหน้าวางแผน ค่าทุกช่องเป็นข้อความ ช่องเงินแปลงเป็นสตางค์ก่อนส่ง */
const props = defineProps<{
  title: string;
  note?: string;
  fields: Field[];
  initial: Values;
  submit: string;
  save: (values: Values, satang: Record<string, number>) => Promise<string>;
  remove?: { warning: string; run: () => Promise<string> };
}>();
const emit = defineEmits<{ close: [] }>();
const values = reactive<Values>({ ...props.initial });
const problem = ref("");
const busy = ref(false);
const confirming = ref(false);

async function run(action: () => Promise<string>) {
  busy.value = true;
  problem.value = "";
  try {
    const message = await action();
    emit("close");
    changed(message);
  } catch (error) {
    problem.value = messageOf(error);
  } finally {
    busy.value = false;
  }
}

function submitForm() {
  const satang: Record<string, number> = {};
  for (const field of props.fields) {
    const value = values[field.key]?.trim() ?? "";
    if (field.kind === "money") {
      const amount = toSatang(value);
      if (amount === null) return void (problem.value = `${field.label}: ใส่เป็นตัวเลข เช่น 1,500`);
      satang[field.key] = amount;
    } else if (field.kind !== "date" && !value) return void (problem.value = `ใส่${field.label}`);
  }
  void run(() => props.save(values, satang));
}

function removeIt() {
  if (confirming.value) void run(props.remove!.run);
  else confirming.value = true;
}
</script>

<template>
  <BottomSheet :title="title" @close="emit('close')">
    <form @submit.prevent="submitForm">
      <p v-if="note" class="muted">{{ note }}</p>
      <template v-for="field in fields" :key="field.key">
        <label v-if="field.kind === 'text'" class="stack">{{ field.label }}<input v-model="values[field.key]" class="field" maxlength="40" autocomplete="off" :placeholder="field.placeholder" /></label>
        <label v-else-if="field.kind === 'money'" class="stack">{{ field.label }} (บาท)<input v-model="values[field.key]" class="field" inputmode="decimal" autocomplete="off" :placeholder="field.placeholder" /></label>
        <DateField v-else-if="field.kind === 'date'" v-model="values[field.key]!" :label="field.label" optional />
        <label v-else-if="field.kind === 'day'" class="stack">
          {{ field.label }}
          <select v-model="values[field.key]" class="field">
            <option v-for="d in 30" :key="d" :value="String(d)">ทุกวันที่ {{ d }}</option>
            <option value="31">ทุกสิ้นเดือน</option>
          </select>
        </label>
        <div v-else-if="field.kind === 'choice'" class="segmented" role="group" :aria-label="field.label">
          <button v-for="o in field.options" :key="o.value" type="button" :aria-pressed="values[field.key] === o.value" @click="values[field.key] = o.value">{{ o.label }}</button>
        </div>
        <fieldset v-else>
          <legend>{{ field.label }}</legend>
          <div class="chips">
            <button v-for="c in store.categories.filter((c) => c.type === field.type)" :key="c.id" type="button" :aria-pressed="values[field.key] === c.id" @click="values[field.key] = c.id">
              <i class="dot" :style="{ background: categoryColor(c.name) }" />{{ c.name }}
            </button>
          </div>
        </fieldset>
      </template>
      <p v-if="confirming" class="muted">{{ remove!.warning }}</p>
      <p v-if="problem" class="error" role="alert">{{ problem }}</p>
      <div class="actions">
        <button v-if="remove" type="button" class="danger" :disabled="busy" @click="removeIt">{{ confirming ? "กดอีกครั้งเพื่อลบ" : "ลบ" }}</button>
        <button class="primary" :disabled="busy">{{ submit }}</button>
      </div>
    </form>
  </BottomSheet>
</template>
