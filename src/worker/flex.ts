import type { messagingApi } from "@line/bot-sdk";

export type Component = messagingApi.FlexComponent;
export type Box = messagingApi.FlexBox;
export type Bubble = messagingApi.FlexBubble;
export type Action = messagingApi.Action;

/** สีชุดเดียวกับ richmenu/menu.html */
export const color = {
  ink: "#16224A",
  inkSoft: "#A9B4D6",
  text: "#1C2333",
  muted: "#687086",
  line: "#E4E8F1",
  surface: "#F4F6FB",
  white: "#FFFFFF",
  marigold: "#FFC53D",
  income: "#0E7A56",
  incomeSoft: "#E2F4EC",
  expense: "#C93A32",
  expenseSoft: "#FCEAE8",
  link: "#2355CC",
  warn: "#8A5A00",
  warnSoft: "#FFF3D6",
} as const;

export const text = (value: string, props: Omit<messagingApi.FlexText, "type" | "text"> = {}): Component => ({
  type: "text",
  text: value,
  color: color.text,
  ...props,
});

export const box = (
  layout: messagingApi.FlexBox["layout"],
  contents: Component[],
  props: Omit<Box, "type" | "layout" | "contents"> = {},
): Box => ({ type: "box", layout, contents, ...props });

export const separator = (margin = "lg"): Component => ({ type: "separator", margin, color: color.line });

/** แถบสัดส่วน percent เกิน 100 จะเต็มแถบ */
export const bar = (percent: number, fill: string, margin = "sm"): Component =>
  box(
    "vertical",
    [box("vertical", [], { width: `${Math.min(100, Math.max(2, Math.round(percent)))}%`, height: "6px", backgroundColor: fill, cornerRadius: "3px" })],
    { height: "6px", backgroundColor: color.line, cornerRadius: "3px", margin },
  );

export const pill = (label: string, foreground: string, background: string): Component =>
  box("vertical", [text(label, { size: "xs", weight: "bold", color: foreground, align: "center" })], {
    backgroundColor: background,
    cornerRadius: "20px",
    paddingTop: "4px",
    paddingBottom: "4px",
    paddingStart: "12px",
    paddingEnd: "12px",
    flex: 0,
  });

/** ปุ่มวาดเอง เพราะ component button ปรับสีตัวอักษรกับขนาดได้จำกัด */
export const chip = (label: string, action: Action, primary = false, props: Partial<Box> = {}): Box =>
  box("vertical", [text(label, { size: "sm", weight: "bold", align: "center", color: primary ? color.ink : color.text })], {
    backgroundColor: primary ? color.marigold : color.surface,
    cornerRadius: "10px",
    paddingAll: "10px",
    justifyContent: "center",
    action,
    ...props,
  });

/** หัวการ์ดสีหมึก */
export const header = (eyebrow: string, title: string, extra: Component[] = []): Box =>
  box(
    "vertical",
    [
      text(eyebrow, { size: "xs", color: color.inkSoft }),
      text(title, { size: "xl", weight: "bold", color: color.white, wrap: true }),
      ...extra,
    ],
    { backgroundColor: color.ink, paddingAll: "20px", spacing: "xs" },
  );

export const footer = (...chips: Component[]): Box =>
  box("horizontal", chips, { spacing: "md", paddingTop: "0px", paddingBottom: "18px", paddingStart: "18px", paddingEnd: "18px" });

export const flex = (altText: string, contents: messagingApi.FlexContainer): messagingApi.FlexMessage => ({
  type: "flex",
  altText: altText.slice(0, 300),
  contents,
});

/** เปิดคีย์บอร์ดพร้อมข้อความเริ่มต้น ต้องใช้ LINE 12.6 ขึ้นไป รุ่นเก่ากว่านั้นกดแล้วจะไม่มีอะไรเกิดขึ้น */
export const typeAction = (label: string, fillInText?: string): Action => ({
  type: "postback",
  label,
  data: "action=type",
  inputOption: "openKeyboard",
  ...(fillInText ? { fillInText } : {}),
});

export const openAction = (label: string, uri: string): Action => ({ type: "uri", label, uri });

export const sayAction = (label: string, message = label): Action => ({ type: "message", label, text: message });
