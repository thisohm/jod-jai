import type { TxType } from "../shared/api-types";
import { MAX_SATANG } from "../shared/money";
import { resolveDate } from "./date";

export const isType = (value: unknown): value is TxType => value === "income" || value === "expense";
export const isMonth = (value: string) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
export const isDate = (value: unknown): value is string => {
  const m = typeof value === "string" ? /^(20\d{2})-(\d{2})-(\d{2})$/.exec(value) : null;
  return m !== null && resolveDate(value as string, Number(m[3]), Number(m[2]), Number(m[1])) === value;
};
export const isAmount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= MAX_SATANG;
export const isDay = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 31;
export const cleanText = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

export async function readBody(req: { json(): Promise<unknown> }): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null);
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
}
