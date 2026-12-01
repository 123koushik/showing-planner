/** Every date/time the user sees is Toronto time, whatever the server's or browser's zone is. */
export const TZ = 'America/Toronto';

/** How far ahead a showing can be booked. */
export const MAX_DAYS_AHEAD = 120;

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
  minute: '2-digit',
});

export function torontoNow(now: Date = new Date()): { date: string; hour: number; minute: number } {
  const p = Object.fromEntries(partsFmt.formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

/** Add days to a YYYY-MM-DD string (calendar arithmetic, immune to DST). */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function isRealDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(`${date}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

const dayFmt = new Intl.DateTimeFormat('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** "Today" / "Tomorrow" / "Thu, Dec 3" for a Toronto calendar date. */
export function dayLabel(date: string, today: string): string {
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  return longDayLabel(date);
}

export function longDayLabel(date: string): string {
  // Noon UTC keeps the same calendar day in every zone; format in UTC so it never shifts.
  return dayFmt.format(new Date(`${date}T12:00:00Z`)).replace('.', '');
}

const hour12 = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 || h === 24 ? 'AM' : 'PM'}`;
export const slotLabel = (start: number, end: number = start + 2) => `${hour12(start)}–${hour12(end)}`;

/** "5 min ago", "2 h ago" — for the "last updated" line. */
export function ago(iso: string, now: Date = new Date()): string {
  const mins = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}
