<script setup lang="ts">
import { computed, ref } from "vue";
import type { BillDto, BillInput } from "../../shared/api-types";
import { categoryColor } from "../../shared/colors";
import { formatBaht, toSatang } from "../../shared/money";
import { guessCategory } from "../../worker/categories";
import { api, messageOf } from "../api";
import { changed, store, today } from "../store";
import BottomSheet from "./BottomSheet.vue";

const props = defineProps<{ bill: BillDto | null }>();
const emit = defineEmits<{ close: [] }>();
const { bill } = props;

const name = ref(bill?.name ?? "");
const amount = ref(bill?.amountSatang ? formatBaht(bill.amountSatang) : "");
const repeat = ref<BillInput["repeat"]>(bill?.repeat ?? "monthly");
const dueDay = ref(bill?.dueDay ?? Number(today().slice(8)));
const dueDate = ref(bill?.next?.dueDate ?? today());
const limited = ref(Boolean(bill?.installments));
const nextNo = ref(bill?.installments?.next ?? 1);
const total = ref<number | "">(bill?.installments?.total ?? "");
const picked = ref<string | null>(bill?.categoryId ?? null);
const problem = ref("");
const busy = ref(false);
const confirming = ref(false);

const options = computed(() => store.categories.filter((c) => c.type === "expense"));
const categoryId = computed(() => {
  if (picked.value) return picked.value;
  const all = store.categories.map((c) => ({ ...c, userId: c.mine ? "me" : null }));
  const guess = guessCategory(name.value.trim() || null, "expense", all)?.id;
  // กติกาเดียวกับในแชต: เดาไม่ออกให้ลงหมวดบ้านและบิล
  return !guess || guess === "exp-other" ? "exp-home" : guess;
});

async function submit(action: () => Promise<unknown>, message: string) {
  busy.value = true;
  problem.value = "";
  try {
    await action();
    emit("close");
    changed(message);
  } catch (error) {
    problem.value = messageOf(error);
  } finally {
    busy.value = false;
  }
}

function save() {
  const typed = amount.value.trim();
  const amountSatang = typed ? toSatang(typed) : null;
  if (!name.value.trim()) problem.value = "ใส่ชื่อบิล";
  else if (typed && amountSatang === null) problem.value = "ใส่ยอดเงินเป็นตัวเลข เช่น 599 หรือเว้นว่างถ้ายอดไม่คงที่";
  else if (repeat.value === "monthly" && limited.value && !(total.value && nextNo.value >= 1 && nextNo.value <= total.value)) {
    problem.value = "ใส่จำนวนงวดทั้งหมด และงวดถัดไปต้องไม่เกินจำนวนนั้น";
  } else {
    const input: BillInput = {
      name: name.value,
      amountSatang,
      categoryId: categoryId.value,
      repeat: repeat.value,
      dueDay: dueDay.value,
      dueDate: dueDate.value,
      installments: repeat.value === "monthly" && limited.value ? { next: nextNo.value, total: Number(total.value) } : null,
    };
    void submit(() => api(bill ? "PATCH" : "POST", bill ? `/bills/${bill.id}` : "/bills", input), bill ? "แก้ไขบิลแล้ว" : "เพิ่มบิลแล้ว");
  }
}

function remove() {
  if (!confirming.value) confirming.value = true;
  else void submit(() => api("DELETE", `/bills/${bill!.id}`), "ลบบิลแล้ว");
}
</script>

<template>
  <BottomSheet :title="bill ? 'แก้ไขบิล' : 'เพิ่มบิล'" @close="emit('close')">
    <form @submit.prevent="save">
      <div v-if="!bill" class="segmented">
        <button type="button" :aria-pressed="repeat === 'monthly'" @click="repeat = 'monthly'">ทุกเดือน</button>
        <button type="button" :aria-pressed="repeat === 'once'" @click="repeat = 'once'">ครั้งเดียว</button>
      </div>
      <label class="stack">ชื่อบิล<input v-model="name" class="field" maxlength="40" autocomplete="off" placeholder="เช่น ค่าเน็ต" /></label>
      <div class="pair">
        <label class="stack">ยอด (บาท)<input v-model="amount" class="field" inputmode="decimal" autocomplete="off" placeholder="ไม่คงที่" /></label>
        <label v-if="repeat === 'monthly'" class="stack">
          ครบกำหนด
          <select v-model="dueDay" class="field">
            <option v-for="d in 30" :key="d" :value="d">ทุกวันที่ {{ d }}</option>
            <option :value="31">ทุกสิ้นเดือน</option>
          </select>
        </label>
        <label v-else class="stack">ครบกำหนด<input v-model="dueDate" class="field" type="date" min="2000-01-01" max="2099-12-31" /></label>
      </div>
      <p v-if="bill && repeat === 'monthly' && dueDay !== bill.dueDay" class="muted">วันใหม่มีผลกับงวดเดือนนี้และเดือนหน้าที่ยังไม่จ่าย</p>
      <template v-if="repeat === 'monthly'">
        <label class="check"><input v-model="limited" type="checkbox" />ผ่อนเป็นงวด ครบแล้วหยุดเตือน</label>
        <div v-if="limited" class="pair">
          <label class="stack">งวดถัดไปคืองวดที่<input v-model.number="nextNo" class="field" type="number" inputmode="numeric" min="1" max="600" /></label>
          <label class="stack">จากทั้งหมด (งวด)<input v-model.number="total" class="field" type="number" inputmode="numeric" min="1" max="600" placeholder="เช่น 10" /></label>
        </div>
      </template>
      <fieldset>
        <legend>หมวด</legend>
        <div class="chips">
          <button v-for="c in options" :key="c.id" type="button" :aria-pressed="c.id === categoryId" @click="picked = c.id">
            <i class="dot" :style="{ background: categoryColor(c.name) }" />{{ c.name }}
          </button>
        </div>
      </fieldset>
      <p v-if="confirming" class="muted">บิลและการเตือนทุกงวดจะหายไป ส่วนรายจ่ายที่จดไว้แล้วยังอยู่</p>
      <p v-if="problem" class="expense" role="alert">{{ problem }}</p>
      <div class="actions">
        <button v-if="bill" type="button" class="danger" :disabled="busy" @click="remove">{{ confirming ? "กดอีกครั้งเพื่อลบ" : "ลบ" }}</button>
        <button class="primary" :disabled="busy">{{ bill ? "บันทึก" : "เพิ่มบิล" }}</button>
      </div>
    </form>
  </BottomSheet>
</template>

<style scoped>
.check { display: flex; align-items: center; gap: 12px; min-height: 44px; font-weight: 600; }
.check input { width: 22px; height: 22px; accent-color: var(--ink); }
</style>
