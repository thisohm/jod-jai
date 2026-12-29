<script setup lang="ts">
import { onMounted, ref } from "vue";
import type { SettingsDto } from "../../shared/api-types";
import { api, closeWindow, messageOf, openOutside } from "../api";
import { go, toast } from "../store";
import BottomSheet from "./BottomSheet.vue";

const settings = ref<SettingsDto | null>(null);
const problem = ref("");
const busy = ref(false);
const deleting = ref(false);
const typed = ref("");
const deleteProblem = ref("");
const deleted = ref(false);

async function load() {
  problem.value = "";
  try {
    settings.value = await api<SettingsDto>("GET", "/me");
  } catch (error) {
    problem.value = messageOf(error);
  }
}
onMounted(load);

async function save() {
  try {
    await api("PATCH", "/me", settings.value);
    toast("บันทึกแล้ว");
  } catch (error) {
    toast(messageOf(error));
    void load();
  }
}

async function download() {
  busy.value = true;
  try {
    openOutside((await api<{ url: string }>("POST", "/export-link")).url);
  } catch (error) {
    toast(messageOf(error));
  } finally {
    busy.value = false;
  }
}

async function removeAccount() {
  deleteProblem.value = "";
  busy.value = true;
  try {
    await api("DELETE", "/me", { confirm: typed.value.trim() });
    deleting.value = false;
    deleted.value = true;
  } catch (error) {
    deleteProblem.value = messageOf(error);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="deleted" class="gone" role="status">
    <strong>ลบบัญชีและข้อมูลทั้งหมดแล้ว</strong>
    <p class="muted">ถ้าพิมพ์จดในแชตอีกครั้ง จะเริ่มสมุดใหม่</p>
    <button class="primary" @click="closeWindow">ปิดหน้านี้</button>
  </div>
  <template v-else>
    <header><button class="back" @click="go('ledger')">กลับไปสมุด</button><h1>ตั้งค่า</h1></header>

    <section>
      <h2>การเตือน</h2>
      <p v-if="problem" class="error" role="alert">{{ problem }} <button class="link" @click="load">ลองอีกครั้ง</button></p>
      <template v-if="settings">
        <label class="line">เวลาเตือนในแชต<input v-model="settings.remindTime" class="field time" type="time" required @change="settings.remindTime && save()" /></label>
        <label class="line">
          <span>เตือนให้จด<small>เมื่อไม่มีรายการใน 24 ชั่วโมง</small></span>
          <input v-model="settings.remindDaily" type="checkbox" role="switch" @change="save" />
        </label>
      </template>
    </section>

    <section>
      <h2>ข้อมูลของคุณ</h2>
      <button class="line" :disabled="busy" @click="download"><span>ดาวน์โหลดรายการทั้งหมด<small>ไฟล์ CSV เปิดใน Excel หรือ Google Sheets</small></span></button>
      <a class="line" href="/privacy.html" target="_blank" rel="noopener">นโยบายข้อมูล</a>
      <button class="line danger-line" @click="((typed = ''), (deleteProblem = ''), (deleting = true))"><span>ลบบัญชี<small>ลบทุกอย่างถาวร</small></span></button>
    </section>

    <BottomSheet v-if="deleting" title="ลบบัญชี" @close="deleting = false">
      <form @submit.prevent="removeAccount">
        <p>รายการ บิล งบ เป้าออม และยอดยืมทั้งหมดจะถูกลบ และเรียกคืนเองไม่ได้ ถ้าอยากเก็บไว้ ให้ดาวน์โหลดรายการก่อน</p>
        <label class="stack">พิมพ์ ลบบัญชี เพื่อยืนยัน<input v-model="typed" class="field" autocomplete="off" /></label>
        <p v-if="deleteProblem" class="error" role="alert">{{ deleteProblem }}</p>
        <div class="actions"><button class="remove" :disabled="busy || typed.trim() !== 'ลบบัญชี'">ลบบัญชีถาวร</button></div>
      </form>
    </BottomSheet>
  </template>
</template>

<style scoped>
header { background: var(--header); color: #fff; padding: 18px 18px 20px; }
.back { min-height: 44px; margin-top: -10px; color: var(--marigold); font-weight: 600; }
h1 { font-size: 22px; }
section { padding: 18px 16px 8px; }
section + section { border-top: 8px solid var(--field); }
h2 { font-size: 18px; margin-bottom: 4px; }
.line { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 60px; padding: 8px 0; text-align: left; font-weight: 600; color: inherit; text-decoration: none; border-bottom: 1px solid var(--rule); }
.line:last-child { border-bottom: 0; }
.line small { display: block; font-size: 14px; font-weight: 400; color: var(--muted); }
.danger-line { color: var(--danger); }
.time { width: 156px; }
input[role="switch"] { appearance: none; flex: none; position: relative; width: 52px; height: 32px; border-radius: 16px; background: var(--muted); cursor: pointer; }
input[role="switch"]::after { content: ""; position: absolute; inset: 4px auto 4px 4px; width: 24px; border-radius: 50%; background: #fff; }
input[role="switch"]:checked { background: #0e7a56; }
input[role="switch"]:checked::after { left: 24px; }
.link { color: var(--link); font-weight: 600; }
.remove { flex: 1; min-height: 48px; border-radius: 10px; background: #c93a32; color: #fff; font-weight: 700; }
.gone { padding: 80px 24px; text-align: center; }
.gone strong { font-size: 20px; }
.gone button { margin-top: 20px; }
</style>
