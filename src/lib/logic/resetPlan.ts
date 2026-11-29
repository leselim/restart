import type { Database, ID, LocalDate, ScheduleEntry, Task } from '../types';
import type { ResetCreated } from '../data/mutations';
import { freeMinutesToday, nextAction, type NextAction } from './insights';
import { suggestSlot, toEntry } from './schedule';
import { today } from '../dates';

export interface PlannedBlock {
  task: Task;
  date: LocalDate;
  start: string;
  minutes: number;
}

export interface ResetPlan {
  /** The one thing to do first, with reasons. */
  next: NextAction;
  /** Today's chosen tasks with proposed times. Nothing is saved until the person approves. */
  blocks: PlannedBlock[];
  /** Chosen tasks that no free time could be found for. */
  unplaced: Task[];
  neededMinutes: number;
  freeMinutes: number | null;
  /** Plain-language summary of whether today's choices fit the time available. */
  fit: string;
  canWait: Task[];
}

/**
 * Turn what a reset produced into a plan the person can approve: the one thing to start with, today's
 * choices placed into real free time, and what can safely wait. Pure and deterministic.
 */
export function buildResetPlan(db: Database, created: ResetCreated, now: Date = new Date()): ResetPlan {
  const t = today(now);
  const ids = new Set(created.focusTasks.map((x) => x.id));
  const focus = db.tasks.filter((x) => ids.has(x.id) && x.status === 'open');
  const free = freeMinutesToday(db, now);
  const proposed: ScheduleEntry[] = [];
  const blocks: PlannedBlock[] = [];
  const unplaced: Task[] = [];
  for (const task of focus) {
    const minutes = Math.min(task.estimateMinutes, 120);
    const slot = db.preferences.availability.length ? suggestSlot([...db.schedule, ...proposed], db.preferences.availability, minutes, t, 7, now) : null;
    if (!slot) {
      unplaced.push(task);
      continue;
    }
    blocks.push({ task, date: slot.date, start: slot.start, minutes });
    proposed.push(toEntry({ ...slot, title: task.title, workspaceId: task.workspaceId, topicId: null, taskId: task.id, importance: task.importance }, 'auto', now));
  }
  const needed = focus.reduce((sum, x) => sum + x.estimateMinutes, 0);
  const todayBlocks = blocks.filter((b) => b.date === t).length;
  let fit: string;
  if (!focus.length) fit = 'You did not choose anything for today. That is fine. Pick one from your tasks when you are ready.';
  else if (free === null) fit = 'Set the times you can focus in Settings and RESTART will fit these into your day.';
  else if (todayBlocks === focus.length) fit = `All ${focus.length === 1 ? 'of it fits' : `${focus.length} fit`} in the ${free} minutes you have free today.`;
  else if (todayBlocks > 0) fit = `${todayBlocks} of ${focus.length} fit today. The rest are placed on the next free day, so nothing is squeezed in.`;
  else fit = 'Nothing fits in the time left today, so these are placed on the next free day.';
  return {
    next: nextAction(db, now),
    blocks,
    unplaced,
    neededMinutes: needed,
    freeMinutes: free,
    fit,
    canWait: db.tasks.filter((x) => created.otherTasks.some((o) => o.id === x.id) && x.status === 'open'),
  };
}

/** The schedule entries for the blocks the person approved. */
export function entriesForBlocks(blocks: PlannedBlock[], now: Date = new Date()): ScheduleEntry[] {
  return blocks.map((b) => toEntry({ date: b.date, start: b.start, durationMinutes: b.minutes, title: b.task.title, workspaceId: b.task.workspaceId, topicId: null, taskId: b.task.id, importance: b.task.importance }, 'auto', now));
}

export type { ID };
