// Runtime validation for everything that crosses the storage boundary (localStorage, imports).
// Each record is validated individually so one malformed record never takes the whole workspace down.
import { z } from 'zod';
import type { Database, Preferences } from '../types';
import { isValidClock, isValidLocalDate } from '../dates';

export const SCHEMA_VERSION = 1;

const id = z.string().min(1);
const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid timestamp');
const localDate = z.string().refine(isValidLocalDate, 'Invalid date');
const clock = z.string().refine(isValidClock, 'Invalid time');
const text = z.string().catch('');
const tint = z.enum(['sky', 'lavender', 'mint', 'butter', 'rose']).catch('sky');
const importance = z.enum(['high', 'medium', 'low']).catch('medium');
const understanding = z.enum(['unrated', 'shaky', 'partial', 'solid']).catch('unrated');
const sample = z.boolean().optional();

export const availabilitySchema = z.object({
  id,
  weekday: z.number().int().min(0).max(6),
  start: clock,
  end: clock,
});

export const preferencesSchema = z.object({
  displayName: text,
  studying: text,
  goals: z.array(z.string()).catch([]),
  availability: z.array(availabilitySchema).catch([]),
  sessionMinutes: z.number().int().min(10).max(240).catch(45),
  focusTimerMinutes: z.number().int().min(0).max(180).catch(25),
  weekStartsOn: z.union([z.literal(0), z.literal(1)]).catch(1),
  reduceMotion: z.enum(['system', 'reduce']).catch('system'),
  onboarded: z.boolean().catch(false),
});

export const courseSchema = z.object({
  id,
  title: z.string().min(1),
  code: text,
  description: text,
  tint,
  archived: z.boolean().catch(false),
  order: z.number().catch(0),
  createdAt: iso,
  updatedAt: iso,
  sample,
});

export const moduleSchema = z.object({ id, courseId: id, title: z.string().min(1), order: z.number().catch(0), sample });

const resourceSchema = z.object({ id, label: text, url: text });

export const topicSchema = z.object({
  id,
  courseId: id,
  moduleId: id,
  title: z.string().min(1),
  status: z.enum(['not_started', 'in_progress', 'needs_review', 'completed']).catch('not_started'),
  understanding,
  position: text,
  notes: text,
  explanation: text,
  resources: z.array(resourceSchema).catch([]),
  prerequisiteIds: z.array(z.string()).catch([]),
  estimateMinutes: z.number().int().min(5).max(600).catch(45),
  order: z.number().catch(0),
  completedAt: iso.nullable().catch(null),
  createdAt: iso,
  updatedAt: iso,
  sample,
});

export const checkpointSchema = z.object({
  id,
  courseId: id,
  topicId: id,
  sessionId: z.string().nullable().catch(null),
  position: text,
  covered: text,
  understood: text,
  confusing: text,
  nextAction: text,
  understanding,
  resourceUrl: text,
  sessionDate: iso,
  durationMinutes: z.number().min(0).catch(0),
  resolved: z.boolean().catch(false),
  createdAt: iso,
  updatedAt: iso,
  sample,
});

const conceptSchema = z.object({ id, label: z.string(), level: z.enum(['understood', 'partial', 'needs_work']).catch('partial') });

export const sessionSchema = z.object({
  id,
  courseId: id,
  topicId: id,
  task: text,
  objective: text,
  startedAt: iso,
  endedAt: iso,
  activeMinutes: z.number().min(0).catch(0),
  notes: text,
  concepts: z.array(conceptSchema).catch([]),
  scheduleEntryId: z.string().nullable().catch(null),
  checkpointId: z.string().nullable().catch(null),
  sample,
});

const draftSchema = z.object({ covered: text, understood: text, confusing: text, position: text, nextAction: text });

export const activeSessionSchema = z.object({
  id,
  courseId: id,
  topicId: id,
  task: text,
  objective: text,
  startedAt: iso,
  pausedAt: iso.nullable().catch(null),
  pausedMs: z.number().min(0).catch(0),
  timerMinutes: z.number().int().min(1).max(240).nullable().catch(null),
  notes: text,
  concepts: z.array(conceptSchema).catch([]),
  scheduleEntryId: z.string().nullable().catch(null),
  phase: z.enum(['active', 'wrapping']).catch('active'),
  endedAt: iso.nullable().catch(null),
  draft: draftSchema.catch({ covered: '', understood: '', confusing: '', position: '', nextAction: '' }),
  updatedAt: iso,
});

export const taskSchema = z.object({
  id,
  title: z.string().min(1),
  description: text,
  kind: z.enum(['study', 'personal']).catch('study'),
  courseId: z.string().nullable().catch(null),
  topicId: z.string().nullable().catch(null),
  importance,
  estimateMinutes: z.number().int().min(5).max(600).catch(30),
  dueDate: localDate.nullable().catch(null),
  status: z.enum(['open', 'done', 'archived']).catch('open'),
  createdAt: iso,
  completedAt: iso.nullable().catch(null),
  sourceThoughtId: z.string().nullable().catch(null),
  sample,
});

export const thoughtSchema = z.object({
  id,
  title: z.string().min(1),
  description: text,
  category: z.enum(['personal', 'study', 'idea']).catch('personal'),
  dueDate: localDate.nullable().catch(null),
  status: z.enum(['inbox', 'scheduled', 'done', 'archived']).catch('inbox'),
  createdAt: iso,
  capturedInSessionId: z.string().nullable().catch(null),
  taskId: z.string().nullable().catch(null),
  sample,
});

export const scheduleSchema = z.object({
  id,
  date: localDate,
  start: clock,
  durationMinutes: z.number().int().min(5).max(600),
  title: z.string().min(1),
  courseId: z.string().nullable().catch(null),
  topicId: z.string().nullable().catch(null),
  taskId: z.string().nullable().catch(null),
  importance,
  status: z.enum(['planned', 'completed', 'skipped', 'deferred', 'rescheduled']).catch('planned'),
  sessionId: z.string().nullable().catch(null),
  origin: z.enum(['manual', 'auto', 'catchup']).catch('manual'),
  replacedById: z.string().nullable().catch(null),
  createdAt: iso,
  sample,
});

export const deadlineSchema = z.object({
  id,
  title: z.string().min(1),
  courseId: z.string().nullable().catch(null),
  dueDate: localDate,
  importance,
  done: z.boolean().catch(false),
  createdAt: iso,
  sample,
});

export const reflectionSchema = z.object({
  id,
  weekStart: localDate,
  wentWell: text,
  gotInTheWay: text,
  nextWeek: text,
  createdAt: iso,
  updatedAt: iso,
  sample,
});

export function defaultPreferences(): Preferences {
  return {
    displayName: '',
    studying: '',
    goals: [],
    availability: [],
    sessionMinutes: 45,
    focusTimerMinutes: 25,
    weekStartsOn: 1,
    reduceMotion: 'system',
    onboarded: false,
  };
}

export function emptyDatabase(now: Date = new Date()): Database {
  return {
    version: SCHEMA_VERSION,
    preferences: defaultPreferences(),
    courses: [],
    modules: [],
    topics: [],
    checkpoints: [],
    sessions: [],
    activeSession: null,
    tasks: [],
    thoughts: [],
    schedule: [],
    deadlines: [],
    reflections: [],
    meta: { createdAt: now.toISOString(), sampleLoaded: false, lastOpenedAt: null },
  };
}

export interface ParseResult {
  db: Database;
  dropped: number;
  problems: string[];
}

function parseList<S extends z.ZodTypeAny>(raw: unknown, schema: S, label: string, problems: string[]): { items: z.output<S>[]; dropped: number } {
  type T = z.output<S>;
  if (!Array.isArray(raw)) {
    if (raw !== undefined) problems.push(`${label}: expected a list`);
    return { items: [], dropped: 0 };
  }
  const items: T[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const entry of raw) {
    const r = schema.safeParse(entry);
    if (!r.success) {
      dropped++;
      continue;
    }
    const recId = (r.data as { id?: string }).id;
    if (recId && seen.has(recId)) {
      dropped++; // duplicate id — keep the first
      continue;
    }
    if (recId) seen.add(recId);
    items.push(r.data);
  }
  if (dropped) problems.push(`${label}: skipped ${dropped} unreadable record${dropped === 1 ? '' : 's'}`);
  return { items, dropped };
}

/**
 * Turn unknown JSON (from storage or an import file) into a valid Database.
 * Handles older versions, missing collections and broken records, and removes dangling references.
 */
export function parseDatabase(raw: unknown, now: Date = new Date()): ParseResult {
  const base = emptyDatabase(now);
  const problems: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { db: base, dropped: 0, problems: ['No readable workspace data'] };
  }
  const input = migrate(raw as Record<string, unknown>, problems);
  let dropped = 0;
  const list = <S extends z.ZodTypeAny>(key: string, schema: S): z.output<S>[] => {
    const r = parseList(input[key], schema, key, problems);
    dropped += r.dropped;
    return r.items;
  };

  const prefs = preferencesSchema.safeParse(input.preferences ?? {});
  const db: Database = {
    version: SCHEMA_VERSION,
    preferences: prefs.success ? prefs.data : base.preferences,
    courses: list('courses', courseSchema),
    modules: list('modules', moduleSchema),
    topics: list('topics', topicSchema),
    checkpoints: list('checkpoints', checkpointSchema),
    sessions: list('sessions', sessionSchema),
    activeSession: null,
    tasks: list('tasks', taskSchema),
    thoughts: list('thoughts', thoughtSchema),
    schedule: list('schedule', scheduleSchema),
    deadlines: list('deadlines', deadlineSchema),
    reflections: list('reflections', reflectionSchema),
    meta: {
      createdAt: typeof (input.meta as { createdAt?: unknown })?.createdAt === 'string' ? (input.meta as { createdAt: string }).createdAt : base.meta.createdAt,
      sampleLoaded: Boolean((input.meta as { sampleLoaded?: unknown })?.sampleLoaded),
      lastOpenedAt: null,
    },
  };
  if (!prefs.success) problems.push('preferences: reset to defaults');

  if (input.activeSession) {
    const a = activeSessionSchema.safeParse(input.activeSession);
    if (a.success) db.activeSession = a.data;
    else problems.push('activeSession: could not be recovered');
  }

  // Referential integrity: drop children whose parents no longer exist.
  const courseIds = new Set(db.courses.map((c) => c.id));
  db.modules = db.modules.filter((m) => courseIds.has(m.courseId));
  const moduleIds = new Set(db.modules.map((m) => m.id));
  db.topics = db.topics.filter((t) => courseIds.has(t.courseId) && moduleIds.has(t.moduleId));
  const topicIds = new Set(db.topics.map((t) => t.id));
  db.topics.forEach((t) => (t.prerequisiteIds = t.prerequisiteIds.filter((p) => topicIds.has(p) && p !== t.id)));
  db.checkpoints = db.checkpoints.filter((c) => topicIds.has(c.topicId));
  db.sessions = db.sessions.filter((s) => topicIds.has(s.topicId));
  if (db.activeSession && !topicIds.has(db.activeSession.topicId)) {
    db.activeSession = null;
    problems.push('activeSession: its topic no longer exists');
  }
  db.schedule.forEach((e) => {
    if (e.courseId && !courseIds.has(e.courseId)) e.courseId = null;
    if (e.topicId && !topicIds.has(e.topicId)) e.topicId = null;
  });
  db.tasks.forEach((t) => {
    if (t.courseId && !courseIds.has(t.courseId)) t.courseId = null;
    if (t.topicId && !topicIds.has(t.topicId)) t.topicId = null;
  });
  db.deadlines.forEach((d) => {
    if (d.courseId && !courseIds.has(d.courseId)) d.courseId = null;
  });

  return { db, dropped, problems };
}

/** Bring older payloads up to the current shape. Version 0 = pre-versioned drafts. */
function migrate(raw: Record<string, unknown>, problems: string[]): Record<string, unknown> {
  const version = typeof raw.version === 'number' ? raw.version : 0;
  if (version > SCHEMA_VERSION) {
    problems.push(`Data was saved by a newer version of RESTART (v${version}); reading what is compatible`);
  }
  if (version === 0) {
    // v0 stored the active session under "currentSession" and thoughts under "parkingLot".
    return {
      ...raw,
      activeSession: raw.activeSession ?? raw.currentSession ?? null,
      thoughts: raw.thoughts ?? raw.parkingLot ?? [],
    };
  }
  return raw;
}
