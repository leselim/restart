// Read-only derivations used by Today, Progress and checkpoint screens.
// Every recommendation carries the plain-language reason it was chosen. No scoring model, no AI.
import type { Checkpoint, Workspace, Database, ID, LocalDate, ScheduleEntry, Task, Topic } from '../types';
import { addDays, compareDates, diffDays, formatClock, formatDue, formatRelativeDay, startOfWeek, toLocalDate, today, weekDates } from '../dates';
import { derivedStatus, isMissed, missedEntries, prerequisitesMet, studyQueue } from './schedule';

export interface NextAction {
  kind: 'resume_session' | 'start_planned' | 'continue_checkpoint' | 'review_topic' | 'catch_up' | 'start_priority' | 'start_topic' | 'start_task' | 'add_material';
  title: string;
  detail: string;
  reason: string;
  cta: { label: string; to: string };
  topicId?: ID;
  taskId?: ID;
  workspaceId?: ID;
}

export function latestCheckpoint(db: Database, opts: { topicId?: ID; workspaceId?: ID; taskId?: ID; includeResolved?: boolean } = {}): Checkpoint | null {
  const list = db.checkpoints
    .filter(
      (c) =>
        (opts.includeResolved || !c.resolved) &&
        (!opts.topicId || c.topicId === opts.topicId) &&
        (!opts.taskId || c.taskId === opts.taskId) &&
        (!opts.workspaceId || c.workspaceId === opts.workspaceId),
    )
    .filter((c) => !db.workspaces.find((co) => co.id === c.workspaceId)?.archived)
    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate) || b.updatedAt.localeCompare(a.updatedAt));
  return list[0] ?? null;
}

/** What a checkpoint is about, in plain words: the topic, the task, the workspace, or a generic label. */
export function placeTitle(db: Database, cp: Pick<Checkpoint, 'topicId' | 'taskId' | 'workspaceId'>): string {
  return (
    (cp.topicId && db.topics.find((t) => t.id === cp.topicId)?.title) ||
    (cp.taskId && db.tasks.find((t) => t.id === cp.taskId)?.title) ||
    (cp.workspaceId && db.workspaces.find((w) => w.id === cp.workspaceId)?.title) ||
    'Saved place'
  );
}

export interface FocusTarget {
  workspaceId?: ID | null;
  topicId?: ID | null;
  taskId?: ID | null;
  entry?: ID | null;
  label?: string;
}

/** Link to the Focus screen with the given thing preselected. */
export function focusLink(t: FocusTarget = {}): string {
  const q = new URLSearchParams();
  if (t.workspaceId) q.set('workspace', t.workspaceId);
  if (t.topicId) q.set('topic', t.topicId);
  if (t.taskId) q.set('task', t.taskId);
  if (t.entry) q.set('entry', t.entry);
  if (t.label) q.set('label', t.label);
  const s = q.toString();
  return s ? `/focus?${s}` : '/focus';
}

/** Topic shortcut kept for the learning screens. */
export function sessionLink(topicId: ID, extra: Record<string, string> = {}): string {
  return focusLink({ topicId, entry: extra.entry, label: extra.label });
}

/** The checkpoint's own "pick up where you left off" target. */
export function resumeLink(cp: Pick<Checkpoint, 'topicId' | 'taskId' | 'workspaceId'>): string {
  return focusLink({ topicId: cp.topicId, taskId: cp.taskId, workspaceId: cp.workspaceId });
}

function taskIsOpen(db: Database, id: ID | null | undefined): boolean {
  if (!id) return true;
  const t = db.tasks.find((x) => x.id === id);
  return !!t && t.status === 'open';
}

/**
 * The single most useful next step, chosen by fixed rules in this order:
 * a session in progress, a block planned for today, the last saved place, review items, a rebuild when
 * several sessions slipped, today's chosen priorities, then the next item in workspace order.
 */
export function nextAction(db: Database, now: Date = new Date()): NextAction {
  const t = today(now);
  const topic = (id: ID | null | undefined) => (id ? db.topics.find((x) => x.id === id) : undefined);
  const task = (id: ID | null | undefined) => (id ? db.tasks.find((x) => x.id === id) : undefined);

  if (db.activeSession) {
    const s = db.activeSession;
    return {
      kind: 'resume_session',
      title: topic(s.topicId)?.title ?? task(s.taskId)?.title ?? (s.label || 'Your focus session'),
      detail: s.objective || s.label || 'Your session is still open.',
      reason: s.pausedAt ? 'You paused a session and it is waiting for you.' : 'A session is still in progress.',
      cta: { label: 'Back to session', to: '/focus' },
      topicId: s.topicId ?? undefined,
      taskId: s.taskId ?? undefined,
      workspaceId: s.workspaceId ?? undefined,
    };
  }

  const upcomingToday = db.schedule
    .filter((e) => e.date === t && e.status === 'planned' && !isMissed(e, now))
    .sort((a, b) => a.start.localeCompare(b.start))[0];
  if (upcomingToday) {
    const st = derivedStatus(upcomingToday, now);
    const tp = topic(upcomingToday.topicId);
    return {
      kind: 'start_planned',
      title: upcomingToday.title,
      detail: tp?.position ? `Resume at ${tp.position}` : `${upcomingToday.durationMinutes} minute focus session`,
      reason: st === 'in_progress' ? `Planned for now (${formatClock(upcomingToday.start)}).` : `Planned for today at ${formatClock(upcomingToday.start)}.`,
      cta: { label: 'Start focusing', to: focusLink({ workspaceId: upcomingToday.workspaceId, topicId: upcomingToday.topicId, taskId: upcomingToday.taskId, entry: upcomingToday.id }) },
      topicId: upcomingToday.topicId ?? undefined,
      taskId: upcomingToday.taskId ?? undefined,
      workspaceId: upcomingToday.workspaceId ?? undefined,
    };
  }

  const cp = latestCheckpoint(db);
  if (cp && topic(cp.topicId)?.status !== 'completed' && taskIsOpen(db, cp.taskId)) {
    return {
      kind: 'continue_checkpoint',
      title: placeTitle(db, cp),
      detail: cp.nextAction || (cp.position ? `Resume at ${cp.position}` : 'Pick up where you stopped.'),
      reason: `From your checkpoint ${formatRelativeDay(toLocalDate(new Date(cp.sessionDate)), now).toLowerCase()}.`,
      cta: { label: 'Pick up where you left off', to: resumeLink(cp) },
      topicId: cp.topicId ?? undefined,
      taskId: cp.taskId ?? undefined,
      workspaceId: cp.workspaceId ?? undefined,
    };
  }

  const review = studyQueue(db).find((x) => x.status === 'needs_review');
  if (review) {
    return {
      kind: 'review_topic',
      title: `Review ${review.title}`,
      detail: 'You marked this as not fully clear yet.',
      reason: 'Topics marked Needs review come before new material.',
      cta: { label: 'Start review', to: sessionLink(review.id, { label: 'Review' }) },
      topicId: review.id,
      workspaceId: review.workspaceId,
    };
  }

  const missed = missedEntries(db.schedule, now);
  if (missed.length >= 2) {
    return {
      kind: 'catch_up',
      title: 'Plans changed?',
      detail: `${missed.length} planned sessions did not happen. Choose what still matters.`,
      reason: 'When several sessions slip, a fresh plan is quicker than catching up one by one.',
      cta: { label: 'Open catch-up', to: '/catch-up' },
    };
  }

  const priority = db.tasks
    .filter((x) => x.status === 'open' && x.priorityDate === t)
    .sort((a, b) => importanceRank(a) - importanceRank(b) || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))[0];
  if (priority) {
    return {
      kind: 'start_priority',
      title: priority.title,
      detail: priority.description || `About ${priority.estimateMinutes} minutes`,
      reason: 'You chose this as one of today’s priorities.',
      cta: { label: 'Start focusing', to: focusLink({ workspaceId: priority.workspaceId, topicId: priority.topicId, taskId: priority.id }) },
      taskId: priority.id,
      topicId: priority.topicId ?? undefined,
      workspaceId: priority.workspaceId ?? undefined,
    };
  }

  const next = studyQueue(db).find((x) => x.status === 'in_progress' || prerequisitesMet(x, db.topics));
  if (next) {
    return {
      kind: 'start_topic',
      title: next.title,
      detail: next.position ? `Resume at ${next.position}` : 'Start from the beginning.',
      reason: next.status === 'in_progress' ? 'It is already in progress.' : 'It is next in workspace order and its prerequisites are done.',
      cta: { label: next.status === 'in_progress' ? 'Pick up where you left off' : 'Start this topic', to: sessionLink(next.id) },
      topicId: next.id,
      workspaceId: next.workspaceId,
    };
  }

  const open = dueOrder(db.tasks.filter((x) => x.status === 'open' && !db.workspaces.find((w) => w.id === x.workspaceId)?.archived))[0];
  if (open) {
    return {
      kind: 'start_task',
      title: open.title,
      detail: open.dueDate ? formatDue(open.dueDate, now) : `About ${open.estimateMinutes} minutes`,
      reason: open.dueDate ? 'It has the nearest due date.' : 'It is the oldest open task.',
      cta: { label: 'Start focusing', to: focusLink({ workspaceId: open.workspaceId, topicId: open.topicId, taskId: open.id }) },
      taskId: open.id,
      workspaceId: open.workspaceId ?? undefined,
    };
  }

  return {
    kind: 'add_material',
    title: db.workspaces.length ? 'Nothing waiting for you' : 'What are you working on?',
    detail: db.workspaces.length ? 'Add a task when something comes up.' : 'Make a workspace or add a task to begin.',
    reason: db.workspaces.length ? 'Every open task is done.' : 'There is nothing to continue yet.',
    cta: { label: db.workspaces.length ? 'Open workspaces' : 'Make a workspace', to: '/workspaces' },
  };
}

const importanceRank = (t: Task) => (t.importance === 'high' ? 0 : t.importance === 'medium' ? 1 : 2);

/** Nearest due date first, then importance, then oldest. Tasks without a date follow dated ones. */
export function dueOrder(tasks: Task[]): Task[] {
  return [...tasks].sort(
    (a, b) => (a.dueDate ?? '9999-99-99').localeCompare(b.dueDate ?? '9999-99-99') || importanceRank(a) - importanceRank(b) || a.createdAt.localeCompare(b.createdAt),
  );
}

// ---------- Attention list (dashboard table) ----------

export interface AttentionItem {
  id: string;
  kind: 'session' | 'missed' | 'task' | 'review' | 'deadline';
  title: string;
  workspaceId: ID | null;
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
  const archived = new Set(db.workspaces.filter((c) => c.archived).map((c) => c.id));
  const live = (workspaceId: ID | null) => !workspaceId || !archived.has(workspaceId);

  for (const e of db.schedule) {
    if (!live(e.workspaceId)) continue;
    const st = derivedStatus(e, now);
    if (e.date === t && (st === 'planned' || st === 'in_progress')) {
      items.push({
        id: `s-${e.id}`,
        kind: 'session',
        title: e.title,
        workspaceId: e.workspaceId,
        topicId: e.topicId,
        status: st === 'in_progress' ? 'Now' : 'Planned',
        tone: 'info',
        when: `Today ${e.start}`,
        sortKey: `1-${e.start}`,
        minutes: e.durationMinutes,
        action: { label: 'Start', to: focusLink({ workspaceId: e.workspaceId, topicId: e.topicId, taskId: e.taskId, entry: e.id }) },
        sourceId: e.id,
      });
    }
  }
  const missed = missedEntries(db.schedule, now).filter((e) => live(e.workspaceId));
  for (const e of missed.slice(-3)) {
    items.push({
      id: `m-${e.id}`,
      kind: 'missed',
      title: e.title,
      workspaceId: e.workspaceId,
      topicId: e.topicId,
      status: 'Slipped',
      tone: 'neutral',
      when: formatRelativeDay(e.date, now),
      sortKey: `3-${e.date}`,
      minutes: e.durationMinutes,
      action: { label: 'Replan', to: '/catch-up' },
      sourceId: e.id,
    });
  }
  for (const task of db.tasks) {
    if (task.status !== 'open' || !task.dueDate || task.dueDate > soon || !live(task.workspaceId)) continue;
    items.push({
      id: `t-${task.id}`,
      kind: 'task',
      title: task.title,
      workspaceId: task.workspaceId,
      topicId: task.topicId,
      status: task.dueDate < t ? 'Past due' : 'Due soon',
      tone: 'neutral',
      when: formatDue(task.dueDate, now),
      sortKey: `${task.dueDate < t ? 0 : 2}-${task.dueDate}`,
      minutes: task.estimateMinutes,
      action: { label: 'Focus', to: focusLink({ workspaceId: task.workspaceId, topicId: task.topicId, taskId: task.id }) },
      sourceId: task.id,
    });
  }
  for (const d of db.deadlines) {
    if (d.done || d.dueDate < t || d.dueDate > addDays(t, 14) || !live(d.workspaceId)) continue;
    items.push({
      id: `d-${d.id}`,
      kind: 'deadline',
      title: d.title,
      workspaceId: d.workspaceId,
      topicId: null,
      status: 'Deadline',
      tone: 'neutral',
      when: formatDue(d.dueDate, now),
      sortKey: `2-${d.dueDate}`,
      minutes: null,
      action: { label: 'Plan', to: '/planner' },
      sourceId: d.id,
    });
  }
  for (const tp of db.topics) {
    if (tp.status !== 'needs_review' || !live(tp.workspaceId)) continue;
    items.push({
      id: `r-${tp.id}`,
      kind: 'review',
      title: tp.title,
      workspaceId: tp.workspaceId,
      topicId: tp.id,
      status: 'Needs review',
      tone: 'neutral',
      when: 'Anytime',
      sortKey: `4-${tp.updatedAt}`,
      minutes: Math.min(tp.estimateMinutes, 30),
      action: { label: 'Review', to: sessionLink(tp.id, { label: 'Review' }) },
      sourceId: tp.id,
    });
  }
  return items.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
}

// ---------- Progress ----------

export interface WorkspaceProgress {
  workspace: Workspace;
  total: number;
  completed: number;
  inProgress: number;
  needsReview: number;
  notStarted: number;
  ratio: number;
  completedThisWeek: number;
  understanding: { solid: number; partial: number; shaky: number; unrated: number };
}

export function workspaceProgress(db: Database, workspace: Workspace, now: Date = new Date()): WorkspaceProgress {
  const topics = db.topics.filter((t) => t.workspaceId === workspace.id);
  const weekStart = startOfWeek(today(now), db.preferences.weekStartsOn);
  const count = (s: Topic['status']) => topics.filter((t) => t.status === s).length;
  const completed = count('completed');
  return {
    workspace,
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
    questionsRaised: db.checkpoints.filter((c) => inWeek(c.sessionDate) && c.unresolved.trim()).length,
  };
}

export function outstandingQuestions(db: Database): Checkpoint[] {
  return db.checkpoints
    .filter((c) => !c.resolved && c.unresolved.trim())
    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
}

export function daysSinceLastFocus(db: Database, now: Date = new Date()): number | null {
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

// ---------- Workspace summary ----------

export interface WorkspaceSummary {
  workspace: Workspace;
  /** What is being counted: topics in a learning workspace, tasks in a general one. */
  unit: 'topic' | 'task';
  total: number;
  done: number;
  open: number;
  ratio: number;
  next: { title: string; detail: string; to: string } | null;
  lastActivity: string;
}

/** A plain count of progress for one workspace. General workspaces count tasks, learning workspaces count topics. */
export function workspaceSummary(db: Database, w: Workspace): WorkspaceSummary {
  const tasks = db.tasks.filter((t) => t.workspaceId === w.id && t.status !== 'archived');
  const lastSession = db.sessions.filter((s) => s.workspaceId === w.id).reduce((m, s) => (s.endedAt > m ? s.endedAt : m), w.updatedAt);
  const base = { workspace: w, lastActivity: lastSession };
  if (w.kind === 'learning') {
    const p = workspaceProgress(db, w);
    const nextTopic = studyQueue(db, w.id)[0];
    const nextTask = dueOrder(tasks.filter((t) => t.status === 'open'))[0];
    return {
      ...base,
      unit: 'topic',
      total: p.total,
      done: p.completed,
      open: p.total - p.completed,
      ratio: p.ratio,
      next: nextTopic
        ? { title: nextTopic.title, detail: nextTopic.position, to: sessionLink(nextTopic.id) }
        : nextTask
          ? { title: nextTask.title, detail: '', to: focusLink({ workspaceId: w.id, taskId: nextTask.id }) }
          : null,
    };
  }
  const open = tasks.filter((t) => t.status === 'open');
  const done = tasks.filter((t) => t.status === 'done').length;
  const nextTask = dueOrder(open)[0];
  return {
    ...base,
    unit: 'task',
    total: tasks.length,
    done,
    open: open.length,
    ratio: tasks.length ? done / tasks.length : 0,
    next: nextTask ? { title: nextTask.title, detail: '', to: focusLink({ workspaceId: w.id, taskId: nextTask.id }) } : null,
  };
}
