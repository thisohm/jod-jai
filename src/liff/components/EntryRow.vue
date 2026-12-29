<script setup lang="ts">
import type { TransactionDto } from "../../shared/api-types";
import { categoryColor } from "../../shared/colors";
import { formatBaht } from "../../shared/money";
import { openEdit } from "../store";

defineProps<{ tx: TransactionDto }>();
</script>

<template>
  <button class="entry" @click="openEdit(tx)">
    <b>{{ tx.note ?? (tx.type === "income" ? "รายรับ" : "รายจ่าย") }}</b>
    <span class="amount" :class="tx.type">{{ tx.type === "income" ? "+" : "-" }}{{ formatBaht(tx.amountSatang) }}</span>
    <small><i class="dot" :style="{ background: categoryColor(tx.category) }" />{{ tx.category ?? "ไม่มีหมวด" }}</small>
  </button>
</template>
