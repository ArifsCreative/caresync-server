import { dhakaDate, fromDhaka } from "./dhaka-time.js";

/** Turns a date field into its month in Dhaka, such as "2026-12", inside an aggregation. */
export const monthOf = (field: string) => ({
  $dateToString: { date: `$${field}`, format: "%Y-%m", timezone: "Asia/Dhaka" },
});

const currentMonth = () => dhakaDate(new Date()).slice(0, 7);

function shiftMonth(month: string, by: number): string {
  const [year = 0, number = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + by)).toISOString().slice(0, 7);
}

/** When the oldest of the last few months began. The current month counts as one of them. */
export function startOfLastMonths(count: number): Date {
  return fromDhaka(`${shiftMonth(currentMonth(), 1 - count)}-01`);
}

/** MongoDB leaves out months without data. This puts them back as empty ones, up to this month or later. */
export function fillMonths<T extends { month: string }>(rows: T[], count: number, empty: Omit<T, "month">): T[] {
  const last = rows.reduce((latest, { month }) => (month > latest ? month : latest), currentMonth());
  const known = new Map(rows.map((row) => [row.month, row]));
  const filled: T[] = [];
  for (let month = shiftMonth(currentMonth(), 1 - count); month <= last; month = shiftMonth(month, 1)) {
    filled.push(known.get(month) ?? ({ ...empty, month } as T));
  }
  return filled;
}
