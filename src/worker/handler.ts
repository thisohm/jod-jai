import { guessCategory } from "./categories";
import { bangkokDate } from "./date";
import type { LineEvent, LineMessage } from "./line";
import { deletedMessage, HELP, savedMessage, summaryMessage, text } from "./messages";
import { parseMessage } from "./parser";
import type { Repo } from "./repo";

/** ประมวลผล event เดียว คืนข้อความที่จะตอบ หรือ null ถ้าไม่ต้องตอบ */
export async function handleEvent(event: LineEvent, repo: Repo): Promise<LineMessage | null> {
  const lineUserId = event.source?.userId;
  // MVP รองรับแชต 1:1 เท่านั้น
  if (event.mode === "standby" || event.source?.type !== "user" || !lineUserId) return null;

  if (event.type === "unfollow") {
    await repo.markUnfollowed(lineUserId);
    return null;
  }
  if (!["follow", "message", "postback"].includes(event.type)) return null;

  // ใช้เวลาที่ผู้ใช้ส่ง ไม่ใช่เวลาที่ได้รับ เพราะ event อาจถูกส่งซ้ำข้ามวัน
  const now = new Date(event.timestamp).toISOString();
  const userId = await repo.ensureUser(lineUserId, now);

  if (event.type === "follow") return HELP;

  if (event.type === "postback") {
    const data = new URLSearchParams(event.postback?.data);
    const id = data.get("id");
    if (data.get("action") !== "delete" || !id) return null;
    return text((await repo.deleteTransaction(userId, id)) ? "ลบรายการแล้ว" : "รายการนี้ถูกลบไปแล้ว");
  }

  if (event.message?.type !== "text" || !event.message.text) {
    return text("ตอนนี้อ่านได้เฉพาะข้อความ ลองพิมพ์ เช่น กาแฟ 65");
  }

  const parsed = parseMessage(event.message.text);
  const today = bangkokDate(event.timestamp);

  switch (parsed.kind) {
    case "help":
      return HELP;
    case "multi-line":
      return text("ยังไม่ได้จด กรุณาส่งทีละรายการ เช่น กาแฟ 65");
    case "invalid-amount":
      return text("ยังไม่ได้จด อ่านยอดเงินไม่ได้ ลองพิมพ์ เช่น ค่าไฟ 1,200.50");
    case "summary": {
      const from = parsed.period === "day" ? today : `${today.slice(0, 7)}-01`;
      const to = parsed.period === "day" ? today : `${today.slice(0, 7)}-31`;
      return summaryMessage(await repo.summarize(userId, from, to), parsed.period, today);
    }
    case "delete-last": {
      const deleted = await repo.deleteLatest(userId, event.webhookEventId, now);
      if (deleted === "duplicate") return null;
      return deleted ? deletedMessage(deleted) : text("ไม่มีรายการให้ลบ");
    }
    case "entry": {
      const all = await repo.listCategories(userId);
      const tx = await repo.addTransaction({
        id: crypto.randomUUID(),
        userId,
        type: parsed.type,
        amountSatang: parsed.amountSatang,
        categoryId: guessCategory(parsed.note, parsed.type, all)?.id ?? null,
        note: parsed.note,
        occurredOn: bangkokDate(event.timestamp, parsed.dayOffset),
        webhookEventId: event.webhookEventId,
        createdAt: now,
      });
      // "เงินเดือน 30000" ไม่มี + จึงเป็นรายจ่ายตามกติกา แต่น่าจะเป็นการลืมใส่
      const forgotPlus = parsed.type === "expense" && guessCategory(parsed.note, "income", all)?.id === "inc-salary";
      return savedMessage(tx, forgotPlus ? "ถ้าเป็นรายรับ กดลบแล้วพิมพ์ใหม่โดยใส่ + นำหน้า" : undefined);
    }
  }
}
