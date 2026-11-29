import type { Database, ID, LocalDate, Thought } from '../types';
import { addDays, today } from '../dates';

// Deterministic help for turning parked thoughts into outcomes. No AI: simple rules the person can read.

const dayDiff = (a: LocalDate, b: LocalDate) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86_400_000);

/** Thoughts waiting for a decision from the person: in the inbox and not parked until a later day. */
export function thoughtsToSort(db: Database, now: Date = new Date()): Thought[] {
  const t = today(now);
  return db.thoughts
    .filter((x) => x.status === 'inbox' && isWaiting(x, t))
    .sort((a, b) => urgency(a, t) - urgency(b, t) || a.createdAt.localeCompare(b.createdAt));
}

/** A choice with a decide-by day comes back two days early, so there is time to decide. */
const DECIDE_LEAD_DAYS = 2;

function isWaiting(x: Thought, t: LocalDate): boolean {
  if (!x.reviewOn || x.reviewOn <= t) return true;
  return !!x.decideBy && x.decideBy <= addDays(t, DECIDE_LEAD_DAYS);
}

/** Parked on purpose until a later day. */
export function parkedThoughts(db: Database, now: Date = new Date()): Thought[] {
  const t = today(now);
  return db.thoughts.filter((x) => x.status === 'inbox' && !isWaiting(x, t)).sort((a, b) => (a.reviewOn ?? '').localeCompare(b.reviewOn ?? ''));
}

/** Lower sorts first: things with a date, then choices, then the rest, oldest first. */
function urgency(x: Thought, t: LocalDate): number {
  const d = x.decideBy ?? x.dueDate;
  if (d) return Math.max(-5, dayDiff(d, t)) - 100;
  return x.category === 'choice' ? 0 : 1;
}

export function ageInDays(x: Thought, now: Date = new Date()): number {
  return Math.max(0, dayDiff(today(now), x.createdAt.slice(0, 10)));
}

export interface ReviewState {
  toSort: number;
  oldestDays: number;
  decisionsDue: number;
  ideasWithoutStep: number;
  /** True when the inbox deserves a look today. */
  due: boolean;
  /** A short, honest reason, shown on Today. */
  reason: string;
}

/**
 * When does the inbox deserve a look? When it is getting long, when something has waited a week,
 * or when a decision is close. Otherwise Today stays quiet.
 */
export function reviewState(db: Database, now: Date = new Date()): ReviewState {
  const t = today(now);
  const list = thoughtsToSort(db, now);
  const oldestDays = list.reduce((m, x) => Math.max(m, ageInDays(x, now)), 0);
  const decisionsDue = db.thoughts.filter((x) => x.status === 'inbox' && x.category === 'choice' && x.decideBy && x.decideBy <= addDays(t, 2)).length;
  const ideasWithoutStep = list.filter((x) => x.category === 'idea').length;
  let reason = '';
  if (decisionsDue) reason = decisionsDue === 1 ? 'A decision is due soon.' : `${decisionsDue} decisions are due soon.`;
  else if (list.length >= 5) reason = `${list.length} thoughts are waiting to be sorted.`;
  else if (oldestDays >= 7) reason = `One thought has waited ${oldestDays} days.`;
  return { toSort: list.length, oldestDays, decisionsDue, ideasWithoutStep, due: reason !== '', reason };
}

export type SuggestedOutcome = 'task' | 'explore' | 'decide' | 'later' | 'release';

export interface SortSuggestion {
  outcome: SuggestedOutcome;
  /** Why this is suggested. Always shown, always overridable. */
  why: string;
}

/** A starting point for the person to accept or change. */
export function suggestOutcome(x: Thought, now: Date = new Date()): SortSuggestion {
  const age = ageInDays(x, now);
  const t = today(now);
  if (x.category === 'choice') {
    if (x.decideBy && x.decideBy <= t) return { outcome: 'decide', why: 'The day you wanted to decide by has arrived.' };
    return { outcome: 'decide', why: 'A choice is settled by deciding, or by picking a day to decide by.' };
  }
  if (x.category === 'idea') {
    if (age >= 14) return { outcome: 'later', why: `This has waited ${age} days. Give it a first step, move it to a later date, or let it go.` };
    return { outcome: 'explore', why: 'An idea needs one small first step, not a plan.' };
  }
  if (x.dueDate) return { outcome: 'task', why: 'It has a date, so it belongs on your task list.' };
  if (age >= 21) return { outcome: 'release', why: `It has been here ${age} days. If it still matters, make it a task. Otherwise release it.` };
  return { outcome: 'task', why: 'It sounds like a job to do. Make it a task or pick a day to look at it again.' };
}

const STOP = new Set(['the', 'a', 'an', 'and', 'for', 'to', 'of', 'my', 'new', 'with', 'on', 'in', 'about']);
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));

/** The workspace this most likely belongs to: where it was captured, or a shared word with its title. */
export function suggestWorkspace(db: Database, x: Thought): { workspaceId: ID; why: string } | null {
  if (x.workspaceId) return null;
  const session = x.capturedInSessionId ? db.sessions.find((s) => s.id === x.capturedInSessionId) : undefined;
  if (session?.workspaceId) {
    const w = db.workspaces.find((c) => c.id === session.workspaceId && !c.archived);
    if (w) return { workspaceId: w.id, why: `Captured while you were focusing on ${w.title}.` };
  }
  const tw = new Set(words(`${x.title} ${x.description}`));
  let best: { id: ID; title: string; score: number } | null = null;
  for (const w of db.workspaces) {
    if (w.archived) continue;
    const score = words(w.title).filter((word) => tw.has(word)).length;
    if (score > (best?.score ?? 0)) best = { id: w.id, title: w.title, score };
  }
  return best ? { workspaceId: best.id, why: `It mentions the same words as ${best.title}.` } : null;
}
