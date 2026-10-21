// Catch-up mode: a transparent, deterministic re-planner.
//
// Rules, in order:
//  1. Gather what is genuinely unfinished: missed sessions, and open study tasks that are due within the
//     horizon (or overdue) and not already on the calendar.
//  2. Rank by: overdue first → earliest due date → importance → how many topics it unlocks → original date.
//     Prerequisites are then moved ahead of the topics that depend on them.
//  3. Place items into FREE time inside the learner's availability only. Nothing is ever squeezed in by
//     assuming extra study hours, and existing plans are never overwritten.
//  4. Anything that does not fit is reported with the reason, plus concrete trade-offs to choose from.
//  5. Nothing changes until the learner approves the plan.
import type { AvailabilityWindow, Database, ID, Importance, LocalDate, ScheduleEntry } from '../types';
import { addDays, clockToMinutes, compareDates, diffDays, formatDay, formatMinutes, minutesToClock, today } from '../dates';
import { uid } from '../id';
import { freeSlotsForDate, Interval, isMissed, occupiesTime, windowsForDate } from './schedule';

export type Decision = 'schedule' | 'split' | 'defer' | 'remove';

export interface BacklogItem {
  key: string;
  kind: 'entry' | 'task';
  sourceId: ID;
  title: string;
  courseId: ID | null;
  topicId: ID | null;
  minutes: number;
  importance: Importance;
  /** The date this needs to be done by, if any (task due date or the course's next deadline). */
  dueDate: LocalDate | null;
  dueLabel: string | null;
  /** When it was originally planned (missed sessions) or created (tasks). */
  originalDate: LocalDate;
  unlocks: number;
  blockedBy: ID[];
  reasons: string[];
}

export interface Placement {
  key: string;
  part: 1 | 2 | null;
  date: LocalDate;
  start: string;
  minutes: number;
  title: string;
}

export interface Unplaced {
  key: string;
  reason: string;
}

export interface Suggestion {
  /** Defer this item… */
  deferKey: string;
  /** …so that this one fits. */
  toFitKey: string;
  text: string;
}

export interface CatchUpPlan {
  horizonDays: number;
  capacityMinutes: number;
  workloadMinutes: number;
  placements: Placement[];
  unplaced: Unplaced[];
  suggestions: Suggestion[];
  /** True when the learner had no availability set and a daily allowance was used instead. */
  usedFallbackWindows: boolean;
}

export interface PlanOptions {
  horizonDays: number;
  /** Optional cap on study minutes per day ("I only have 30 minutes a day right now"). */
  dailyLimit: number | null;
  /** Used only when no availability is configured. */
  fallbackStart: string;
  now?: Date;
}

const IMPORTANCE_RANK: Record<Importance, number> = { high: 3, medium: 2, low: 1 };

export function collectBacklog(db: Database, horizonDays: number, now: Date = new Date()): BacklogItem[] {
  const t = today(now);
  const horizonEnd = addDays(t, horizonDays - 1);
  const items: BacklogItem[] = [];
  const openTopics = db.topics.filter((tp) => tp.status !== 'completed');

  const futureTaskIds = new Set(
    db.schedule.filter((e) => e.taskId && e.status === 'planned' && !isMissed(e, now)).map((e) => e.taskId as string),
  );

  const nextDeadline = (courseId: ID | null) =>
    courseId
      ? db.deadlines
          .filter((d) => !d.done && d.courseId === courseId && d.dueDate >= t)
          .sort((a, b) => compareDates(a.dueDate, b.dueDate))[0] ?? null
      : null;

  const unlockCount = (topicId: ID | null) => (topicId ? openTopics.filter((tp) => tp.prerequisiteIds.includes(topicId)).length : 0);
  const blockers = (topicId: ID | null) => {
    if (!topicId) return [];
    const topic = db.topics.find((tp) => tp.id === topicId);
    return (topic?.prerequisiteIds ?? []).filter((pid) => db.topics.find((tp) => tp.id === pid)?.status !== 'completed');
  };

  for (const e of db.schedule) {
    if (!isMissed(e, now)) continue;
    const dl = nextDeadline(e.courseId);
    const task = e.taskId ? db.tasks.find((tk) => tk.id === e.taskId) : undefined;
    if (task && task.status !== 'open') continue;
    const due = task?.dueDate ?? dl?.dueDate ?? null;
    items.push({
      key: `entry:${e.id}`,
      kind: 'entry',
      sourceId: e.id,
      title: e.title,
      courseId: e.courseId,
      topicId: e.topicId,
      minutes: e.durationMinutes,
      importance: higher(e.importance, dl?.importance ?? 'low'),
      dueDate: due,
      dueLabel: task?.dueDate ? 'Task due' : dl ? dl.title : null,
      originalDate: e.date,
      unlocks: unlockCount(e.topicId),
      blockedBy: blockers(e.topicId),
      reasons: [],
    });
  }

  const missedTaskIds = new Set(items.map((i) => db.schedule.find((e) => e.id === i.sourceId)?.taskId).filter(Boolean));
  for (const task of db.tasks) {
    if (task.status !== 'open' || task.kind !== 'study') continue;
    if (futureTaskIds.has(task.id) || missedTaskIds.has(task.id)) continue;
    if (!task.dueDate || task.dueDate > horizonEnd) continue;
    items.push({
      key: `task:${task.id}`,
      kind: 'task',
      sourceId: task.id,
      title: task.title,
      courseId: task.courseId,
      topicId: task.topicId,
      minutes: task.estimateMinutes,
      importance: task.importance,
      dueDate: task.dueDate,
      dueLabel: 'Task due',
      originalDate: task.createdAt.slice(0, 10),
      unlocks: unlockCount(task.topicId),
      blockedBy: blockers(task.topicId),
      reasons: [],
    });
  }

  return rankBacklog(items, now);
}

function higher(a: Importance, b: Importance): Importance {
  return IMPORTANCE_RANK[a] >= IMPORTANCE_RANK[b] ? a : b;
}

export function compareItems(a: BacklogItem, b: BacklogItem, now: Date = new Date()): number {
  const t = today(now);
  const overdueA = a.dueDate !== null && a.dueDate < t ? 0 : 1;
  const overdueB = b.dueDate !== null && b.dueDate < t ? 0 : 1;
  if (overdueA !== overdueB) return overdueA - overdueB;
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return compareDates(a.dueDate, b.dueDate);
  }
  const imp = IMPORTANCE_RANK[b.importance] - IMPORTANCE_RANK[a.importance];
  if (imp) return imp;
  if (a.unlocks !== b.unlocks) return b.unlocks - a.unlocks;
  const od = compareDates(a.originalDate, b.originalDate);
  if (od) return od;
  return a.title.localeCompare(b.title) || a.key.localeCompare(b.key);
}

export function rankBacklog(items: BacklogItem[], now: Date = new Date()): BacklogItem[] {
  const sorted = [...items].sort((a, b) => compareItems(a, b, now));
  // Prerequisites first: if an item's topic depends on another item's topic, move the prerequisite ahead.
  const result: BacklogItem[] = [];
  const placed = new Set<string>();
  const byTopic = new Map<ID, BacklogItem[]>();
  for (const it of sorted) if (it.topicId) byTopic.set(it.topicId, [...(byTopic.get(it.topicId) ?? []), it]);
  const visit = (it: BacklogItem, depth = 0) => {
    if (placed.has(it.key) || depth > 20) return;
    for (const pid of it.blockedBy) for (const pre of byTopic.get(pid) ?? []) visit(pre, depth + 1);
    placed.add(it.key);
    result.push(it);
  };
  sorted.forEach((it) => visit(it));
  const t = today(now);
  return result.map((it) => ({ ...it, reasons: explain(it, t, result) }));
}

function explain(it: BacklogItem, t: LocalDate, all: BacklogItem[]): string[] {
  const r: string[] = [];
  if (it.dueDate) {
    const d = diffDays(it.dueDate, t);
    const when = formatDay(it.dueDate);
    if (d < 0) r.push(`Overdue since ${when}`);
    else r.push(`${it.dueLabel ?? 'Due'} · ${when}`);
  }
  if (it.importance === 'high') r.push('High importance');
  if (it.unlocks > 0) r.push(`Unlocks ${it.unlocks} topic${it.unlocks === 1 ? '' : 's'}`);
  const pre = all.filter((o) => o.topicId && it.blockedBy.includes(o.topicId));
  if (pre.length) r.push(`Comes after “${pre[0].title}”`);
  if (it.kind === 'entry') r.push(`Missed on ${formatDay(it.originalDate)}`);
  return r;
}

/** Windows to plan into for a date. Falls back to a single evening block if no availability is set. */
function planningWindows(availability: AvailabilityWindow[], date: LocalDate, opts: PlanOptions): Interval[] {
  if (availability.length) return windowsForDate(availability, date);
  const start = clockToMinutes(opts.fallbackStart);
  const len = opts.dailyLimit ?? 45;
  return [{ start, end: Math.min(24 * 60, start + len) }];
}

export function buildPlan(db: Database, backlog: BacklogItem[], decisions: Record<string, Decision>, opts: PlanOptions): CatchUpPlan {
  const now = opts.now ?? new Date();
  const t = today(now);
  const usedFallbackWindows = db.preferences.availability.length === 0;
  const dates = Array.from({ length: opts.horizonDays }, (_, i) => addDays(t, i));

  // Free time per day, honouring the optional daily limit. Already-planned future sessions count against it.
  const free = new Map<LocalDate, Interval[]>();
  const dayBudget = new Map<LocalDate, number>();
  let capacityMinutes = 0;
  for (const date of dates) {
    const windows = planningWindows(db.preferences.availability, date, opts);
    const slots = freeSlotsForDate(date, db.preferences.availability, db.schedule, now, windows);
    const already = db.schedule
      .filter((e) => e.date === date && occupiesTime(e) && !isMissed(e, now) && e.status === 'planned')
      .reduce((s, e) => s + e.durationMinutes, 0);
    const slotTotal = slots.reduce((s, f) => s + (f.end - f.start), 0);
    const budget = opts.dailyLimit === null ? slotTotal : Math.max(0, Math.min(slotTotal, opts.dailyLimit - already));
    free.set(date, slots);
    dayBudget.set(date, budget);
    capacityMinutes += budget;
  }

  const active = backlog.filter((it) => {
    const d = decisions[it.key] ?? 'schedule';
    return d === 'schedule' || d === 'split';
  });
  const workloadMinutes = active.reduce((s, it) => s + it.minutes, 0);

  const placements: Placement[] = [];
  const unplaced: Unplaced[] = [];
  const placedOn = new Map<string, LocalDate>();

  const take = (minutes: number, latest: LocalDate | null, earliest: LocalDate): { date: LocalDate; start: number } | null => {
    for (const date of dates) {
      if (date < earliest) continue;
      if (latest && date > latest) break;
      if ((dayBudget.get(date) ?? 0) < minutes) continue;
      const slots = free.get(date) ?? [];
      const idx = slots.findIndex((s) => s.end - s.start >= minutes);
      if (idx === -1) continue;
      const slot = slots[idx];
      const start = slot.start;
      const rest = { start: start + minutes + 10, end: slot.end }; // 10-minute breather between sessions
      slots.splice(idx, 1, ...(rest.end - rest.start >= 5 ? [rest] : []));
      dayBudget.set(date, (dayBudget.get(date) ?? 0) - minutes);
      return { date, start };
    }
    return null;
  };

  for (const it of active) {
    const split = decisions[it.key] === 'split';
    const parts = split ? [Math.ceil(it.minutes / 2), Math.floor(it.minutes / 2)] : [it.minutes];
    // Deadline: a due date inside the horizon must be met; an overdue item just goes as early as possible.
    const latest = it.dueDate && it.dueDate >= t ? it.dueDate : null;
    // A topic waits until after its prerequisite's session, when both are in the plan.
    let earliest = t;
    for (const pid of it.blockedBy) {
      const pre = backlog.find((b) => b.topicId === pid);
      const preDate = pre ? placedOn.get(pre.key) : undefined;
      if (preDate && preDate > earliest) earliest = preDate;
    }
    const got: Placement[] = [];
    let failed = false;
    for (let p = 0; p < parts.length; p++) {
      // The second half of a split goes on a later day when possible, so the two halves are spaced out.
      const prev = got.length ? got[got.length - 1].date : null;
      const slot = prev
        ? take(parts[p], latest, addDays(prev, 1)) ?? take(parts[p], latest, prev)
        : take(parts[p], latest, earliest);
      if (!slot) {
        failed = true;
        break;
      }
      got.push({
        key: it.key,
        part: split ? ((p + 1) as 1 | 2) : null,
        date: slot.date,
        start: minutesToClock(slot.start),
        minutes: parts[p],
        title: split ? `${it.title} (part ${p + 1} of 2)` : it.title,
      });
    }
    if (failed) {
      // Give back anything partially taken so other items can use it.
      for (const g of got) restore(free, dayBudget, g);
      unplaced.push({ key: it.key, reason: whyNot(it, latest, dates, free, dayBudget, split) });
      continue;
    }
    placements.push(...got);
    placedOn.set(it.key, got[got.length - 1].date);
  }

  placements.sort((a, b) => compareDates(a.date, b.date) || a.start.localeCompare(b.start));
  return {
    horizonDays: opts.horizonDays,
    capacityMinutes,
    workloadMinutes,
    placements,
    unplaced,
    suggestions: suggest(backlog, placements, unplaced),
    usedFallbackWindows,
  };
}

function restore(free: Map<LocalDate, Interval[]>, budget: Map<LocalDate, number>, p: Placement) {
  const s = clockToMinutes(p.start);
  const slots = free.get(p.date) ?? [];
  slots.push({ start: s, end: s + p.minutes + 10 });
  slots.sort((a, b) => a.start - b.start);
  free.set(p.date, slots);
  budget.set(p.date, (budget.get(p.date) ?? 0) + p.minutes);
}

function whyNot(it: BacklogItem, latest: LocalDate | null, dates: LocalDate[], free: Map<LocalDate, Interval[]>, budget: Map<LocalDate, number>, split: boolean): string {
  const usable = dates.filter((d) => !latest || d <= latest);
  const largest = usable.reduce((m, d) => {
    const longestSlot = Math.max(0, ...(free.get(d) ?? []).map((s) => s.end - s.start));
    return Math.max(m, Math.min(budget.get(d) ?? 0, longestSlot));
  }, 0);
  const need = split ? Math.ceil(it.minutes / 2) : it.minutes;
  if (latest) {
    return largest === 0
      ? `No free study time left before ${formatDay(latest)}.`
      : `Needs ${formatMinutes(need)}; the most free in one block before ${formatDay(latest)} is ${formatMinutes(largest)}.`;
  }
  return largest === 0
    ? `No free study time left in the next ${dates.length} days.`
    : `Needs ${formatMinutes(need)}; the longest free block in the next ${dates.length} days is ${formatMinutes(largest)}.${split ? '' : ' Splitting it may help.'}`;
}

function suggest(backlog: BacklogItem[], placements: Placement[], unplaced: Unplaced[]): Suggestion[] {
  const order = new Map(backlog.map((b, i) => [b.key, i]));
  const placedKeys = [...new Set(placements.map((p) => p.key))];
  const used = new Set<string>();
  const out: Suggestion[] = [];
  for (const u of unplaced) {
    const target = backlog.find((b) => b.key === u.key)!;
    // Lowest-priority placed item that ranks below the unplaced one and frees enough time.
    const candidates = placedKeys
      .filter((k) => !used.has(k) && (order.get(k) ?? 0) > (order.get(u.key) ?? 0))
      .map((k) => backlog.find((b) => b.key === k)!)
      .filter((b) => b.minutes >= Math.min(target.minutes, 15))
      .sort((a, b) => (order.get(b.key) ?? 0) - (order.get(a.key) ?? 0));
    const pick = candidates[0];
    if (!pick) continue;
    used.add(pick.key);
    out.push({ deferKey: pick.key, toFitKey: u.key, text: `Defer “${pick.title}” (${formatMinutes(pick.minutes)}) to make room for “${target.title}”.` });
  }
  return out;
}

export interface ApplyResult {
  db: Database;
  summary: string[];
}

/** Apply an approved plan. Original records are kept and marked, never deleted. */
export function applyPlan(db: Database, backlog: BacklogItem[], decisions: Record<string, Decision>, plan: CatchUpPlan, now: Date = new Date()): ApplyResult {
  const schedule = db.schedule.map((e) => ({ ...e }));
  let tasks = db.tasks.map((t) => ({ ...t }));
  const summary: string[] = [];
  const unplacedKeys = new Set(plan.unplaced.map((u) => u.key));

  for (const it of backlog) {
    const decision = decisions[it.key] ?? 'schedule';
    const original = it.kind === 'entry' ? schedule.find((e) => e.id === it.sourceId) : undefined;
    const task = it.kind === 'task' ? tasks.find((t) => t.id === it.sourceId) : original?.taskId ? tasks.find((t) => t.id === original.taskId) : undefined;

    if (decision === 'remove') {
      if (original) original.status = 'skipped';
      if (it.kind === 'task' && task) tasks = tasks.map((t) => (t.id === task.id ? { ...t, status: 'archived' } : t));
      summary.push(`Removed “${it.title}”`);
      continue;
    }
    if (decision === 'defer') {
      if (original) original.status = 'deferred';
      summary.push(`Deferred “${it.title}” — it stays in your backlog`);
      continue;
    }
    if (unplacedKeys.has(it.key)) {
      summary.push(`Left “${it.title}” unchanged — it did not fit`);
      continue;
    }
    const parts = plan.placements.filter((p) => p.key === it.key);
    const created: ScheduleEntry[] = parts.map((p) => ({
      id: uid('sch'),
      date: p.date,
      start: p.start,
      durationMinutes: p.minutes,
      title: p.title,
      courseId: it.courseId,
      topicId: it.topicId,
      taskId: task?.id ?? null,
      importance: it.importance,
      status: 'planned',
      sessionId: null,
      origin: 'catchup',
      replacedById: null,
      createdAt: now.toISOString(),
    }));
    schedule.push(...created);
    if (original && created.length) {
      original.status = 'rescheduled';
      original.replacedById = created[0].id;
    }
    summary.push(`Moved “${it.title}” to ${parts.map((p) => `${formatDay(p.date)} ${p.start}`).join(' and ')}`);
  }

  return { db: { ...db, schedule, tasks }, summary };
}

/** The number of distinct weekdays with availability — used to explain capacity. */
export function availabilityDays(availability: AvailabilityWindow[]): number {
  return new Set(availability.map((w) => w.weekday)).size;
}

export function horizonLabel(days: number, now: Date = new Date()): string {
  const t = today(now);
  const end = addDays(t, days - 1);
  return `${formatDay(t)} – ${formatDay(end)}`;
}
