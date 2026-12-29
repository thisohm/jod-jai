import type { BillRepo } from "./bill-repo";
import { bangkokDate, bangkokTime } from "./date";
import { getPushQuota, push } from "./line";
import type { LineMessage } from "./line";
import { billListMessage, logNudgeMessage } from "./messages";
import { loanListMessage } from "./money-messages";
import type { MoneyRepo } from "./money-repo";

// Workers ฟรีเรียกออกภายนอกได้ 50 ครั้งต่อรอบ ใช้เช็กโควตาไป 2
const MAX_PUSH_PER_RUN = 40;
// 20 ข้อความสุดท้ายของเดือนเก็บไว้ให้บิลที่ครบกำหนดวันนี้
const RESERVED_FOR_DUE_TODAY = 20;

/** บิลและเงินยืมที่ต้องเตือนวันนี้ หลายการ์ดใน push เดียวนับโควตาแค่ 1 ข้อความ */
export async function dueMessages(repo: BillRepo, money: MoneyRepo, userId: string, today: string): Promise<LineMessage[]> {
  const [bills, loans] = await Promise.all([repo.billsToRemind(userId, today), money.loansToRemind(userId, today)]);
  return [
    ...(bills.length > 0 ? [billListMessage("เตือนจ่ายบิล", bills, today)] : []),
    ...(loans.length > 0 ? [loanListMessage("ถึงวันเคลียร์เงินยืม", loans, today)] : []),
  ];
}

export async function runReminders(repo: BillRepo, money: MoneyRepo, accessToken: string, nowMs: number) {
  const today = bangkokDate(nowMs);
  const now = new Date(nowMs).toISOString();
  await money.postDueIncomes(today, now);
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
    const due = target.hasBills || target.hasLoans ? await dueMessages(repo, money, target.userId, today) : [];
    const result = await push(target.lineUserId, due.length > 0 ? due : [logNudgeMessage()], retryKey, accessToken);
    // retry = คงสถานะ pending ไว้ให้รอบถัดไปส่งใหม่ด้วย retry key เดิม
    if (result === "retry") continue;
    if (result === "sent") remaining--;
    await repo.finishReminder(target.userId, today, result, now);
  }
}
