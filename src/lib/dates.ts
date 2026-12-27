export type Slot = "morning" | "afternoon" | "evening";
export const SLOTS: Slot[] = ["morning", "afternoon", "evening"];
const SLOT_END_HOUR: Record<Slot, number> = { morning: 12, afternoon: 16, evening: 20 };
const IST_MS = 5.5 * 3600_000;
const DAY_MS = 86_400_000;

const ist = (d: Date) => new Date(d.getTime() + IST_MS);

export function istDate(now: Date, offset = 0): string {
  return new Date(ist(now).getTime() + offset * DAY_MS).toISOString().slice(0, 10);
}

export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export function dayOffset(now: Date, date: string) {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${istDate(now)}T00:00:00Z`)) / DAY_MS);
}

export type DateProblem = "past" | "too_far" | "sunday" | "slot_over" | null;

/** The only place that decides whether a re-attempt date is legal. */
export function checkReattempt(now: Date, date: string, slot?: Slot): DateProblem {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "past";
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date) return "past";
  const off = dayOffset(now, date);
  if (off < 0) return "past";
  if (off > 3) return "too_far";
  if (weekday(date) === 0) return "sunday";
  if (off === 0 && slot && ist(now).getUTCHours() >= SLOT_END_HOUR[slot]) return "slot_over";
  return null;
}

export function validDates(now: Date): string[] {
  return [0, 1, 2, 3].map((o) => istDate(now, o)).filter((d, o) => !checkReattempt(now, d, o === 0 ? "evening" : undefined));
}
