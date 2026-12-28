const timeZone = "Asia/Jakarta";
const minuteMs = 60 * 1000;
const dayMs = 24 * 60 * 60 * 1000;

const timeFormat = new Intl.DateTimeFormat("id-ID", {
  timeZone,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const clockFormat = new Intl.DateTimeFormat("id-ID", {
  timeZone,
  hour: "2-digit",
  minute: "2-digit",
});
const dayFormat = new Intl.DateTimeFormat("id-ID", { timeZone, dateStyle: "full" });
// This language writes a date as 2026-12-16.
const dayKeyFormat = new Intl.DateTimeFormat("sv-SE", { timeZone });

/** For example "16 Des 2026, 14.30". */
export function formatTime(time: Date): string {
  return timeFormat.format(time);
}

/** The first full minute that is not before this time, for example "14.30". */
export function formatEndOfWait(time: Date): string {
  return clockFormat.format(new Date(Math.ceil(time.getTime() / minuteMs) * minuteMs));
}

/** For example "Rabu, 16 Desember 2026". */
export function formatDay(day: string): string {
  return dayFormat.format(startOf(day));
}

/** The day of the shop at this time, for example "2026-12-16". */
export function dayOf(time: Date): string {
  return dayKeyFormat.format(time);
}

export function addDays(day: string, count: number): string {
  return dayOf(new Date(startOf(day).getTime() + count * dayMs));
}

function startOf(day: string): Date {
  return new Date(`${day}T00:00:00+07:00`);
}
