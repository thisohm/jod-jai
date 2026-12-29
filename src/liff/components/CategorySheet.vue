<script setup lang="ts">
import { ref } from "vue";
import type { CategoryDto, TxType } from "../../shared/api-types";
import { api, messageOf } from "../api";
import { changed, loadCategories, store } from "../store";
import BottomSheet from "./BottomSheet.vue";

const props = defineProps<{ category: CategoryDto | null; type: TxType }>();
const emit = defineEmits<{ close: [] }>();

const name = ref(props.category?.name ?? "");
const keywords = ref(props.category?.keywords.join(", ") ?? "");
const problem = ref("");
const busy = ref(false);
const confirming = ref(false);

async function submit(action: () => Promise<unknown>, message: string) {
  busy.value = true;
  problem.value = "";
  try {
    await action();
    await loadCategories();
    emit("close");
    changed(message);
  } catch (error) {
    problem.value = messageOf(error);
  } finally {
    busy.value = false;
  }
}

function save() {
  if (!name.value.trim()) {
    problem.value = "ใส่ชื่อหมวด";
    return;
  }
  const body = { name: name.value, type: props.type, keywords: keywords.value.split(/[,\n]/) };
  const { category } = props;
  void submit(
    () => api(category ? "PATCH" : "POST", category ? `/categories/${category.id}` : "/categories", body),
    category ? "แก้ไขหมวดแล้ว" : "เพิ่มหมวดแล้ว",
  );
}

function remove() {
  if (!confirming.value) {
    confirming.value = true;
    return;
  }
  if (store.filter === props.category!.id) store.filter = "";
  void submit(() => api("DELETE", `/categories/${props.category!.id}`), "ลบหมวดแล้ว");
}
</script>

<template>
  <BottomSheet :title="category ? 'แก้ไขหมวด' : `เพิ่มหมวด${type === 'expense' ? 'รายจ่าย' : 'รายรับ'}`" @close="emit('close')">
    <form @submit.prevent="save">
      <label class="stack">ชื่อหมวด<input v-model="name" class="field" maxlength="30" autocomplete="off" placeholder="เช่น สัตว์เลี้ยง" /></label>
      <label class="stack">
        คำช่วยจำ
        <textarea v-model="keywords" class="field" rows="3" placeholder="เช่น อาหารแมว, ทรายแมว, หมอแมว" />
        <span class="muted hint">คั่นด้วยเครื่องหมายจุลภาค มีผลกับรายการที่จดหลังจากนี้</span>
      </label>
      <p v-if="category?.learned.length" class="muted hint">จำจากที่คุณเคยแก้: {{ category.learned.join(", ") }}</p>
      <p v-if="confirming" class="muted">รายการในหมวดนี้จะย้ายไปหมวดอื่นๆ และงบของหมวดนี้จะถูกลบ</p>
      <p v-if="problem" class="error" role="alert">{{ problem }}</p>
      <div class="actions">
        <button v-if="category?.removable" type="button" class="danger" :disabled="busy" @click="remove">{{ confirming ? "กดอีกครั้งเพื่อลบ" : "ลบ" }}</button>
        <button class="primary" :disabled="busy">{{ category ? "บันทึก" : "เพิ่มหมวด" }}</button>
      </div>
    </form>
  </BottomSheet>
</template>

<style scoped>
textarea { resize: vertical; }
.hint { font-weight: 400; font-size: 14px; }
</style>
