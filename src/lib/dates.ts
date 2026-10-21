// Small, dependency-free date helpers. Calendar dates are 'yyyy-MM-dd' strings in LOCAL time,
// which keeps schedule logic independent of UTC offsets and daylight-saving shifts.
import type { ClockTime, LocalDate } from './types';

const pad = (n: number) => String(n).padStart(2, '0');

export function toLocalDate(d: Date): LocalDate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseLocalDate(s: LocalDate): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function isValidLocalDate(s: unknown): s is LocalDate {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = parseLocalDate(s);
  return toLocalDate(d) === s;
}

export function isValidClock(s: unknown): s is ClockTime {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

export function today(now: Date = new Date()): LocalDate {
  return toLocalDate(now);
}

export function addDays(date: LocalDate, days: number): LocalDate {
  const d = parseLocalDate(date);
  d.setDate(d.getDate() + days);
  return toLocalDate(d);
}

export function diffDays(a: LocalDate, b: LocalDate): number {
  // Whole calendar days from b to a (a - b). Uses UTC to avoid DST off-by-one.
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86_400_000);
}

export function weekday(date: LocalDate): number {
  return parseLocalDate(date).getDay();
}

export function startOfWeek(date: LocalDate, weekStartsOn: 0 | 1 = 1): LocalDate {
  const wd = weekday(date);
  const back = (wd - weekStartsOn + 7) % 7;
  return addDays(date, -back);
}

export function weekDates(weekStart: LocalDate): LocalDate[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

export function clockToMinutes(t: ClockTime): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToClock(mins: number): ClockTime {
  const m = Math.max(0, Math.min(24 * 60 - 1, Math.round(mins)));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** Local Date for a calendar date + clock time. */
export function at(date: LocalDate, time: ClockTime): Date {
  const d = parseLocalDate(date);
  const mins = clockToMinutes(time);
  d.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return d;
}

export function compareDates(a: LocalDate, b: LocalDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// ---------- Formatting (Intl, locale-aware but stable) ----------

const LOCALE = 'en-GB';

export function formatDay(date: LocalDate, opts: { withWeekday?: boolean; withYear?: boolean } = {}): string {
  const d = parseLocalDate(date);
  return d.toLocaleDateString(LOCALE, {
    weekday: opts.withWeekday === false ? undefined : 'short',
    day: 'numeric',
    month: 'short',
    year: opts.withYear ? 'numeric' : undefined,
  });
}

export function formatRelativeDay(date: LocalDate, now: Date = new Date()): string {
  const diff = diffDays(date, today(now));
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return parseLocalDate(date).toLocaleDateString(LOCALE, { weekday: 'long' });
  if (diff < -1 && diff > -7) return `${-diff} days ago`;
  return formatDay(date, { withWeekday: false, withYear: parseLocalDate(date).getFullYear() !== now.getFullYear() });
}

export function formatDue(date: LocalDate, now: Date = new Date()): string {
  const diff = diffDays(date, today(now));
  if (diff < 0) return diff === -1 ? 'Overdue by 1 day' : `Overdue by ${-diff} days`;
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  if (diff < 7) return `Due ${parseLocalDate(date).toLocaleDateString(LOCALE, { weekday: 'short' })}`;
  return `Due ${formatDay(date, { withWeekday: false })}`;
}

export function formatClock(t: ClockTime): string {
  return t; // 24-hour clock, as used in South Africa and most of the world
}

export function formatMinutes(mins: number): string {
  const m = Math.max(0, Math.round(mins));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r === 0 ? `${h}h` : `${h}h ${r}m`;
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return `${formatRelativeDay(toLocalDate(d))}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function timeOfDayGreeting(now: Date = new Date()): string {
  const h = now.getHours();
  if (h < 5) return 'Still up';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
