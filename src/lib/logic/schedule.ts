// Deterministic scheduling rules: availability, free time, conflicts and missed sessions.
import type { AvailabilityWindow, Database, ID, LocalDate, ScheduleEntry, Topic } from '../types';
import { addDays, at, clockToMinutes, compareDates, minutesToClock, today, weekday } from '../dates';
import { uid } from '../id';

export interface Interval {
  start: number; // minutes since midnight
  end: number;
}

export type DerivedStatus = ScheduleEntry['status'] | 'missed' | 'in_progress';

/** Entries that occupy time on the calendar. Skipped, deferred and rescheduled entries free their slot. */
export function occupiesTime(e: ScheduleEntry): boolean {
  return e.status === 'planned' || e.status === 'completed';
}

export function entryInterval(e: Pick<ScheduleEntry, 'start' | 'durationMinutes'>): Interval {
  const start = clockToMinutes(e.start);
  return { start, end: Math.min(24 * 60, start + e.durationMinutes) };
}

export function entryEndsAt(e: ScheduleEntry): Date {
  const d = at(e.date, e.start);
  return new Date(d.getTime() + e.durationMinutes * 60_000);
}

export function derivedStatus(e: ScheduleEntry, now: Date = new Date()): DerivedStatus {
  if (e.status !== 'planned') return e.status;
  const start = at(e.date, e.start).getTime();
  const end = entryEndsAt(e).getTime();
  if (now.getTime() >= end) return 'missed';
  if (now.getTime() >= start) return 'in_progress';
  return 'planned';
}

export function isMissed(e: ScheduleEntry, now: Date = new Date()): boolean {
  return derivedStatus(e, now) === 'missed';
}

export function missedEntries(entries: ScheduleEntry[], now: Date = new Date()): ScheduleEntry[] {
  return entries.filter((e) => isMissed(e, now)).sort((a, b) => compareDates(a.date, b.date) || a.start.localeCompare(b.start));
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

export interface Candidate {
  date: LocalDate;
  start: string;
  durationMinutes: number;
}

/** Existing entries that would overlap a proposed slot. Never silently overwritten — the UI asks first. */
export function findConflicts(entries: ScheduleEntry[], candidate: Candidate, ignoreId?: ID): ScheduleEntry[] {
  const iv = entryInterval(candidate);
  return entries.filter((e) => e.id !== ignoreId && e.date === candidate.date && occupiesTime(e) && overlaps(entryInterval(e), iv));
}

export function windowsForDate(availability: AvailabilityWindow[], date: LocalDate): Interval[] {
  const wd = weekday(date);
  return availability
    .filter((w) => w.weekday === wd)
    .map((w) => ({ start: clockToMinutes(w.start), end: clockToMinutes(w.end) }))
    .filter((iv) => iv.end > iv.start)
    .sort((a, b) => a.start - b.start);
}

export function isWithinAvailability(availability: AvailabilityWindow[], candidate: Candidate): boolean {
  const iv = entryInterval(candidate);
  return windowsForDate(availability, candidate.date).some((w) => w.start <= iv.start && w.end >= iv.end);
}

/** Subtract busy intervals from a set of windows. */
export function subtract(windows: Interval[], busy: Interval[]): Interval[] {
  let free = windows.map((w) => ({ ...w }));
  for (const b of busy) {
    const next: Interval[] = [];
    for (const f of free) {
      if (!overlaps(f, b)) {
        next.push(f);
        continue;
      }
      if (b.start > f.start) next.push({ start: f.start, end: b.start });
      if (b.end < f.end) next.push({ start: b.end, end: f.end });
    }
    free = next;
  }
  return free.filter((f) => f.end - f.start >= 5);
}

/** Minutes since midnight rounded up to the next quarter hour. */
export function roundUpToQuarter(mins: number): number {
  return Math.ceil(mins / 15) * 15;
}

/**
 * Free study time on a date: availability windows minus anything already planned,
 * and minus the part of today that has already passed.
 */
export function freeSlotsForDate(
  date: LocalDate,
  availability: AvailabilityWindow[],
  entries: ScheduleEntry[],
  now: Date = new Date(),
  windowsOverride?: Interval[],
): Interval[] {
  const windows = windowsOverride ?? windowsForDate(availability, date);
  const busy = entries.filter((e) => e.date === date && occupiesTime(e)).map(entryInterval);
  let free = subtract(windows, busy);
  const t = today(now);
  if (date < t) return [];
  if (date === t) {
    const nowMins = roundUpToQuarter(now.getHours() * 60 + now.getMinutes());
    free = free.map((f) => ({ start: Math.max(f.start, nowMins), end: f.end })).filter((f) => f.end - f.start >= 5);
  }
  return free;
}

export function availableMinutesForDate(date: LocalDate, availability: AvailabilityWindow[]): number {
  return windowsForDate(availability, date).reduce((sum, w) => sum + (w.end - w.start), 0);
}

export function weeklyAvailableMinutes(availability: AvailabilityWindow[]): number {
  return availability.reduce((sum, w) => sum + Math.max(0, clockToMinutes(w.end) - clockToMinutes(w.start)), 0);
}

/** Earliest free slot of the given length within the user's availability. */
export function suggestSlot(
  entries: ScheduleEntry[],
  availability: AvailabilityWindow[],
  durationMinutes: number,
  fromDate: LocalDate,
  horizonDays = 14,
  now: Date = new Date(),
): Candidate | null {
  for (let i = 0; i < horizonDays; i++) {
    const date = addDays(fromDate, i);
    for (const f of freeSlotsForDate(date, availability, entries, now)) {
      if (f.end - f.start >= durationMinutes) return { date, start: minutesToClock(f.start), durationMinutes };
    }
  }
  return null;
}

// ---------- Topic ordering (shared with catch-up and the dashboard) ----------

export function prerequisitesMet(topic: Topic, topics: Topic[]): boolean {
  return topic.prerequisiteIds.every((pid) => topics.find((t) => t.id === pid)?.status === 'completed');
}

/**
 * The order in which topics should be studied next, per transparent rules:
 * in progress → needs review → not started (prerequisites met) → not started (blocked). Within a group,
 * keep the workspace's own order.
 */
export function studyQueue(db: Pick<Database, 'topics' | 'workspaces' | 'sections'>, workspaceId?: ID): Topic[] {
  const activeWorkspaces = new Set(db.workspaces.filter((c) => !c.archived).map((c) => c.id));
  const sectionOrder = new Map(db.sections.map((m) => [m.id, m.order]));
  const workspaceOrder = new Map(db.workspaces.map((c) => [c.id, c.order]));
  const rank = (t: Topic) => {
    if (t.status === 'in_progress') return 0;
    if (t.status === 'needs_review') return 1;
    if (t.status === 'not_started') return prerequisitesMet(t, db.topics) ? 2 : 3;
    return 9;
  };
  return db.topics
    .filter((t) => activeWorkspaces.has(t.workspaceId) && t.status !== 'completed' && (!workspaceId || t.workspaceId === workspaceId))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (workspaceOrder.get(a.workspaceId) ?? 0) - (workspaceOrder.get(b.workspaceId) ?? 0) ||
        (sectionOrder.get(a.sectionId) ?? 0) - (sectionOrder.get(b.sectionId) ?? 0) ||
        a.order - b.order,
    );
}

// ---------- Fill a week from recurring availability ----------

export interface ProposedEntry extends Candidate {
  title: string;
  workspaceId: ID;
  topicId: ID;
}

/**
 * Propose sessions for every free availability window in the given dates, without touching anything
 * already planned. Topics are drawn from the study queue in order; each topic gets one session
 * before any topic gets a second.
 */
export function proposeWeek(db: Database, dates: LocalDate[], now: Date = new Date()): ProposedEntry[] {
  const queue = studyQueue(db).filter((t) => t.status !== 'not_started' || prerequisitesMet(t, db.topics));
  if (!queue.length) return [];
  const proposals: ProposedEntry[] = [];
  const working: ScheduleEntry[] = [...db.schedule];
  const len = db.preferences.sessionMinutes;
  let qi = 0;
  for (const date of dates) {
    if (date < today(now)) continue;
    for (const slot of freeSlotsForDate(date, db.preferences.availability, working, now)) {
      let cursor = slot.start;
      while (slot.end - cursor >= Math.min(len, 30)) {
        const minutes = Math.min(len, slot.end - cursor);
        const topic = queue[qi % queue.length];
        qi++;
        const p: ProposedEntry = { date, start: minutesToClock(cursor), durationMinutes: minutes, title: topic.title, workspaceId: topic.workspaceId, topicId: topic.id };
        proposals.push(p);
        working.push(toEntry(p, 'auto', now));
        cursor += minutes + 10; // a short break between back-to-back sessions
      }
    }
  }
  return proposals;
}

export function toEntry(p: ProposedEntry | (Candidate & { title: string; workspaceId: ID | null; topicId: ID | null }), origin: ScheduleEntry['origin'], now: Date = new Date(), extra: Partial<ScheduleEntry> = {}): ScheduleEntry {
  return {
    id: uid('sch'),
    date: p.date,
    start: p.start,
    durationMinutes: p.durationMinutes,
    title: p.title,
    workspaceId: p.workspaceId,
    topicId: p.topicId,
    taskId: null,
    importance: 'medium',
    status: 'planned',
    sessionId: null,
    origin,
    replacedById: null,
    createdAt: now.toISOString(),
    ...extra,
  };
}
