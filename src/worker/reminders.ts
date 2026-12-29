import type { BillRepo } from "./bill-repo";
import { bangkokDate, bangkokTime } from "./date";
import { getPushQuota, push } from "./line";
import { reminderMessage } from "./messages";

// Workers ฟรีเรียกออกภายนอกได้ 50 ครั้งต่อรอบ ใช้เช็กโควตาไป 2
const MAX_PUSH_PER_RUN = 40;
// 20 ข้อความสุดท้ายของเดือนเก็บไว้ให้บิลที่ครบกำหนดวันนี้
const RESERVED_FOR_DUE_TODAY = 20;

export async function runReminders(repo: BillRepo, accessToken: string, nowMs: number) {
  const today = bangkokDate(nowMs);
  const now = new Date(nowMs).toISOString();
  await repo.createUpcomingOccurrences(today);

  const targets = await repo.listReminderTargets(today, bangkokTime(nowMs), MAX_PUSH_PER_RUN);
  if (targets.length === 0) return;

  let remaining = await getPushQuota(accessToken);
  // ถามโควตาไม่ได้ แปลว่า LINE น่าจะมีปัญหา รอรอบถัดไป
  if (remaining === null) return;

  for (const target of targets) {
    const allowed = remaining > (target.dueToday ? 0 : RESERVED_FOR_DUE_TODAY);
    const retryKey = await repo.claimReminder(target.userId, today);
    if (!allowed) {
      await repo.finishReminder(target.userId, today, "failed", now);
      continue;
    }
    const bills = target.hasBills ? await repo.billsToRemind(target.userId, today) : [];
    const result = await push(target.lineUserId, [reminderMessage(bills, today)], retryKey, accessToken);
    // retry = คงสถานะ pending ไว้ให้รอบถัดไปส่งใหม่ด้วย retry key เดิม
    if (result === "retry") continue;
    if (result === "sent") remaining--;
    await repo.finishReminder(target.userId, today, result, now);
  }
}
