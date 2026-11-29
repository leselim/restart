// Read-only derivations used by Today, Progress and checkpoint screens.
// Every recommendation carries the plain-language reasons it was chosen. Fixed, readable rules and arithmetic. No AI.
import type { Checkpoint, Workspace, Database, ID, LocalDate, ScheduleEntry, Task, Topic } from '../types';
import { addDays, compareDates, diffDays, formatClock, formatDue, formatRelativeDay, startOfWeek, toLocalDate, today, weekDates } from '../dates';
import { derivedStatus, freeSlotsForDate, isMissed, missedEntries, prerequisitesMet, topicQueue } from './schedule';
import { reviewState } from './sorting';

export type NextActionKind = 'resume_session' | 'start_planned' | 'continue_checkpoint' | 'review_topic' | 'catch_up' | 'start_priority' | 'start_topic' | 'start_task' | 'decide_choice' | 'sort_inbox' | 'add_material';

export interface NextAction {
  kind: NextActionKind;
  title: string;
  detail: string;
  /** One sentence, kept for places that show a single line. */
  reason: string;
  /** Every reason this was chosen, most important first. */
  because: string[];
  /** A caution worth knowing before starting, such as "longer than the time left today". */
  note?: string;
  cta: { label: string; to: string };
  topicId?: ID;
  taskId?: ID;
  workspaceId?: ID;
  thoughtId?: ID;
  /** Stable key used for "Not today". */
  key: string;
  /** Up to two other good options, so the person stays in control. */
  alternatives: Alternative[];
}
export type Alternative = Omit<NextAction, 'alternatives'>;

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

/** Free minutes left today inside the person's availability, or null when they have not set any. */
export function freeMinutesToday(db: Database, now: Date = new Date()): number | null {
  if (!db.preferences.availability.length) return null;
  return freeSlotsForDate(today(now), db.preferences.availability, db.schedule, now).reduce((sum, f) => sum + (f.end - f.start), 0);
}

export interface Workload {
  /** Minutes of estimated work with a due date in the next seven days. */
  neededMinutes: number;
  /** Free minutes inside availability over the same days, after what is already planned. */
  freeMinutes: number;
  overBy: number;
  over: boolean;
  message: string;
}

/** Is more due this week than there is free time for? Plain arithmetic, shown with the numbers. */
export function workload(db: Database, now: Date = new Date()): Workload | null {
  if (!db.preferences.availability.length) return null;
  const t = today(now);
  const end = addDays(t, 6);
  const live = new Set(db.workspaces.filter((w) => !w.archived).map((w) => w.id));
  const due = db.tasks.filter((x) => x.status === 'open' && x.dueDate && x.dueDate <= end && (!x.workspaceId || live.has(x.workspaceId)));
  const neededMinutes = due.reduce((sum, x) => sum + x.estimateMinutes, 0);
  let freeMinutes = 0;
  for (let i = 0; i < 7; i++) freeMinutes += freeSlotsForDate(addDays(t, i), db.preferences.availability, db.schedule.filter((e) => !(e.taskId && due.some((x) => x.id === e.taskId))), now).reduce((sum, f) => sum + (f.end - f.start), 0);
  const overBy = Math.max(0, neededMinutes - freeMinutes);
  const h = (m: number) => (m >= 60 ? `${Math.round((m / 60) * 10) / 10} h` : `${m} min`);
  return {
    neededMinutes,
    freeMinutes,
    overBy,
    over: overBy > 0 && due.length > 0,
    message: overBy > 0 && due.length > 0 ? `About ${h(neededMinutes)} of work is due in the next seven days and you have about ${h(freeMinutes)} free. Something needs to move.` : '',
  };
}

interface Candidate {
  score: number;
  action: Alternative;
}

export interface NextActionOptions {
  /** Keys the person set aside for today with "Not today". */
  skip?: string[];
}

/**
 * The most useful next step, with the reasons. Hard rules first: a session in progress, then a block that
 * is running or about to start. Everything else is scored from facts the person already gave: due dates,
 * importance, their own priorities, effort against free time, saved next steps, what other work depends
 * on it, how long it has waited. The reasons come from the same numbers, so they are always true.
 */
export function nextAction(db: Database, now: Date = new Date(), opts: NextActionOptions = {}): NextAction {
  const t = today(now);
  const skip = new Set(opts.skip ?? []);
  const topic = (id: ID | null | undefined) => (id ? db.topics.find((x) => x.id === id) : undefined);
  const task = (id: ID | null | undefined) => (id ? db.tasks.find((x) => x.id === id) : undefined);
  const mk = (a: Omit<Alternative, 'alternatives'>): Alternative => a;
  const done = (a: Alternative, alternatives: Alternative[] = []): NextAction => ({ ...a, alternatives });

  if (db.activeSession) {
    const s = db.activeSession;
    const because = [s.pausedAt ? 'You paused a session and it is waiting for you.' : 'A session is still in progress.'];
    return done(
      mk({
        kind: 'resume_session',
        key: `session-${s.id}`,
        title: topic(s.topicId)?.title ?? task(s.taskId)?.title ?? (s.label || 'Your focus session'),
        detail: s.objective || s.label || 'Your session is still open.',
        reason: because[0],
        because,
        cta: { label: 'Back to session', to: '/focus' },
        topicId: s.topicId ?? undefined,
        taskId: s.taskId ?? undefined,
        workspaceId: s.workspaceId ?? undefined,
      }),
    );
  }

  const nowMins = now.getHours() * 60 + now.getMinutes();
  const clockMins = (c: string) => Number(c.slice(0, 2)) * 60 + Number(c.slice(3, 5));
  const plannedToday = db.schedule
    .filter((e) => e.date === t && e.status === 'planned' && !isMissed(e, now))
    .sort((a, b) => a.start.localeCompare(b.start));
  const planAction = (e: ScheduleEntry): Alternative => {
    const st = derivedStatus(e, now);
    const tp = topic(e.topicId);
    const because = [st === 'in_progress' ? `Planned for now (${formatClock(e.start)}).` : `You planned it for today at ${formatClock(e.start)}.`];
    return mk({
      kind: 'start_planned',
      key: `entry-${e.id}`,
      title: e.title,
      detail: tp?.position ? `Resume at ${tp.position}` : `${e.durationMinutes} minute focus session`,
      reason: because[0],
      because,
      cta: { label: 'Start focusing', to: focusLink({ workspaceId: e.workspaceId, topicId: e.topicId, taskId: e.taskId, entry: e.id }) },
      topicId: e.topicId ?? undefined,
      taskId: e.taskId ?? undefined,
      workspaceId: e.workspaceId ?? undefined,
    });
  };

  const candidates: Candidate[] = [];
  const add = (score: number, action: Alternative) => {
    if (!skip.has(action.key)) candidates.push({ score, action });
  };

  // Blocks the person planned for today. Committed time is honoured: one that is running or close wins outright.
  for (const e of plannedToday) {
    if (skip.has(`entry-${e.id}`)) continue;
    const startsIn = clockMins(e.start) - nowMins;
    const action = planAction(e);
    if (startsIn <= 90) {
      const rest = plannedToday.filter((x) => x.id !== e.id).slice(0, 1).map(planAction);
      return done(action, rest);
    }
    add(40 + importanceBonus(e.importance), action);
  }

  const free = freeMinutesToday(db, now);
  const archived = new Set(db.workspaces.filter((w) => w.archived).map((w) => w.id));
  const deadlineIn = (workspaceId: ID | null): { title: string; days: number } | null => {
    if (!workspaceId) return null;
    const w = db.workspaces.find((x) => x.id === workspaceId);
    const dates: Array<{ title: string; date: LocalDate }> = [];
    if (w?.deadline && w.deadline >= t) dates.push({ title: w.title, date: w.deadline });
    for (const d of db.deadlines) if (d.workspaceId === workspaceId && !d.done && d.dueDate >= t) dates.push({ title: d.title, date: d.dueDate });
    const nearest = dates.sort((a, b) => a.date.localeCompare(b.date))[0];
    return nearest ? { title: nearest.title, days: diffDays(nearest.date, t) } : null;
  };

  // Interrupted work: a saved place with a next step.
  const cp = latestCheckpoint(db);
  if (cp && topic(cp.topicId)?.status !== 'completed' && taskIsOpen(db, cp.taskId)) {
    const days = Math.max(0, diffDays(t, toLocalDate(new Date(cp.sessionDate))));
    const hours = (now.getTime() - Date.parse(cp.sessionDate)) / 3_600_000;
    const because = [hours >= 0 && hours <= 6 ? `You stopped here a little while ago${cp.nextAction ? ' and saved what to do next' : ''}.` : `You stopped here ${formatRelativeDay(toLocalDate(new Date(cp.sessionDate)), now).toLowerCase()}${cp.nextAction ? ' and saved what to do next' : ''}.`];
    add(30 + (cp.nextAction ? 10 : 0) + (hours >= 0 && hours <= 6 ? 35 : days <= 1 ? 10 : days <= 3 ? 6 : days <= 7 ? 3 : 0), mk({
      kind: 'continue_checkpoint',
      key: `cp-${cp.id}`,
      title: placeTitle(db, cp),
      detail: cp.nextAction || (cp.position ? `Resume at ${cp.position}` : 'Pick up where you stopped.'),
      reason: because[0],
      because,
      cta: { label: 'Pick up where you left off', to: resumeLink(cp) },
      topicId: cp.topicId ?? undefined,
      taskId: cp.taskId ?? undefined,
      workspaceId: cp.workspaceId ?? undefined,
    }));
  }

  // Tasks, scored on what the person told us.
  for (const x of db.tasks) {
    if (x.status !== 'open' || (x.workspaceId && archived.has(x.workspaceId))) continue;
    const because: string[] = [];
    let score = 0;
    let note: string | undefined;
    if (x.dueDate) {
      const d = diffDays(x.dueDate, t);
      if (d < 0) { score += 60 + Math.min(20, -d * 2); because.push(formatDue(x.dueDate, now) + '.'); }
      else if (d === 0) { score += 55; because.push('Due today.'); }
      else if (d === 1) { score += 45; because.push('Due tomorrow.'); }
      else if (d <= 3) { score += 35; because.push(`Due in ${d} days.`); }
      else if (d <= 7) { score += 20; because.push(`Due in ${d} days.`); }
      else score += 8;
    }
    if (x.priorityDate === t) { score += 50; because.push('You chose it as a priority today.'); }
    if (x.importance === 'high') { score += 15; because.push('Marked high importance.'); }
    else if (x.importance === 'medium') score += 6;
    const dl = deadlineIn(x.workspaceId);
    if (dl && dl.days <= 7) { score += 15; because.push(`${dl.title} is ${dl.days === 0 ? 'today' : `${dl.days} day${dl.days === 1 ? '' : 's'} away`}.`); }
    if (free !== null) {
      if (x.estimateMinutes <= free) { score += 8; because.push(`About ${x.estimateMinutes} minutes, and you have ${free} free today.`); }
      else if (!(x.dueDate && x.dueDate <= t)) { score -= 10; note = `About ${x.estimateMinutes} minutes, which is more than the ${free} you have free today.`; }
    }
    const age = Math.max(0, diffDays(t, toLocalDate(new Date(x.createdAt))));
    if (age >= 14) { score += Math.min(8, Math.floor(age / 7)); because.push(`It has waited ${age} days.`); }
    // Only things the person has a reason to do now compete: a date, a priority, or high importance.
    if (!(x.dueDate || x.priorityDate === t || x.importance === 'high')) { score -= 15; }
    if (!because.length) because.push(x.dueDate ? 'It has a due date.' : 'It is open and nothing more urgent is waiting.');
    add(score, mk({
      kind: x.priorityDate === t ? 'start_priority' : 'start_task',
      key: `task-${x.id}`,
      title: x.title,
      detail: x.description || (x.dueDate ? formatDue(x.dueDate, now) : `About ${x.estimateMinutes} minutes`),
      reason: because[0],
      because,
      note,
      cta: { label: 'Start focusing', to: focusLink({ workspaceId: x.workspaceId, topicId: x.topicId, taskId: x.id }) },
      taskId: x.id,
      topicId: x.topicId ?? undefined,
      workspaceId: x.workspaceId ?? undefined,
    }));
  }

  // Choices that need a decision soon.
  for (const th of db.thoughts) {
    if (th.status !== 'inbox' || th.category !== 'choice' || !th.decideBy) continue;
    const d = diffDays(th.decideBy, t);
    if (d > 2) continue;
    const because = [d < 0 ? `You wanted to decide this ${-d} day${d === -1 ? '' : 's'} ago.` : d === 0 ? 'You wanted to decide this today.' : `You wanted to decide this by ${formatRelativeDay(th.decideBy, now).toLowerCase()}.`, 'Open choices keep taking up attention until they are settled.'];
    add(d <= 0 ? 58 : d === 1 ? 48 : 38, mk({
      kind: 'decide_choice',
      key: `choice-${th.id}`,
      title: th.title,
      detail: 'Decide now, or choose a new day to decide by.',
      reason: because[0],
      because,
      cta: { label: 'Decide', to: `/thoughts?sort=${th.id}` },
      thoughtId: th.id,
      workspaceId: th.workspaceId ?? undefined,
    }));
  }

  // Learning topics.
  for (const tp of topicQueue(db)) {
    const unlocks = db.topics.filter((o) => o.prerequisiteIds.includes(tp.id) && o.status !== 'completed').length;
    const dl = deadlineIn(tp.workspaceId);
    if (tp.status === 'needs_review') {
      const because = ['You marked this as not fully clear yet.'];
      let score = 25;
      if (unlocks) { score += 6; because.push(`${unlocks} other topic${unlocks === 1 ? '' : 's'} wait${unlocks === 1 ? 's' : ''} for it.`); }
      if (dl && dl.days <= 14) { score += 10; because.push(`${dl.title} is ${dl.days} days away.`); }
      add(score, mk({ kind: 'review_topic', key: `topic-${tp.id}`, title: `Review ${tp.title}`, detail: 'Go over what is still unclear.', reason: because[0], because, cta: { label: 'Start review', to: sessionLink(tp.id, { label: 'Review' }) }, topicId: tp.id, workspaceId: tp.workspaceId }));
    } else if (tp.status === 'in_progress' || prerequisitesMet(tp, db.topics)) {
      const because = [tp.status === 'in_progress' ? 'It is already in progress.' : 'It is next in order and what it needs is done.'];
      let score = tp.status === 'in_progress' ? 18 : 10;
      if (unlocks) { score += 6; because.push(`${unlocks} other topic${unlocks === 1 ? '' : 's'} wait${unlocks === 1 ? 's' : ''} for it.`); }
      if (dl && dl.days <= 14) { score += 10; because.push(`${dl.title} is ${dl.days} days away.`); }
      add(score, mk({ kind: 'start_topic', key: `topic-${tp.id}`, title: tp.title, detail: tp.position ? `Resume at ${tp.position}` : 'Start from the beginning.', reason: because[0], because, cta: { label: tp.status === 'in_progress' ? 'Pick up where you left off' : 'Start this topic', to: sessionLink(tp.id) }, topicId: tp.id, workspaceId: tp.workspaceId }));
    }
  }

  // Plans that slipped, or more due than there is time for.
  const missed = missedEntries(db.schedule, now).filter((e) => !e.workspaceId || !archived.has(e.workspaceId));
  const load = workload(db, now);
  if (missed.length >= 2 || load?.over) {
    const because: string[] = [];
    if (missed.length >= 2) because.push(`${missed.length} planned sessions did not happen.`);
    if (load?.over) because.push(load.message);
    because.push('A fresh plan is quicker than catching up one by one.');
    add(45 + Math.min(20, missed.length * 4) + (load?.over ? 15 : 0), mk({
      kind: 'catch_up',
      key: 'catch-up',
      title: 'Plans changed?',
      detail: 'Choose what still matters and what can wait.',
      reason: because[0],
      because,
      cta: { label: 'Open catch-up', to: '/catch-up' },
    }));
  }

  // The inbox, when it deserves a look.
  const review = reviewState(db, now);
  if (review.due && !review.decisionsDue) {
    add(22, mk({ kind: 'sort_inbox', key: 'sort-inbox', title: 'Sort what you have parked', detail: `${review.toSort} thought${review.toSort === 1 ? '' : 's'} waiting. Give each one an outcome.`, reason: review.reason, because: [review.reason, 'Sorting takes a few minutes and clears your head.'], cta: { label: 'Start sorting', to: '/thoughts?sort=1' } }));
  }

  if (!candidates.length) {
    const none = mk({
      kind: 'add_material',
      key: 'add',
      title: db.workspaces.length ? 'Nothing waiting for you' : 'What are you working on?',
      detail: db.workspaces.length ? 'Add a task when something comes up.' : 'Make a workspace or add a task to begin.',
      reason: db.workspaces.length ? 'Everything with a date, a priority or high importance is done.' : 'There is nothing to continue yet.',
      because: [db.workspaces.length ? 'Everything with a date, a priority or high importance is done.' : 'There is nothing to continue yet.'],
      cta: { label: db.workspaces.length ? 'Open workspaces' : 'Make a workspace', to: '/workspaces' },
    });
    // A task the person set aside today is still better than "nothing", so offer the plainest open one.
    const rest = dueOrder(db.tasks.filter((x) => x.status === 'open' && !(x.workspaceId && archived.has(x.workspaceId)) && !skip.has(`task-${x.id}`)))[0];
    if (rest) {
      const because = [rest.dueDate ? 'It has the nearest due date.' : 'It is your oldest open task.'];
      return done(mk({ kind: 'start_task', key: `task-${rest.id}`, title: rest.title, detail: rest.dueDate ? formatDue(rest.dueDate, now) : `About ${rest.estimateMinutes} minutes`, reason: because[0], because, cta: { label: 'Start focusing', to: focusLink({ workspaceId: rest.workspaceId, topicId: rest.topicId, taskId: rest.id }) }, taskId: rest.id, workspaceId: rest.workspaceId ?? undefined }));
    }
    return done(none);
  }

  candidates.sort((a, b) => b.score - a.score || a.action.key.localeCompare(b.action.key));
  const [best, ...others] = candidates;
  // Alternatives must be different work, not the same item twice.
  const seen = new Set<string>([best.action.key]);
  const alternatives: Alternative[] = [];
  for (const c of others) {
    if (seen.has(c.action.key)) continue;
    seen.add(c.action.key);
    alternatives.push(c.action);
    if (alternatives.length === 2) break;
  }
  return done(best.action, alternatives);
}

function importanceBonus(i: ScheduleEntry['importance']): number {
  return i === 'high' ? 10 : i === 'medium' ? 4 : 0;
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
  /** Tasks marked done during the week. */
  tasksCompleted: number;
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
    tasksCompleted: db.tasks.filter((t) => t.status === 'done' && t.completedAt && inWeek(t.completedAt)).length,
    checkpoints: db.checkpoints.filter((c) => inWeek(c.sessionDate)).length,
    questionsRaised: db.checkpoints.filter((c) => inWeek(c.sessionDate) && c.unresolved.trim()).length,
  };
}

export interface Outcomes {
  /** Tasks finished that had a due date or were chosen as a priority. */
  commitmentsCompleted: number;
  decisionsResolved: number;
  /** Ideas whose first step was finished this week. */
  ideasExplored: number;
  /** Saved places picked up again by a later focus session. */
  workResumed: number;
  /** Times a catch-up plan was approved and put missed work back on the calendar. */
  plansRecovered: number;
  /** Thoughts given an outcome this week (task, first step, decision or set aside). */
  thoughtsSorted: number;
  /** Still waiting right now. */
  waiting: { toSort: number; oldestDays: number; decisionsOpen: number };
}

/**
 * What actually moved, from timestamps the app already stores. Time spent and things captured are
 * deliberately absent: they measure effort and input, not whether anything got resolved.
 */
export function weeklyOutcomes(db: Database, weekStart: LocalDate, now: Date = new Date()): Outcomes {
  const end = addDays(weekStart, 6);
  const inWeek = (iso: string | null | undefined) => {
    if (!iso) return false;
    const d = toLocalDate(new Date(iso));
    return d >= weekStart && d <= end;
  };
  const commitmentsCompleted = db.tasks.filter((x) => x.status === 'done' && inWeek(x.completedAt) && (x.dueDate || x.priorityDate)).length;
  const decisionsResolved = db.thoughts.filter((x) => x.outcome === 'decided' && inWeek(x.resolvedAt)).length;
  const ideasExplored = db.thoughts.filter((x) => {
    if (x.outcome !== 'explore' || !x.taskId) return false;
    const tk = db.tasks.find((k) => k.id === x.taskId);
    return !!tk && tk.status === 'done' && inWeek(tk.completedAt);
  }).length;
  const thoughtsSorted = db.thoughts.filter((x) => x.outcome && inWeek(x.resolvedAt)).length;

  // A saved place with a next step counts as resumed once, by the first later session on the same task or topic within 21 days.
  let workResumed = 0;
  for (const cp of db.checkpoints) {
    if (!(cp.nextAction.trim() || cp.position.trim()) || (!cp.taskId && !cp.topicId)) continue;
    const cpEnd = Date.parse(cp.sessionDate);
    const resumed = db.sessions
      .filter((x) => x.id !== cp.sessionId && Date.parse(x.startedAt) > cpEnd && Date.parse(x.startedAt) - cpEnd <= 21 * 86_400_000 && (cp.taskId ? x.taskId === cp.taskId : x.topicId === cp.topicId))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0];
    if (resumed && inWeek(resumed.startedAt)) workResumed++;
  }

  // One catch-up approval creates its entries together, so distinct creation minutes count approvals.
  const recovered = new Set(db.schedule.filter((e) => e.origin === 'catchup' && inWeek(e.createdAt)).map((e) => e.createdAt.slice(0, 16)));

  const review = reviewState(db, now);
  return {
    commitmentsCompleted,
    decisionsResolved,
    ideasExplored,
    workResumed,
    plansRecovered: recovered.size,
    thoughtsSorted,
    waiting: { toSort: review.toSort, oldestDays: review.oldestDays, decisionsOpen: db.thoughts.filter((x) => x.status === 'inbox' && x.category === 'choice').length },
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
    const nextTopic = topicQueue(db, w.id)[0];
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
