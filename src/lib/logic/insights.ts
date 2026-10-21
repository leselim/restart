// Read-only derivations used by the dashboard, progress and checkpoint screens.
// Every recommendation carries the plain-language reason it was chosen.
import type { Checkpoint, Course, Database, ID, LocalDate, ScheduleEntry, Topic } from '../types';
import { addDays, compareDates, diffDays, formatClock, formatDue, formatRelativeDay, startOfWeek, toLocalDate, today, weekDates } from '../dates';
import { derivedStatus, isMissed, missedEntries, prerequisitesMet, studyQueue } from './schedule';

export interface NextAction {
  kind: 'resume_session' | 'start_planned' | 'continue_checkpoint' | 'review_topic' | 'catch_up' | 'start_topic' | 'add_material';
  title: string;
  detail: string;
  reason: string;
  cta: { label: string; to: string };
  topicId?: ID;
  courseId?: ID;
}

export function latestCheckpoint(db: Database, opts: { topicId?: ID; courseId?: ID; includeResolved?: boolean } = {}): Checkpoint | null {
  const list = db.checkpoints
    .filter((c) => (opts.includeResolved || !c.resolved) && (!opts.topicId || c.topicId === opts.topicId) && (!opts.courseId || c.courseId === opts.courseId))
    .filter((c) => !db.courses.find((co) => co.id === c.courseId)?.archived)
    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate) || b.updatedAt.localeCompare(a.updatedAt));
  return list[0] ?? null;
}

export function sessionLink(topicId: ID, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({ topic: topicId, ...extra });
  return `/session?${q.toString()}`;
}

export function nextAction(db: Database, now: Date = new Date()): NextAction {
  const t = today(now);
  const topic = (id: ID | null | undefined) => (id ? db.topics.find((x) => x.id === id) : undefined);

  if (db.activeSession) {
    const tp = topic(db.activeSession.topicId);
    return {
      kind: 'resume_session',
      title: `Return to ${tp?.title ?? 'your session'}`,
      detail: db.activeSession.objective || db.activeSession.task || 'Your session is still open.',
      reason: db.activeSession.pausedAt ? 'You paused a session and it is waiting for you.' : 'A session is still in progress.',
      cta: { label: 'Back to session', to: '/session' },
      topicId: db.activeSession.topicId,
      courseId: db.activeSession.courseId,
    };
  }

  const upcomingToday = db.schedule
    .filter((e) => e.date === t && e.status === 'planned' && !isMissed(e, now) && e.topicId)
    .sort((a, b) => a.start.localeCompare(b.start))[0];
  if (upcomingToday) {
    const st = derivedStatus(upcomingToday, now);
    return {
      kind: 'start_planned',
      title: upcomingToday.title,
      detail: topic(upcomingToday.topicId)?.position ? `Resume at ${topic(upcomingToday.topicId)!.position}` : `${upcomingToday.durationMinutes} minute session`,
      reason: st === 'in_progress' ? `Planned for now (${formatClock(upcomingToday.start)}).` : `Planned for today at ${formatClock(upcomingToday.start)}.`,
      cta: { label: 'Start session', to: sessionLink(upcomingToday.topicId!, { entry: upcomingToday.id }) },
      topicId: upcomingToday.topicId!,
      courseId: upcomingToday.courseId ?? undefined,
    };
  }

  const cp = latestCheckpoint(db);
  if (cp && topic(cp.topicId)?.status !== 'completed') {
    return {
      kind: 'continue_checkpoint',
      title: topic(cp.topicId)?.title ?? 'Your last topic',
      detail: cp.nextAction || (cp.position ? `Resume at ${cp.position}` : 'Pick up where you stopped.'),
      reason: `From your checkpoint ${formatRelativeDay(toLocalDate(new Date(cp.sessionDate)), now).toLowerCase()}.`,
      cta: { label: 'Continue studying', to: sessionLink(cp.topicId) },
      topicId: cp.topicId,
      courseId: cp.courseId,
    };
  }

  const review = studyQueue(db).find((x) => x.status === 'needs_review');
  if (review) {
    return {
      kind: 'review_topic',
      title: `Review ${review.title}`,
      detail: 'You flagged this as not fully clear yet.',
      reason: 'Topics marked “Needs review” come before new material.',
      cta: { label: 'Start review', to: sessionLink(review.id, { task: 'Review' }) },
      topicId: review.id,
      courseId: review.courseId,
    };
  }

  const missed = missedEntries(db.schedule, now);
  if (missed.length >= 2) {
    return {
      kind: 'catch_up',
      title: 'Rebuild your week',
      detail: `${missed.length} planned sessions didn’t happen. Choose what still matters.`,
      reason: 'Several sessions slipped — a fresh plan is quicker than catching up one by one.',
      cta: { label: 'Open catch-up', to: '/catch-up' },
    };
  }

  const next = studyQueue(db).find((x) => x.status === 'in_progress' || prerequisitesMet(x, db.topics));
  if (next) {
    return {
      kind: 'start_topic',
      title: next.title,
      detail: next.position ? `Resume at ${next.position}` : 'Start from the beginning.',
      reason: next.status === 'in_progress' ? 'It is already in progress.' : 'It is the next topic in your course order with its prerequisites done.',
      cta: { label: next.status === 'in_progress' ? 'Continue studying' : 'Start this topic', to: sessionLink(next.id) },
      topicId: next.id,
      courseId: next.courseId,
    };
  }

  return {
    kind: 'add_material',
    title: db.courses.length ? 'Everything is up to date' : 'Add what you are learning',
    detail: db.courses.length ? 'Add new topics when you are ready for more.' : 'Create a course and list its topics to get started.',
    reason: db.courses.length ? 'All active topics are complete.' : 'There is nothing to study yet.',
    cta: { label: db.courses.length ? 'Open learning' : 'Add a course', to: '/learning' },
  };
}

// ---------- Attention list (dashboard table) ----------

export interface AttentionItem {
  id: string;
  kind: 'session' | 'missed' | 'task' | 'review' | 'deadline';
  title: string;
  courseId: ID | null;
  topicId: ID | null;
  status: string;
  tone: 'neutral' | 'warn' | 'good' | 'info';
  when: string;
  sortKey: string;
  minutes: number | null;
  action: { label: string; to: string } | null;
  sourceId: ID;
}

export function attentionItems(db: Database, now: Date = new Date()): AttentionItem[] {
  const t = today(now);
  const soon = addDays(t, 7);
  const items: AttentionItem[] = [];
  const archived = new Set(db.courses.filter((c) => c.archived).map((c) => c.id));
  const live = (courseId: ID | null) => !courseId || !archived.has(courseId);

  for (const e of db.schedule) {
    if (!live(e.courseId)) continue;
    const st = derivedStatus(e, now);
    if (e.date === t && (st === 'planned' || st === 'in_progress')) {
      items.push({
        id: `s-${e.id}`,
        kind: 'session',
        title: e.title,
        courseId: e.courseId,
        topicId: e.topicId,
        status: st === 'in_progress' ? 'Now' : 'Planned',
        tone: 'info',
        when: `Today ${e.start}`,
        sortKey: `1-${e.start}`,
        minutes: e.durationMinutes,
        action: e.topicId ? { label: 'Start', to: sessionLink(e.topicId, { entry: e.id }) } : null,
        sourceId: e.id,
      });
    }
  }
  const missed = missedEntries(db.schedule, now).filter((e) => live(e.courseId));
  for (const e of missed.slice(-3)) {
    items.push({
      id: `m-${e.id}`,
      kind: 'missed',
      title: e.title,
      courseId: e.courseId,
      topicId: e.topicId,
      status: 'Missed',
      tone: 'warn',
      when: formatRelativeDay(e.date, now),
      sortKey: `3-${e.date}`,
      minutes: e.durationMinutes,
      action: { label: 'Re-plan', to: '/catch-up' },
      sourceId: e.id,
    });
  }
  for (const task of db.tasks) {
    if (task.status !== 'open' || !task.dueDate || task.dueDate > soon || !live(task.courseId)) continue;
    items.push({
      id: `t-${task.id}`,
      kind: 'task',
      title: task.title,
      courseId: task.courseId,
      topicId: task.topicId,
      status: task.dueDate < t ? 'Overdue' : 'Due soon',
      tone: task.dueDate < t ? 'warn' : 'neutral',
      when: formatDue(task.dueDate, now),
      sortKey: `${task.dueDate < t ? 0 : 2}-${task.dueDate}`,
      minutes: task.estimateMinutes,
      action: task.topicId ? { label: 'Study', to: sessionLink(task.topicId, { task: task.title }) } : null,
      sourceId: task.id,
    });
  }
  for (const d of db.deadlines) {
    if (d.done || d.dueDate < t || d.dueDate > addDays(t, 14) || !live(d.courseId)) continue;
    items.push({
      id: `d-${d.id}`,
      kind: 'deadline',
      title: d.title,
      courseId: d.courseId,
      topicId: null,
      status: 'Deadline',
      tone: diffDays(d.dueDate, t) <= 3 ? 'warn' : 'neutral',
      when: formatDue(d.dueDate, now),
      sortKey: `2-${d.dueDate}`,
      minutes: null,
      action: { label: 'Plan', to: '/planner' },
      sourceId: d.id,
    });
  }
  for (const tp of db.topics) {
    if (tp.status !== 'needs_review' || !live(tp.courseId)) continue;
    items.push({
      id: `r-${tp.id}`,
      kind: 'review',
      title: tp.title,
      courseId: tp.courseId,
      topicId: tp.id,
      status: 'Needs review',
      tone: 'neutral',
      when: '—',
      sortKey: `4-${tp.updatedAt}`,
      minutes: Math.min(tp.estimateMinutes, 30),
      action: { label: 'Review', to: sessionLink(tp.id, { task: 'Review' }) },
      sourceId: tp.id,
    });
  }
  return items.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
}

// ---------- Progress ----------

export interface CourseProgress {
  course: Course;
  total: number;
  completed: number;
  inProgress: number;
  needsReview: number;
  notStarted: number;
  ratio: number;
  completedThisWeek: number;
  understanding: { solid: number; partial: number; shaky: number; unrated: number };
}

export function courseProgress(db: Database, course: Course, now: Date = new Date()): CourseProgress {
  const topics = db.topics.filter((t) => t.courseId === course.id);
  const weekStart = startOfWeek(today(now), db.preferences.weekStartsOn);
  const count = (s: Topic['status']) => topics.filter((t) => t.status === s).length;
  const completed = count('completed');
  return {
    course,
    total: topics.length,
    completed,
    inProgress: count('in_progress'),
    needsReview: count('needs_review'),
    notStarted: count('not_started'),
    ratio: topics.length ? completed / topics.length : 0,
    completedThisWeek: topics.filter((t) => t.completedAt && toLocalDate(new Date(t.completedAt)) >= weekStart).length,
    understanding: {
      solid: topics.filter((t) => t.understanding === 'solid').length,
      partial: topics.filter((t) => t.understanding === 'partial').length,
      shaky: topics.filter((t) => t.understanding === 'shaky').length,
      unrated: topics.filter((t) => t.understanding === 'unrated').length,
    },
  };
}

export interface DayActivity {
  date: LocalDate;
  minutes: number;
  plannedMinutes: number;
  sessions: number;
}

export function activityByDay(db: Database, from: LocalDate, days: number): DayActivity[] {
  const out: DayActivity[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    const sessions = db.sessions.filter((s) => toLocalDate(new Date(s.startedAt)) === date);
    const planned = db.schedule.filter((e) => e.date === date && (e.status === 'planned' || e.status === 'completed'));
    out.push({
      date,
      minutes: sessions.reduce((s, x) => s + x.activeMinutes, 0),
      plannedMinutes: planned.reduce((s, e) => s + e.durationMinutes, 0),
      sessions: sessions.length,
    });
  }
  return out;
}

export interface WeekSummary {
  weekStart: LocalDate;
  days: DayActivity[];
  minutes: number;
  sessions: number;
  planned: number;
  plannedCompleted: number;
  plannedMissed: number;
  topicsCompleted: number;
  checkpoints: number;
  questionsRaised: number;
}

export function weekSummary(db: Database, weekStart: LocalDate, now: Date = new Date()): WeekSummary {
  const dates = weekDates(weekStart);
  const end = dates[6];
  const inWeek = (iso: string) => {
    const d = toLocalDate(new Date(iso));
    return d >= weekStart && d <= end;
  };
  const planned = db.schedule.filter((e) => e.date >= weekStart && e.date <= end && e.status !== 'rescheduled');
  const days = activityByDay(db, weekStart, 7);
  return {
    weekStart,
    days,
    minutes: days.reduce((s, d) => s + d.minutes, 0),
    sessions: days.reduce((s, d) => s + d.sessions, 0),
    planned: planned.length,
    plannedCompleted: planned.filter((e) => e.status === 'completed').length,
    plannedMissed: planned.filter((e) => isMissed(e, now) || e.status === 'skipped').length,
    topicsCompleted: db.topics.filter((t) => t.completedAt && inWeek(t.completedAt)).length,
    checkpoints: db.checkpoints.filter((c) => inWeek(c.sessionDate)).length,
    questionsRaised: db.checkpoints.filter((c) => inWeek(c.sessionDate) && c.confusing.trim()).length,
  };
}

export function outstandingQuestions(db: Database): Checkpoint[] {
  return db.checkpoints
    .filter((c) => !c.resolved && c.confusing.trim())
    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
}

export function daysSinceLastStudy(db: Database, now: Date = new Date()): number | null {
  const last = [...db.sessions].sort((a, b) => b.endedAt.localeCompare(a.endedAt))[0];
  if (!last) return null;
  return diffDays(today(now), toLocalDate(new Date(last.endedAt)));
}

export function upcomingEntries(db: Database, from: LocalDate, days: number, now: Date = new Date()): ScheduleEntry[] {
  const end = addDays(from, days - 1);
  return db.schedule
    .filter((e) => e.date >= from && e.date <= end && e.status === 'planned' && !isMissed(e, now))
    .sort((a, b) => compareDates(a.date, b.date) || a.start.localeCompare(b.start));
}
