// Session timing is calculated from timestamps, never by counting interval ticks,
// so it stays correct when the tab sleeps, the laptop closes or the page is refreshed.
import type { ActiveSession } from '../types';

/** Gap after which a running session is considered unattended on return. */
export const UNATTENDED_AFTER_MS = 20 * 60_000;

export function elapsedMs(s: Pick<ActiveSession, 'startedAt' | 'pausedAt' | 'pausedMs' | 'endedAt'>, now: Date = new Date()): number {
  const start = Date.parse(s.startedAt);
  const ref = s.endedAt ? Date.parse(s.endedAt) : s.pausedAt ? Date.parse(s.pausedAt) : now.getTime();
  return Math.max(0, ref - start - s.pausedMs);
}

export function isPaused(s: ActiveSession): boolean {
  return s.pausedAt !== null;
}

export function pauseSession(s: ActiveSession, now: Date = new Date()): ActiveSession {
  if (s.pausedAt || s.endedAt) return s;
  return { ...s, pausedAt: now.toISOString(), updatedAt: now.toISOString() };
}

export function resumeSession(s: ActiveSession, now: Date = new Date()): ActiveSession {
  if (!s.pausedAt) return s;
  const pausedFor = Math.max(0, now.getTime() - Date.parse(s.pausedAt));
  return { ...s, pausedAt: null, pausedMs: s.pausedMs + pausedFor, updatedAt: now.toISOString() };
}

/** Freeze the clock when the learner moves on to the checkpoint form. */
export function endSession(s: ActiveSession, now: Date = new Date()): ActiveSession {
  const resumed = resumeSession(s, now);
  return { ...resumed, endedAt: resumed.endedAt ?? now.toISOString(), phase: 'wrapping', updatedAt: now.toISOString() };
}

/** Go back from the checkpoint form to studying; the time spent on the form counts as paused. */
export function reopenSession(s: ActiveSession, now: Date = new Date()): ActiveSession {
  if (!s.endedAt) return { ...s, phase: 'active' };
  const gap = Math.max(0, now.getTime() - Date.parse(s.endedAt));
  return { ...s, endedAt: null, pausedMs: s.pausedMs + gap, phase: 'active', updatedAt: now.toISOString() };
}

export function touch(s: ActiveSession, now: Date = new Date()): ActiveSession {
  return { ...s, updatedAt: now.toISOString() };
}

/** A session left running with no activity for a long time — probably the learner walked away. */
export function isUnattended(s: ActiveSession, now: Date = new Date()): boolean {
  if (s.pausedAt || s.endedAt) return false;
  return now.getTime() - Date.parse(s.updatedAt) > UNATTENDED_AFTER_MS;
}

/** Treat everything after the last recorded activity as paused time. */
export function trimToLastActivity(s: ActiveSession): ActiveSession {
  if (s.pausedAt || s.endedAt) return s;
  return { ...s, pausedAt: s.updatedAt };
}

export interface TimerState {
  totalMs: number;
  remainingMs: number;
  overtimeMs: number;
  progress: number; // 0..1
  done: boolean;
}

export function timerState(s: ActiveSession, now: Date = new Date()): TimerState | null {
  if (!s.timerMinutes) return null;
  const totalMs = s.timerMinutes * 60_000;
  const el = elapsedMs(s, now);
  return {
    totalMs,
    remainingMs: Math.max(0, totalMs - el),
    overtimeMs: Math.max(0, el - totalMs),
    progress: Math.min(1, el / totalMs),
    done: el >= totalMs,
  };
}

export function activeMinutes(s: ActiveSession, now: Date = new Date()): number {
  return Math.round(elapsedMs(s, now) / 60_000);
}
