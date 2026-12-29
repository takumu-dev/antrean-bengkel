export const timeZone = "Asia/Jakarta";

// This language writes a date as 2026-12-16.
const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone });

/** The day of the shop at this time, for example "2026-12-16". */
export function dayOf(time: Date): string {
  return dayFormat.format(time);
}
