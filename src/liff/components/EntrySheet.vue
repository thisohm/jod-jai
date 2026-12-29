<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { DeletedTransaction, TransactionDto, TransactionInput, TxType } from "../../shared/api-types";
import { categoryColor } from "../../shared/colors";
import { formatBaht, toSatang } from "../../shared/money";
import { guessCategory } from "../../worker/categories";
import { api, messageOf } from "../api";
import { changed, loadCategories, store } from "../store";
import DateField from "./DateField.vue";
import BottomSheet from "./BottomSheet.vue";

const { tx, date, type: initialType } = store.editor!;
const type = ref<TxType>(initialType);
const amount = ref(tx ? formatBaht(tx.amountSatang) : "");
const note = ref(tx?.note ?? "");
const occurredOn = ref(date);
const picked = ref<string | null>(tx?.categoryId ?? null);
const problem = ref("");
const busy = ref(false);

const options = computed(() => store.categories.filter((c) => c.type === type.value));
// ยังไม่ได้เลือกหมวดเอง ให้เดาจากชื่อด้วยกติกาเดียวกับในแชต
const guessed = computed(() => {
  return guessCategory(note.value.trim() || null, type.value, store.categories)?.id ?? null;
});
const categoryId = computed(() => picked.value ?? guessed.value);
watch(type, () => (picked.value = null));

async function save() {
  const amountSatang = toSatang(amount.value.trim());
  if (amountSatang === null) {
    problem.value = "ใส่ยอดเงินเป็นตัวเลข เช่น 65 หรือ 1,200.50";
    return;
  }
  if (!occurredOn.value) {
    problem.value = "เลือกวันที่";
    return;
  }
  const input: TransactionInput = {
    type: type.value,
    amountSatang,
    note: note.value.trim() || null,
    occurredOn: occurredOn.value,
    categoryId: categoryId.value,
  };
  await submit(async () => {
    await api<TransactionDto>(tx ? "PATCH" : "POST", tx ? `/transactions/${tx.id}` : "/transactions", input);
    return tx ? "แก้ไขแล้ว" : "จดแล้ว";
  });
}

// ลบทันทีแล้วให้เลิกทำได้ แทนการถามยืนยันทุกครั้ง
async function remove() {
  busy.value = true;
  problem.value = "";
  try {
    const deleted = await api<DeletedTransaction>("DELETE", `/transactions/${tx!.id}`);
    store.editor = null;
    changed("ลบแล้ว", async () => {
      await api("POST", "/transactions/restore", deleted);
      changed("นำรายการกลับมาแล้ว");
    });
  } catch (error) {
    problem.value = messageOf(error);
  } finally {
    busy.value = false;
  }
}

async function submit(action: () => Promise<string>) {
  busy.value = true;
  problem.value = "";
  try {
    const message = await action();
    store.editor = null;
    changed(message);
    // หมวดที่แก้อาจถูกจำไว้ใช้เดาครั้งหน้า
    void loadCategories();
  } catch (error) {
    problem.value = messageOf(error);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <BottomSheet :title="tx ? 'แก้ไขรายการ' : 'จดรายการ'" @close="store.editor = null">
    <form @submit.prevent="save">
      <div v-if="!tx?.fromBill" class="segmented">
        <button type="button" :aria-pressed="type === 'expense'" @click="type = 'expense'">รายจ่าย</button>
        <button type="button" :aria-pressed="type === 'income'" @click="type = 'income'">รายรับ</button>
      </div>
      <p v-else class="muted">รายการนี้มาจากการจ่ายบิล ถ้าลบ บิลจะกลับมาค้างจ่าย</p>

      <label class="amount" :class="type">
        <span class="sr">ยอดเงิน</span>
        <input v-model="amount" inputmode="decimal" autocomplete="off" placeholder="0" :autofocus="!tx" />
        <span aria-hidden="true">บาท</span>
      </label>

      <label class="stack">รายการ<input v-model="note" class="field" maxlength="200" autocomplete="off" placeholder="เช่น กาแฟ" /></label>

      <fieldset>
        <legend>หมวด</legend>
        <div class="chips">
          <button v-for="c in options" :key="c.id" type="button" :aria-pressed="c.id === categoryId" @click="picked = c.id">
            <i class="dot" :style="{ background: categoryColor(c.name) }" />{{ c.name }}
          </button>
        </div>
      </fieldset>

      <DateField v-model="occurredOn" label="วันที่" quick />

      <p v-if="problem" class="error" role="alert">{{ problem }}</p>
      <div class="actions">
        <button v-if="tx" type="button" class="danger" :disabled="busy" @click="remove">ลบ</button>
        <button class="primary" :disabled="busy">{{ tx ? "บันทึก" : "จดรายการ" }}</button>
      </div>
    </form>
  </BottomSheet>
</template>

<style scoped>
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.amount { display: flex; align-items: baseline; gap: 10px; border-bottom: 2px solid var(--margin); }
.amount input { flex: 1; min-width: 0; border: 0; background: none; font-size: 44px; font-weight: 700; line-height: 1.35; padding: 0; outline-offset: -2px; }
.amount input:focus-visible { outline: 0; }
.amount:focus-within { border-color: var(--strong); }
</style>
