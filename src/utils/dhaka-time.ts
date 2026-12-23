/** Bangladesh is UTC+6 all year, so a fixed offset is always right. */
export const DHAKA_OFFSET = "+06:00";
const OFFSET_MS = 6 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** The calendar day in Dhaka, as YYYY-MM-DD. */
export function dhakaDate(moment: Date): string {
  return new Date(moment.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** The clock time in Dhaka, as HH:MM. */
export function dhakaTime(moment: Date): string {
  return new Date(moment.getTime() + OFFSET_MS).toISOString().slice(11, 16);
}

/** Turns a Dhaka date and time into an exact moment. */
export function fromDhaka(date: string, time = "00:00"): Date {
  return new Date(`${date}T${time}:00${DHAKA_OFFSET}`);
}

export function addDays(date: string, days: number): string {
  return dhakaDate(new Date(fromDhaka(date).getTime() + days * DAY_MS));
}
