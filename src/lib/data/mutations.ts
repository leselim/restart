// Pure state transitions. Each takes the current database and returns a new one.
// Keeping them free of React and storage makes them easy to test and reuse.
import type {
  ActiveSession,
  Checkpoint,
  ConceptMark,
  Course,
  Database,
  Deadline,
  ID,
  Module,
  Preferences,
  Reflection,
  ScheduleEntry,
  StudySession,
  Task,
  Thought,
  Topic,
  TopicStatus,
  Understanding,
} from '../types';
import { uid } from '../id';
import { activeMinutes, endSession } from '../logic/session';
import { toLocalDate } from '../dates';

const stamp = (now: Date) => now.toISOString();

// ---------- Courses ----------

export interface CourseInput {
  title: string;
  code: string;
  description: string;
  tint: Course['tint'];
}

export function createCourse(db: Database, input: CourseInput, now = new Date()): { db: Database; course: Course; module: Module } {
  const course: Course = {
    id: uid('co'),
    ...input,
    title: input.title.trim(),
    code: (input.code.trim() || deriveCode(input.title)).toUpperCase().slice(0, 4),
    archived: false,
    order: Math.max(-1, ...db.courses.map((c) => c.order)) + 1,
    createdAt: stamp(now),
    updatedAt: stamp(now),
  };
  const module: Module = { id: uid('mo'), courseId: course.id, title: 'General', order: 0 };
  return { db: { ...db, courses: [...db.courses, course], modules: [...db.modules, module] }, course, module };
}

export function deriveCode(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'NEW';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

export function updateCourse(db: Database, id: ID, patch: Partial<Omit<Course, 'id' | 'createdAt'>>, now = new Date()): Database {
  return { ...db, courses: db.courses.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: stamp(now) } : c)) };
}

export function deleteCourse(db: Database, id: ID): Database {
  const topicIds = new Set(db.topics.filter((t) => t.courseId === id).map((t) => t.id));
  return {
    ...db,
    courses: db.courses.filter((c) => c.id !== id),
    modules: db.modules.filter((m) => m.courseId !== id),
    topics: db.topics.filter((t) => t.courseId !== id).map((t) => ({ ...t, prerequisiteIds: t.prerequisiteIds.filter((p) => !topicIds.has(p)) })),
    checkpoints: db.checkpoints.filter((c) => c.courseId !== id),
    sessions: db.sessions.filter((s) => s.courseId !== id),
    activeSession: db.activeSession?.courseId === id ? null : db.activeSession,
    schedule: db.schedule.filter((e) => e.courseId !== id),
    tasks: db.tasks.map((t) => (t.courseId === id ? { ...t, courseId: null, topicId: null } : t)),
    deadlines: db.deadlines.map((d) => (d.courseId === id ? { ...d, courseId: null } : d)),
  };
}

// ---------- Modules ----------

export function addModule(db: Database, courseId: ID, title: string): { db: Database; module: Module } {
  const order = Math.max(-1, ...db.modules.filter((m) => m.courseId === courseId).map((m) => m.order)) + 1;
  const module: Module = { id: uid('mo'), courseId, title: title.trim(), order };
  return { db: { ...db, modules: [...db.modules, module] }, module };
}

export function renameModule(db: Database, id: ID, title: string): Database {
  return { ...db, modules: db.modules.map((m) => (m.id === id ? { ...m, title: title.trim() } : m)) };
}

/** Deleting a module moves its topics to another module in the same course rather than losing them. */
export function deleteModule(db: Database, id: ID): Database {
  const mod = db.modules.find((m) => m.id === id);
  if (!mod) return db;
  const siblings = db.modules.filter((m) => m.courseId === mod.courseId && m.id !== id).sort((a, b) => a.order - b.order);
  const target = siblings[0];
  if (!target) return db; // never delete the last module of a course
  const maxOrder = Math.max(-1, ...db.topics.filter((t) => t.moduleId === target.id).map((t) => t.order));
  let i = 0;
  return {
    ...db,
    modules: db.modules.filter((m) => m.id !== id),
    topics: db.topics.map((t) => (t.moduleId === id ? { ...t, moduleId: target.id, order: maxOrder + ++i } : t)),
  };
}

export function moveModule(db: Database, id: ID, direction: -1 | 1): Database {
  const mod = db.modules.find((m) => m.id === id);
  if (!mod) return db;
  const list = db.modules.filter((m) => m.courseId === mod.courseId).sort((a, b) => a.order - b.order);
  const idx = list.findIndex((m) => m.id === id);
  const swap = list[idx + direction];
  if (!swap) return db;
  return { ...db, modules: db.modules.map((m) => (m.id === mod.id ? { ...m, order: swap.order } : m.id === swap.id ? { ...m, order: mod.order } : m)) };
}

// ---------- Topics ----------

export interface TopicInput {
  title: string;
  moduleId: ID;
  position?: string;
  estimateMinutes?: number;
  status?: TopicStatus;
}

export function addTopic(db: Database, courseId: ID, input: TopicInput, now = new Date()): { db: Database; topic: Topic } {
  const order = Math.max(-1, ...db.topics.filter((t) => t.moduleId === input.moduleId).map((t) => t.order)) + 1;
  const status = input.status ?? (input.position?.trim() ? 'in_progress' : 'not_started');
  const topic: Topic = {
    id: uid('tp'),
    courseId,
    moduleId: input.moduleId,
    title: input.title.trim(),
    status,
    understanding: 'unrated',
    position: input.position?.trim() ?? '',
    notes: '',
    explanation: '',
    resources: [],
    prerequisiteIds: [],
    estimateMinutes: input.estimateMinutes ?? db.preferences.sessionMinutes ?? 45,
    order,
    completedAt: status === 'completed' ? stamp(now) : null,
    createdAt: stamp(now),
    updatedAt: stamp(now),
  };
  return { db: { ...db, topics: [...db.topics, topic] }, topic };
}

export function updateTopic(db: Database, id: ID, patch: Partial<Omit<Topic, 'id' | 'courseId' | 'createdAt'>>, now = new Date()): Database {
  return {
    ...db,
    topics: db.topics.map((t) => {
      if (t.id !== id) return t;
      const next = { ...t, ...patch, updatedAt: stamp(now) };
      if (patch.status && patch.status !== t.status) next.completedAt = patch.status === 'completed' ? stamp(now) : null;
      if (patch.prerequisiteIds) next.prerequisiteIds = patch.prerequisiteIds.filter((p) => p !== id && !createsCycle(db.topics, id, p));
      return next;
    }),
  };
}

/** Would making `prereq` a prerequisite of `topicId` create a loop? */
export function createsCycle(topics: Topic[], topicId: ID, prereq: ID): boolean {
  const stack = [prereq];
  const seen = new Set<ID>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === topicId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    stack.push(...(topics.find((t) => t.id === cur)?.prerequisiteIds ?? []));
  }
  return false;
}

export function deleteTopic(db: Database, id: ID): Database {
  return {
    ...db,
    topics: db.topics.filter((t) => t.id !== id).map((t) => ({ ...t, prerequisiteIds: t.prerequisiteIds.filter((p) => p !== id) })),
    checkpoints: db.checkpoints.filter((c) => c.topicId !== id),
    sessions: db.sessions.filter((s) => s.topicId !== id),
    activeSession: db.activeSession?.topicId === id ? null : db.activeSession,
    schedule: db.schedule.map((e) => (e.topicId === id ? { ...e, topicId: null } : e)),
    tasks: db.tasks.map((t) => (t.topicId === id ? { ...t, topicId: null } : t)),
  };
}

/** Move a topic up or down within its module, or into the neighbouring module at the edges. */
export function moveTopic(db: Database, id: ID, direction: -1 | 1): Database {
  const topic = db.topics.find((t) => t.id === id);
  if (!topic) return db;
  const siblings = db.topics.filter((t) => t.moduleId === topic.moduleId).sort((a, b) => a.order - b.order);
  const idx = siblings.findIndex((t) => t.id === id);
  const swap = siblings[idx + direction];
  if (swap) {
    return { ...db, topics: db.topics.map((t) => (t.id === topic.id ? { ...t, order: swap.order } : t.id === swap.id ? { ...t, order: topic.order } : t)) };
  }
  const modules = db.modules.filter((m) => m.courseId === topic.courseId).sort((a, b) => a.order - b.order);
  const mIdx = modules.findIndex((m) => m.id === topic.moduleId);
  const target = modules[mIdx + direction];
  if (!target) return db;
  const targetTopics = db.topics.filter((t) => t.moduleId === target.id);
  const order = direction === 1 ? Math.min(1, ...targetTopics.map((t) => t.order)) - 1 : Math.max(-1, ...targetTopics.map((t) => t.order)) + 1;
  return { ...db, topics: db.topics.map((t) => (t.id === id ? { ...t, moduleId: target.id, order } : t)) };
}

// ---------- Sessions ----------

export interface StartSessionInput {
  courseId: ID;
  topicId: ID;
  task: string;
  objective: string;
  timerMinutes: number | null;
  scheduleEntryId: ID | null;
}

export function startSession(db: Database, input: StartSessionInput, now = new Date()): Database {
  if (db.activeSession) return db; // one session at a time; the UI offers to resume instead
  const topic = db.topics.find((t) => t.id === input.topicId);
  const active: ActiveSession = {
    id: uid('se'),
    ...input,
    startedAt: stamp(now),
    pausedAt: null,
    pausedMs: 0,
    notes: '',
    concepts: [],
    phase: 'active',
    endedAt: null,
    draft: { covered: '', understood: '', confusing: '', position: topic?.position ?? '', nextAction: '' },
    updatedAt: stamp(now),
  };
  const topics = topic && topic.status === 'not_started' ? db.topics.map((t) => (t.id === topic.id ? { ...t, status: 'in_progress' as const, updatedAt: stamp(now) } : t)) : db.topics;
  return { ...db, topics, activeSession: active };
}

export function updateActiveSession(db: Database, fn: (s: ActiveSession) => ActiveSession): Database {
  return db.activeSession ? { ...db, activeSession: fn(db.activeSession) } : db;
}

export function discardSession(db: Database): Database {
  return { ...db, activeSession: null };
}

export interface FinishInput {
  covered: string;
  understood: string;
  confusing: string;
  position: string;
  nextAction: string;
  understanding: Understanding;
  status: TopicStatus;
  createFollowUp: boolean;
}

export interface FinishResult {
  db: Database;
  session: StudySession;
  checkpoint: Checkpoint;
  followUp: Task | null;
}

/**
 * Close the active session: log it, write the checkpoint, update the topic's resume position and status,
 * and tick off the schedule entry it came from. Idempotent on the session id — saving twice never
 * creates duplicate records.
 */
export function finishSession(db: Database, input: FinishInput, now = new Date()): FinishResult | null {
  const raw = db.activeSession;
  if (!raw) return null;
  const s = raw.endedAt ? raw : endSession(raw, now);
  const minutes = activeMinutes(s, now);
  const existingSession = db.sessions.find((x) => x.id === s.id);
  const checkpointId = existingSession?.checkpointId ?? uid('cp');
  const topic = db.topics.find((t) => t.id === s.topicId);

  const session: StudySession = {
    id: s.id,
    courseId: s.courseId,
    topicId: s.topicId,
    task: s.task,
    objective: s.objective,
    startedAt: s.startedAt,
    endedAt: s.endedAt ?? stamp(now),
    activeMinutes: minutes,
    notes: s.notes,
    concepts: s.concepts,
    scheduleEntryId: s.scheduleEntryId,
    checkpointId,
  };
  const checkpoint: Checkpoint = {
    id: checkpointId,
    courseId: s.courseId,
    topicId: s.topicId,
    sessionId: s.id,
    position: input.position.trim(),
    covered: input.covered.trim(),
    understood: input.understood.trim(),
    confusing: input.confusing.trim(),
    nextAction: input.nextAction.trim(),
    understanding: input.understanding,
    resourceUrl: topic?.resources[0]?.url ?? '',
    sessionDate: session.endedAt,
    durationMinutes: minutes,
    resolved: false,
    createdAt: stamp(now),
    updatedAt: stamp(now),
  };

  // A newer checkpoint for the same topic supersedes the older open ones.
  const checkpoints = [
    ...db.checkpoints
      .filter((c) => c.id !== checkpointId)
      .map((c) => (c.topicId === s.topicId && !c.resolved && !c.confusing.trim() ? { ...c, resolved: true, updatedAt: stamp(now) } : c)),
    checkpoint,
  ];

  let followUp: Task | null = null;
  let tasks = db.tasks;
  if (input.createFollowUp && input.confusing.trim()) {
    followUp = {
      id: uid('tk'),
      title: `Clear up: ${firstLine(input.confusing)}`,
      description: input.confusing.trim(),
      kind: 'study',
      courseId: s.courseId,
      topicId: s.topicId,
      importance: 'medium',
      estimateMinutes: 25,
      dueDate: null,
      status: 'open',
      createdAt: stamp(now),
      completedAt: null,
      sourceThoughtId: null,
    };
    tasks = [...tasks, followUp];
  }

  let next: Database = {
    ...db,
    sessions: [...db.sessions.filter((x) => x.id !== s.id), session],
    checkpoints,
    tasks,
    activeSession: null,
    schedule: db.schedule.map((e) => (e.id === s.scheduleEntryId ? { ...e, status: 'completed', sessionId: s.id } : e)),
  };
  if (topic) {
    next = updateTopic(next, topic.id, { position: input.position.trim(), understanding: input.understanding, status: input.status }, now);
  }
  return { db: next, session, checkpoint, followUp };
}

function firstLine(text: string): string {
  const line = text.trim().split(/\n|[.?!](\s|$)/)[0] ?? text;
  return line.length > 70 ? line.slice(0, 67).trimEnd() + '…' : line;
}

/** Status the checkpoint form suggests — never "completed" when something is still unclear. */
export function suggestedStatus(topic: Topic | undefined, input: { confusing: string; understanding: Understanding }, concepts: ConceptMark[]): TopicStatus {
  const unclear = input.confusing.trim().length > 0 || concepts.some((c) => c.level === 'needs_work') || input.understanding === 'shaky';
  if (unclear) return 'needs_review';
  if (topic?.status === 'completed') return 'completed';
  return 'in_progress';
}

// ---------- Checkpoints ----------

export function updateCheckpoint(db: Database, id: ID, patch: Partial<Omit<Checkpoint, 'id' | 'createdAt'>>, now = new Date()): Database {
  return { ...db, checkpoints: db.checkpoints.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: stamp(now) } : c)) };
}

// ---------- Thoughts and tasks ----------

export interface ThoughtInput {
  title: string;
  description: string;
  category: Thought['category'];
  dueDate: string | null;
}

export function addThought(db: Database, input: ThoughtInput, now = new Date()): { db: Database; thought: Thought } {
  const thought: Thought = {
    id: uid('th'),
    title: input.title.trim(),
    description: input.description.trim(),
    category: input.category,
    dueDate: input.dueDate || null,
    status: 'inbox',
    createdAt: stamp(now),
    capturedInSessionId: db.activeSession?.id ?? null,
    taskId: null,
  };
  return { db: { ...db, thoughts: [thought, ...db.thoughts] }, thought };
}

export function updateThought(db: Database, id: ID, patch: Partial<Omit<Thought, 'id' | 'createdAt'>>): Database {
  return { ...db, thoughts: db.thoughts.map((t) => (t.id === id ? { ...t, ...patch } : t)) };
}

export function deleteThought(db: Database, id: ID): Database {
  return { ...db, thoughts: db.thoughts.filter((t) => t.id !== id) };
}

export interface TaskInput {
  title: string;
  description: string;
  kind: Task['kind'];
  courseId: ID | null;
  topicId: ID | null;
  importance: Task['importance'];
  estimateMinutes: number;
  dueDate: string | null;
}

export function addTask(db: Database, input: TaskInput, now = new Date(), sourceThoughtId: ID | null = null): { db: Database; task: Task } {
  const task: Task = {
    id: uid('tk'),
    ...input,
    title: input.title.trim(),
    description: input.description.trim(),
    dueDate: input.dueDate || null,
    status: 'open',
    createdAt: stamp(now),
    completedAt: null,
    sourceThoughtId,
  };
  return { db: { ...db, tasks: [...db.tasks, task] }, task };
}

export function updateTask(db: Database, id: ID, patch: Partial<Omit<Task, 'id' | 'createdAt'>>, now = new Date()): Database {
  return {
    ...db,
    tasks: db.tasks.map((t) => {
      if (t.id !== id) return t;
      const next = { ...t, ...patch };
      if (patch.status && patch.status !== t.status) next.completedAt = patch.status === 'done' ? stamp(now) : null;
      return next;
    }),
  };
}

export function deleteTask(db: Database, id: ID): Database {
  return {
    ...db,
    tasks: db.tasks.filter((t) => t.id !== id),
    schedule: db.schedule.map((e) => (e.taskId === id ? { ...e, taskId: null } : e)),
    thoughts: db.thoughts.map((t) => (t.taskId === id ? { ...t, taskId: null, status: 'inbox' } : t)),
  };
}

/** Turn a parked thought into a real task (and optionally a calendar slot). */
export function convertThought(db: Database, thoughtId: ID, input: TaskInput, slot: Omit<ScheduleEntry, 'id' | 'createdAt' | 'taskId'> | null, now = new Date()): { db: Database; task: Task; entry: ScheduleEntry | null } {
  const { db: withTask, task } = addTask(db, input, now, thoughtId);
  let entry: ScheduleEntry | null = null;
  let schedule = withTask.schedule;
  if (slot) {
    entry = { ...slot, id: uid('sch'), taskId: task.id, createdAt: stamp(now) };
    schedule = [...schedule, entry];
  }
  return {
    db: { ...withTask, schedule, thoughts: withTask.thoughts.map((t) => (t.id === thoughtId ? { ...t, status: 'scheduled', taskId: task.id } : t)) },
    task,
    entry,
  };
}

// ---------- Schedule ----------

export function addScheduleEntry(db: Database, entry: Omit<ScheduleEntry, 'id' | 'createdAt'>, now = new Date()): { db: Database; entry: ScheduleEntry } {
  const full: ScheduleEntry = { ...entry, id: uid('sch'), createdAt: stamp(now) };
  return { db: { ...db, schedule: [...db.schedule, full] }, entry: full };
}

export function addScheduleEntries(db: Database, entries: ScheduleEntry[]): Database {
  const ids = new Set(db.schedule.map((e) => e.id));
  return { ...db, schedule: [...db.schedule, ...entries.filter((e) => !ids.has(e.id))] };
}

export function updateScheduleEntry(db: Database, id: ID, patch: Partial<Omit<ScheduleEntry, 'id' | 'createdAt'>>): Database {
  return { ...db, schedule: db.schedule.map((e) => (e.id === id ? { ...e, ...patch } : e)) };
}

export function deleteScheduleEntry(db: Database, id: ID): Database {
  return { ...db, schedule: db.schedule.filter((e) => e.id !== id) };
}

// ---------- Deadlines, reflections, preferences ----------

export function addDeadline(db: Database, input: Pick<Deadline, 'title' | 'courseId' | 'dueDate' | 'importance'>, now = new Date()): Database {
  const d: Deadline = { id: uid('dl'), ...input, title: input.title.trim(), done: false, createdAt: stamp(now) };
  return { ...db, deadlines: [...db.deadlines, d] };
}

export function updateDeadline(db: Database, id: ID, patch: Partial<Omit<Deadline, 'id' | 'createdAt'>>): Database {
  return { ...db, deadlines: db.deadlines.map((d) => (d.id === id ? { ...d, ...patch } : d)) };
}

export function deleteDeadline(db: Database, id: ID): Database {
  return { ...db, deadlines: db.deadlines.filter((d) => d.id !== id) };
}

export function saveReflection(db: Database, weekStart: string, input: Pick<Reflection, 'wentWell' | 'gotInTheWay' | 'nextWeek'>, now = new Date()): Database {
  const existing = db.reflections.find((r) => r.weekStart === weekStart);
  if (existing) {
    return { ...db, reflections: db.reflections.map((r) => (r.id === existing.id ? { ...r, ...input, updatedAt: stamp(now) } : r)) };
  }
  const r: Reflection = { id: uid('rf'), weekStart, ...input, createdAt: stamp(now), updatedAt: stamp(now) };
  return { ...db, reflections: [...db.reflections, r] };
}

export function updatePreferences(db: Database, patch: Partial<Preferences>): Database {
  return { ...db, preferences: { ...db.preferences, ...patch } };
}

export function todayKey(now = new Date()): string {
  return toLocalDate(now);
}
