<script setup lang="ts">
import { onMounted, ref } from "vue";
import { go, PLAN_VIEWS, store } from "../store";

defineProps<{ title: string; detail: string }>();
const nav = ref<HTMLElement>();
onMounted(() => nav.value?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center" }));
</script>

<template>
  <header>
    <h1>{{ title }}</h1>
    <p>{{ detail }}</p>
    <div ref="nav" class="views" role="navigation" aria-label="วางแผน">
      <button v-for="v in PLAN_VIEWS" :key="v.view" :aria-current="store.view === v.view ? 'page' : undefined" @click="go(v.view)">{{ v.label }}</button>
    </div>
  </header>
</template>

<style scoped>
header { background: var(--header); color: #fff; padding: 18px 0 0; }
h1 { font-size: 22px; padding: 0 18px; }
p { min-height: 1.5em; padding: 0 18px; color: var(--ink-soft); font-size: 15px; }
.views { display: flex; gap: 4px; margin-top: 8px; padding: 0 10px; overflow-x: auto; scrollbar-width: none; }
.views button { flex: none; min-height: 46px; padding: 0 9px; font-size: 15px; font-weight: 600; color: var(--ink-soft); border-bottom: 3px solid transparent; }
.views button[aria-current] { color: #fff; border-color: var(--marigold); }
:focus-visible { outline-color: var(--marigold); outline-offset: -3px; }
</style>
