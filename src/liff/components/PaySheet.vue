<script setup lang="ts">
import { ref } from "vue";
import type { BillDto } from "../../shared/api-types";
import { formatBaht, toSatang } from "../../shared/money";
import { formatDate } from "../../worker/date";
import { api, messageOf } from "../api";
import { changed, today } from "../store";
import BottomSheet from "./BottomSheet.vue";

const { bill } = defineProps<{ bill: BillDto }>();
const emit = defineEmits<{ close: [] }>();
const amount = ref(bill.amountSatang ? formatBaht(bill.amountSatang) : "");
const occurredOn = ref(today());
const problem = ref("");
const busy = ref(false);

async function save() {
  const amountSatang = toSatang(amount.value.trim());
  if (amountSatang === null) {
    problem.value = "ใส่ยอดที่จ่ายจริง เช่น 1,250.50";
    return;
  }
  busy.value = true;
  problem.value = "";
  try {
    const { finished } = await api<{ finished: number | null }>("POST", `/occurrences/${bill.next!.occurrenceId}/pay`, { amountSatang, occurredOn: occurredOn.value });
    emit("close");
    changed(finished ? `จ่ายครบ ${finished} งวดแล้ว` : "จ่ายแล้ว ลงรายจ่ายให้แล้ว");
  } catch (error) {
    problem.value = messageOf(error);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <BottomSheet :title="`จ่าย ${bill.name}`" @close="emit('close')">
    <form @submit.prevent="save">
      <p class="muted">ครบกำหนด {{ formatDate(bill.next!.dueDate) }}{{ bill.installments ? ` (งวด ${bill.installments.next}/${bill.installments.total})` : "" }}</p>
      <div class="pair">
        <label class="stack">ยอดที่จ่าย (บาท)<input v-model="amount" class="field" inputmode="decimal" autocomplete="off" :autofocus="!bill.amountSatang" /></label>
        <label class="stack">วันที่จ่าย<input v-model="occurredOn" class="field" type="date" min="2000-01-01" max="2099-12-31" /></label>
      </div>
      <p v-if="problem" class="expense" role="alert">{{ problem }}</p>
      <div class="actions"><button class="primary" :disabled="busy">จ่ายแล้ว</button></div>
    </form>
  </BottomSheet>
</template>
