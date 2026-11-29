// Pure state transitions. Each takes the current database and returns a new one.
// Keeping them free of React and storage makes them easy to test and reuse.
import type {
  ActiveSession,
  Checkpoint,
  ConceptMark,
  Workspace,
  Database,
  Deadline,
  ID,
  MindReset,
  Section,
  Preferences,
  Reflection,
  ScheduleEntry,
  FocusSession,
  Task,
  Thought,
  ThoughtOutcome,
  Topic,
  TopicStatus,
  Understanding,
} from '../types';
import { uid } from '../id';
import { activeMinutes, endSession } from '../logic/session';
import { toLocalDate } from '../dates';

const stamp = (now: Date) => now.toISOString();

// ---------- Workspaces ----------

export interface WorkspaceInput {
  title: string;
  tint: Workspace['tint'];
  kind?: Workspace['kind'];
  code?: string;
  description?: string;
  goal?: string;
  deadline?: string | null;
  notes?: string;
}

/**
 * A general workspace starts with no sections: tasks can be added straight away.
 * A learning workspace starts with one section because its topics always live inside a section.
 */
export function createWorkspace(db: Database, input: WorkspaceInput, now = new Date()): { db: Database; workspace: Workspace; section: Section | null } {
  const kind = input.kind ?? 'general';
  const workspace: Workspace = {
    id: uid('ws'),
    title: input.title.trim(),
    kind,
    code: kind === 'learning' ? ((input.code ?? '').trim() || deriveCode(input.title)).toUpperCase().slice(0, 4) : '',
    description: (input.description ?? '').trim(),
    goal: (input.goal ?? '').trim(),
    deadline: input.deadline || null,
    notes: input.notes ?? '',
    tint: input.tint,
    archived: false,
    order: Math.max(-1, ...db.workspaces.map((c) => c.order)) + 1,
    createdAt: stamp(now),
    updatedAt: stamp(now),
  };
  const section: Section | null = kind === 'learning' ? { id: uid('sc'), workspaceId: workspace.id, title: 'General', order: 0 } : null;
  return { db: { ...db, workspaces: [...db.workspaces, workspace], sections: section ? [...db.sections, section] : db.sections }, workspace, section };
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

export function updateWorkspace(db: Database, id: ID, patch: Partial<Omit<Workspace, 'id' | 'createdAt'>>, now = new Date()): Database {
  return { ...db, workspaces: db.workspaces.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: stamp(now) } : c)) };
}

export function deleteWorkspace(db: Database, id: ID): Database {
  const topicIds = new Set(db.topics.filter((t) => t.workspaceId === id).map((t) => t.id));
  return {
    ...db,
    workspaces: db.workspaces.filter((c) => c.id !== id),
    sections: db.sections.filter((m) => m.workspaceId !== id),
    topics: db.topics.filter((t) => t.workspaceId !== id).map((t) => ({ ...t, prerequisiteIds: t.prerequisiteIds.filter((p) => !topicIds.has(p)) })),
    checkpoints: db.checkpoints.filter((c) => c.workspaceId !== id),
    sessions: db.sessions.filter((s) => s.workspaceId !== id),
    activeSession: db.activeSession?.workspaceId === id ? null : db.activeSession,
    schedule: db.schedule.filter((e) => e.workspaceId !== id),
    tasks: db.tasks.map((t) => (t.workspaceId === id ? { ...t, workspaceId: null, sectionId: null, topicId: null } : t)),
    deadlines: db.deadlines.map((d) => (d.workspaceId === id ? { ...d, workspaceId: null } : d)),
  };
}

// ---------- Sections ----------

export function addSection(db: Database, workspaceId: ID, title: string): { db: Database; section: Section } {
  const order = Math.max(-1, ...db.sections.filter((m) => m.workspaceId === workspaceId).map((m) => m.order)) + 1;
  const section: Section = { id: uid('sc'), workspaceId, title: title.trim(), order };
  return { db: { ...db, sections: [...db.sections, section] }, section };
}

export function renameSection(db: Database, id: ID, title: string): Database {
  return { ...db, sections: db.sections.map((m) => (m.id === id ? { ...m, title: title.trim() } : m)) };
}

/**
 * Deleting a section never deletes work. Its tasks simply lose their section, and its topics move to a sibling
 * section. A section that still holds topics cannot be deleted when it is the workspace's last one.
 */
export function deleteSection(db: Database, id: ID): Database {
  const mod = db.sections.find((m) => m.id === id);
  if (!mod) return db;
  const siblings = db.sections.filter((m) => m.workspaceId === mod.workspaceId && m.id !== id).sort((a, b) => a.order - b.order);
  const target = siblings[0];
  const hasTopics = db.topics.some((t) => t.sectionId === id);
  if (!target && hasTopics) return db;
  const maxOrder = target ? Math.max(-1, ...db.topics.filter((t) => t.sectionId === target.id).map((t) => t.order)) : 0;
  let i = 0;
  return {
    ...db,
    sections: db.sections.filter((m) => m.id !== id),
    topics: target ? db.topics.map((t) => (t.sectionId === id ? { ...t, sectionId: target.id, order: maxOrder + ++i } : t)) : db.topics,
    tasks: db.tasks.map((t) => (t.sectionId === id ? { ...t, sectionId: null } : t)),
  };
}

export function moveSection(db: Database, id: ID, direction: -1 | 1): Database {
  const mod = db.sections.find((m) => m.id === id);
  if (!mod) return db;
  const list = db.sections.filter((m) => m.workspaceId === mod.workspaceId).sort((a, b) => a.order - b.order);
  const idx = list.findIndex((m) => m.id === id);
  const swap = list[idx + direction];
  if (!swap) return db;
  return { ...db, sections: db.sections.map((m) => (m.id === mod.id ? { ...m, order: swap.order } : m.id === swap.id ? { ...m, order: mod.order } : m)) };
}

// ---------- Topics ----------

export interface TopicInput {
  title: string;
  sectionId: ID;
  position?: string;
  estimateMinutes?: number;
  status?: TopicStatus;
}

export function addTopic(db: Database, workspaceId: ID, input: TopicInput, now = new Date()): { db: Database; topic: Topic } {
  const order = Math.max(-1, ...db.topics.filter((t) => t.sectionId === input.sectionId).map((t) => t.order)) + 1;
  const status = input.status ?? (input.position?.trim() ? 'in_progress' : 'not_started');
  const topic: Topic = {
    id: uid('tp'),
    workspaceId,
    sectionId: input.sectionId,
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

export function updateTopic(db: Database, id: ID, patch: Partial<Omit<Topic, 'id' | 'workspaceId' | 'createdAt'>>, now = new Date()): Database {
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
    // History is kept: records that pointed at the topic simply lose the link.
    checkpoints: db.checkpoints.map((c) => (c.topicId === id ? { ...c, topicId: null } : c)),
    sessions: db.sessions.map((s) => (s.topicId === id ? { ...s, topicId: null } : s)),
    activeSession: db.activeSession?.topicId === id ? { ...db.activeSession, topicId: null } : db.activeSession,
    schedule: db.schedule.map((e) => (e.topicId === id ? { ...e, topicId: null } : e)),
    tasks: db.tasks.map((t) => (t.topicId === id ? { ...t, topicId: null } : t)),
  };
}

/** Move a topic up or down within its section, or into the neighbouring section at the edges. */
export function moveTopic(db: Database, id: ID, direction: -1 | 1): Database {
  const topic = db.topics.find((t) => t.id === id);
  if (!topic) return db;
  const siblings = db.topics.filter((t) => t.sectionId === topic.sectionId).sort((a, b) => a.order - b.order);
  const idx = siblings.findIndex((t) => t.id === id);
  const swap = siblings[idx + direction];
  if (swap) {
    return { ...db, topics: db.topics.map((t) => (t.id === topic.id ? { ...t, order: swap.order } : t.id === swap.id ? { ...t, order: topic.order } : t)) };
  }
  const sections = db.sections.filter((m) => m.workspaceId === topic.workspaceId).sort((a, b) => a.order - b.order);
  const mIdx = sections.findIndex((m) => m.id === topic.sectionId);
  const target = sections[mIdx + direction];
  if (!target) return db;
  const targetTopics = db.topics.filter((t) => t.sectionId === target.id);
  const order = direction === 1 ? Math.min(1, ...targetTopics.map((t) => t.order)) - 1 : Math.max(-1, ...targetTopics.map((t) => t.order)) + 1;
  return { ...db, topics: db.topics.map((t) => (t.id === id ? { ...t, sectionId: target.id, order } : t)) };
}

// ---------- Sessions ----------

export interface StartSessionInput {
  /** All three may be null: an independent session needs no workspace. */
  workspaceId: ID | null;
  topicId: ID | null;
  taskId: ID | null;
  label: string;
  objective: string;
  timerMinutes: number | null;
  scheduleEntryId: ID | null;
}

export function startSession(db: Database, input: StartSessionInput, now = new Date()): Database {
  if (db.activeSession) return db; // one session at a time; the UI offers to resume instead
  const topic = input.topicId ? db.topics.find((t) => t.id === input.topicId) : undefined;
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
    draft: { covered: '', completed: '', unresolved: '', position: topic?.position ?? '', nextAction: '' },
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
  completed: string;
  unresolved: string;
  position: string;
  nextAction: string;
  understanding: Understanding;
  /** Only used when the session belongs to a learning topic. */
  status: TopicStatus;
  createFollowUp: boolean;
}

export interface FinishResult {
  db: Database;
  session: FocusSession;
  /** Null when every field was left empty: the time is still logged, but there is no place to save. */
  checkpoint: Checkpoint | null;
  followUp: Task | null;
}

/**
 * Close the active session: log it, write the checkpoint, update the topic's resume position and status,
 * and tick off the schedule entry it came from. Idempotent on the session id, saving twice never
 * creates duplicate records.
 */
export function finishSession(db: Database, input: FinishInput, now = new Date()): FinishResult | null {
  const raw = db.activeSession;
  if (!raw) return null;
  const s = raw.endedAt ? raw : endSession(raw, now);
  const minutes = activeMinutes(s, now);
  const existingSession = db.sessions.find((x) => x.id === s.id);
  const hasPlace = [input.covered, input.completed, input.unresolved, input.position, input.nextAction].some((v) => v.trim());
  const checkpointId = hasPlace ? (existingSession?.checkpointId ?? uid('cp')) : null;
  const topic = s.topicId ? db.topics.find((t) => t.id === s.topicId) : undefined;

  const session: FocusSession = {
    id: s.id,
    workspaceId: s.workspaceId,
    topicId: s.topicId,
    taskId: s.taskId,
    label: s.label,
    objective: s.objective,
    startedAt: s.startedAt,
    endedAt: s.endedAt ?? stamp(now),
    activeMinutes: minutes,
    notes: s.notes,
    concepts: s.concepts,
    scheduleEntryId: s.scheduleEntryId,
    checkpointId,
  };
  const checkpoint: Checkpoint | null = !checkpointId ? null : {
    id: checkpointId,
    workspaceId: s.workspaceId,
    topicId: s.topicId,
    taskId: s.taskId,
    sessionId: s.id,
    position: input.position.trim(),
    covered: input.covered.trim(),
    completed: input.completed.trim(),
    unresolved: input.unresolved.trim(),
    nextAction: input.nextAction.trim(),
    understanding: input.understanding,
    resourceUrl: topic?.resources[0]?.url ?? '',
    sessionDate: session.endedAt,
    durationMinutes: minutes,
    resolved: false,
    createdAt: stamp(now),
    updatedAt: stamp(now),
  };

  // A newer checkpoint for the same place supersedes the older open ones.
  const place = checkpoint ? placeKey(checkpoint) : null;
  const checkpoints = checkpoint
    ? [
        ...db.checkpoints
          .filter((c) => c.id !== checkpointId)
          .map((c) => (placeKey(c) === place && !c.resolved && !c.unresolved.trim() ? { ...c, resolved: true, updatedAt: stamp(now) } : c)),
        checkpoint,
      ]
    : db.checkpoints;

  let followUp: Task | null = null;
  let tasks = db.tasks;
  if (input.createFollowUp && input.unresolved.trim()) {
    followUp = {
      id: uid('tk'),
      title: `Clear up: ${firstLine(input.unresolved)}`,
      description: input.unresolved.trim(),
      workspaceId: s.workspaceId,
      sectionId: s.taskId ? (db.tasks.find((t) => t.id === s.taskId)?.sectionId ?? null) : null,
      topicId: s.topicId,
      priorityDate: null,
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
    next = updateTopic(next, topic.id, { ...(input.position.trim() ? { position: input.position.trim() } : {}), understanding: input.understanding, status: input.status }, now);
  }
  return { db: next, session, checkpoint, followUp };
}

function firstLine(text: string): string {
  const line = text.trim().split(/\n|[.?!](\s|$)/)[0] ?? text;
  return line.length > 70 ? line.slice(0, 67).trimEnd() + '…' : line;
}

/** Status the checkpoint form suggests, never "completed" when something is still unclear. */
export function suggestedStatus(topic: Topic | undefined, input: { unresolved: string; understanding: Understanding }, concepts: ConceptMark[]): TopicStatus {
  const unclear = input.unresolved.trim().length > 0 || concepts.some((c) => c.level === 'needs_work') || input.understanding === 'shaky';
  if (unclear) return 'needs_review';
  if (topic?.status === 'completed') return 'completed';
  return 'in_progress';
}

// ---------- Checkpoints ----------

/** The thing a checkpoint is about, most specific first. Checkpoints with the same key replace each other as "current". */
export function placeKey(c: Pick<Checkpoint, 'topicId' | 'taskId' | 'workspaceId'>): string {
  return c.topicId ? `topic:${c.topicId}` : c.taskId ? `task:${c.taskId}` : c.workspaceId ? `workspace:${c.workspaceId}` : 'none';
}

export interface SaveCheckpointInput {
  workspaceId: ID | null;
  taskId?: ID | null;
  topicId?: ID | null;
  position?: string;
  covered?: string;
  completed?: string;
  unresolved?: string;
  nextAction?: string;
  understanding?: Understanding;
}

/** Save a place without running a timed session. Every field is optional, but a checkpoint with nothing in it is not saved. */
export function saveCheckpoint(db: Database, input: SaveCheckpointInput, now = new Date()): { db: Database; checkpoint: Checkpoint } | null {
  const text = (v?: string) => (v ?? '').trim();
  if (![input.position, input.covered, input.completed, input.unresolved, input.nextAction].some((v) => text(v))) return null;
  const topic = input.topicId ? db.topics.find((t) => t.id === input.topicId) : undefined;
  const checkpoint: Checkpoint = {
    id: uid('cp'),
    workspaceId: input.workspaceId ?? topic?.workspaceId ?? null,
    topicId: input.topicId ?? null,
    taskId: input.taskId ?? null,
    sessionId: null,
    position: text(input.position),
    covered: text(input.covered),
    completed: text(input.completed),
    unresolved: text(input.unresolved),
    nextAction: text(input.nextAction),
    understanding: input.understanding ?? 'unrated',
    resourceUrl: topic?.resources[0]?.url ?? '',
    sessionDate: stamp(now),
    durationMinutes: 0,
    resolved: false,
    createdAt: stamp(now),
    updatedAt: stamp(now),
  };
  const place = placeKey(checkpoint);
  const checkpoints = [
    ...db.checkpoints.map((c) => (placeKey(c) === place && !c.resolved && !c.unresolved.trim() ? { ...c, resolved: true, updatedAt: stamp(now) } : c)),
    checkpoint,
  ];
  let next: Database = { ...db, checkpoints };
  if (topic && checkpoint.position) next = updateTopic(next, topic.id, { position: checkpoint.position }, now);
  return { db: next, checkpoint };
}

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
    workspaceId: null,
    reviewOn: null,
    decideBy: null,
    outcome: null,
    decision: '',
    resolvedAt: null,
    updatedAt: stamp(now),
  };
  return { db: { ...db, thoughts: [thought, ...db.thoughts] }, thought };
}

export function updateThought(db: Database, id: ID, patch: Partial<Omit<Thought, 'id' | 'createdAt'>>, now = new Date()): Database {
  return { ...db, thoughts: db.thoughts.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: stamp(now) } : t)) };
}

export function deleteThought(db: Database, id: ID): Database {
  return { ...db, thoughts: db.thoughts.filter((t) => t.id !== id) };
}

export interface TaskInput {
  title: string;
  description: string;
  workspaceId: ID | null;
  sectionId?: ID | null;
  topicId: ID | null;
  importance: Task['importance'];
  estimateMinutes: number;
  dueDate: string | null;
  priorityDate?: string | null;
}

export function addTask(db: Database, input: TaskInput, now = new Date(), sourceThoughtId: ID | null = null): { db: Database; task: Task } {
  const task: Task = {
    id: uid('tk'),
    ...input,
    sectionId: input.sectionId ?? null,
    priorityDate: input.priorityDate ?? null,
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

/** The most priorities suggested for one day. A soft limit: other tasks stay fully usable. */
export const MAX_PRIORITIES = 3;

/** Open tasks chosen as a given day's priorities. */
export function prioritiesFor(db: Database, date: string): Task[] {
  return db.tasks.filter((t) => t.status === 'open' && t.priorityDate === date);
}

/** Choose or release a priority for `date`. Refuses a fourth rather than silently dropping one. */
export function setPriority(db: Database, taskId: ID, date: string | null): { db: Database; ok: boolean } {
  const task = db.tasks.find((t) => t.id === taskId);
  if (!task) return { db, ok: false };
  if (date && task.priorityDate !== date && prioritiesFor(db, date).length >= MAX_PRIORITIES) return { db, ok: false };
  return { db: { ...db, tasks: db.tasks.map((t) => (t.id === taskId ? { ...t, priorityDate: date } : t)) }, ok: true };
}

export function deleteTask(db: Database, id: ID): Database {
  return {
    ...db,
    tasks: db.tasks.filter((t) => t.id !== id),
    checkpoints: db.checkpoints.map((c) => (c.taskId === id ? { ...c, taskId: null } : c)),
    sessions: db.sessions.map((x) => (x.taskId === id ? { ...x, taskId: null } : x)),
    activeSession: db.activeSession?.taskId === id ? { ...db.activeSession, taskId: null } : db.activeSession,
    schedule: db.schedule.map((e) => (e.taskId === id ? { ...e, taskId: null } : e)),
    thoughts: db.thoughts.map((t) => (t.taskId === id ? { ...t, taskId: null, status: 'inbox' } : t)),
  };
}

/** Turn a parked thought into a real task (and optionally a calendar slot). */
export function convertThought(db: Database, thoughtId: ID, input: TaskInput, slot: Omit<ScheduleEntry, 'id' | 'createdAt' | 'taskId'> | null, now = new Date(), outcome: ThoughtOutcome = 'task'): { db: Database; task: Task; entry: ScheduleEntry | null } {
  const { db: withTask, task } = addTask(db, input, now, thoughtId);
  let entry: ScheduleEntry | null = null;
  let schedule = withTask.schedule;
  if (slot) {
    entry = { ...slot, id: uid('sch'), taskId: task.id, createdAt: stamp(now) };
    schedule = [...schedule, entry];
  }
  return {
    db: { ...withTask, schedule, thoughts: withTask.thoughts.map((t) => (t.id === thoughtId ? { ...t, status: 'scheduled', taskId: task.id, outcome, reviewOn: null, resolvedAt: stamp(now), updatedAt: stamp(now) } : t)) },
    task,
    entry,
  };
}

// ---------- Sorting the inbox ----------

type Slot = Omit<ScheduleEntry, 'id' | 'createdAt' | 'taskId'>;

/** The ways a parked thought can leave the inbox. Every one of them is a real outcome. */
export type SortAction =
  | { kind: 'task'; task: TaskInput; slot?: Slot | null }
  | { kind: 'explore'; step: string; dueDate: string | null; slot?: Slot | null }
  | { kind: 'decide'; decision: string; followUp?: { title: string; dueDate: string | null } | null }
  | { kind: 'decideBy'; date: string }
  | { kind: 'later'; date: string }
  | { kind: 'link'; workspaceId: ID | null }
  | { kind: 'archive' }
  | { kind: 'release' };

export interface SortResult {
  db: Database;
  /** Reverses exactly this sort: removes what it created and restores the thought. */
  undo: (db: Database) => Database;
  taskId: ID | null;
}

/**
 * Resolve one parked thought. Nothing is ever lost silently: 'release' removes the thought on purpose and
 * the result carries an undo. Created tasks and calendar blocks only exist because the person chose them.
 */
export function sortThought(db: Database, thoughtId: ID, action: SortAction, now = new Date()): SortResult {
  const original = db.thoughts.find((t) => t.id === thoughtId);
  if (!original) return { db, undo: (d) => d, taskId: null };
  const index = db.thoughts.findIndex((t) => t.id === thoughtId);
  const restore = (d: Database, extra: { taskId?: ID; entryId?: ID } = {}): Database => {
    const without = d.thoughts.filter((t) => t.id !== thoughtId);
    const thoughts = [...without.slice(0, index), original, ...without.slice(index)];
    return {
      ...d,
      thoughts,
      tasks: extra.taskId ? d.tasks.filter((t) => t.id !== extra.taskId) : d.tasks,
      schedule: extra.entryId ? d.schedule.filter((e) => e.id !== extra.entryId) : d.schedule,
    };
  };
  const finish = (patch: Partial<Thought>): Database => updateThought(db, thoughtId, patch, now);

  switch (action.kind) {
    case 'task': {
      const r = convertThought(db, thoughtId, { ...action.task, workspaceId: action.task.workspaceId ?? original.workspaceId }, action.slot ?? null, now, 'task');
      return { db: r.db, taskId: r.task.id, undo: (d) => restore(d, { taskId: r.task.id, entryId: r.entry?.id }) };
    }
    case 'explore': {
      const title = action.step.trim() || `Begin: ${original.title}`;
      const slot = action.slot ? { ...action.slot, title } : null;
      const r = convertThought(
        db,
        thoughtId,
        { title, description: `First step toward: ${original.title}`, workspaceId: original.workspaceId, topicId: null, importance: 'medium', estimateMinutes: action.slot?.durationMinutes ?? 30, dueDate: action.dueDate },
        slot,
        now,
        'explore',
      );
      return { db: r.db, taskId: r.task.id, undo: (d) => restore(d, { taskId: r.task.id, entryId: r.entry?.id }) };
    }
    case 'decide': {
      const decision = action.decision.trim().slice(0, 400);
      let next = updateThought(db, thoughtId, { status: 'done', outcome: 'decided', decision, decideBy: null, reviewOn: null, resolvedAt: stamp(now) }, now);
      let taskId: ID | null = null;
      const f = action.followUp;
      if (f && f.title.trim()) {
        const r = addTask(next, { title: f.title.trim().slice(0, 160), description: `Follow up on: ${original.title}`, workspaceId: original.workspaceId, topicId: null, importance: 'medium', estimateMinutes: 30, dueDate: f.dueDate }, now, thoughtId);
        next = r.db;
        taskId = r.task.id;
      }
      return { db: next, taskId, undo: (d) => restore(d, taskId ? { taskId } : {}) };
    }
    case 'decideBy':
      return { db: finish({ decideBy: action.date, reviewOn: action.date }), taskId: null, undo: (d) => restore(d) };
    case 'later':
      return { db: finish({ reviewOn: action.date }), taskId: null, undo: (d) => restore(d) };
    case 'link':
      return { db: finish({ workspaceId: action.workspaceId }), taskId: null, undo: (d) => restore(d) };
    case 'archive':
      return { db: finish({ status: 'archived', outcome: 'archived', reviewOn: null, resolvedAt: stamp(now) }), taskId: null, undo: (d) => restore(d) };
    case 'release':
      return { db: deleteThought(db, thoughtId), taskId: null, undo: (d) => restore(d) };
  }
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

export function addDeadline(db: Database, input: Pick<Deadline, 'title' | 'workspaceId' | 'dueDate' | 'importance'>, now = new Date()): Database {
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


// ---------- Mind reset ----------

export interface MindResetInput {
  /** Every task the person wrote down. `today` marks the one to three they will finish today. */
  tasks: Array<{ title: string; today: boolean }>;
  /** Choices being avoided. `settle` carries the smallest next step for the one to settle this week. */
  choices: Array<{ title: string; settle?: { step: string; dueDate: string } }>;
  /** Ideas worth keeping. `begin` blocks time on the planner for the one that excites most. */
  ideas: Array<{ title: string; begin?: { date: string; start: string; durationMinutes: number } }>;
  /** Only the number of released worries is recorded, never their text. */
  releasedCount: number;
}

/** What a reset produced, so the result page can show real records and offer real next steps. */
export interface ResetCreated {
  focusTasks: Task[];
  otherTasks: Task[];
  choices: Array<{ thoughtId: ID; title: string; step: Task | null }>;
  ideas: Array<{ thoughtId: ID; title: string; step: Task | null; date: string | null; start: string | null }>;
}

export interface MindResetResult {
  db: Database;
  reset: MindReset;
  created: ResetCreated;
}

const personalTask = (title: string, over: Partial<TaskInput> = {}): TaskInput => ({
  title,
  description: '',
  workspaceId: null,
  topicId: null,
  importance: 'medium',
  estimateMinutes: 15,
  dueDate: null,
  ...over,
});

/**
 * Turn a finished mind reset into ordinary data: tasks become personal tasks (today's focus is due today),
 * choices and ideas land in the thought parking lot, and the two "next moves" become a real task and, for the
 * idea, a planned 30 minute block. Nothing here touches workspace data.
 */
export function completeMindReset(db: Database, input: MindResetInput, now = new Date()): MindResetResult {
  let next = db;
  const todayStr = toLocalDate(now);
  const clean = (t: string) => t.trim().slice(0, 160);

  const created: ResetCreated = { focusTasks: [], otherTasks: [], choices: [], ideas: [] };
  let focusTasks = 0;
  let tasks = 0;
  for (const t of input.tasks) {
    const title = clean(t.title);
    if (!title) continue;
    tasks++;
    if (t.today) focusTasks++;
    const r = addTask(next, personalTask(title, t.today ? { importance: 'high', dueDate: todayStr, priorityDate: todayStr } : {}), now);
    next = r.db;
    (t.today ? created.focusTasks : created.otherTasks).push(r.task);
  }

  let choices = 0;
  for (const c of input.choices) {
    const title = clean(c.title);
    if (!title) continue;
    choices++;
    const added = addThought(next, { title, description: '', category: 'choice', dueDate: null }, now);
    next = added.db;
    const step = c.settle ? clean(c.settle.step) : '';
    let stepTask: Task | null = null;
    if (c.settle && step) {
      const r = convertThought(next, added.thought.id, personalTask(step, { description: `First step toward: ${title}`, importance: 'high', dueDate: c.settle.dueDate }), null, now);
      next = r.db;
      stepTask = r.task;
    }
    created.choices.push({ thoughtId: added.thought.id, title, step: stepTask });
  }

  let ideas = 0;
  for (const i of input.ideas) {
    const title = clean(i.title);
    if (!title) continue;
    ideas++;
    const added = addThought(next, { title, description: '', category: 'idea', dueDate: null }, now);
    next = added.db;
    let ideaTask: Task | null = null;
    if (i.begin) {
      const { date, start, durationMinutes } = i.begin;
      const r = convertThought(
        next,
        added.thought.id,
        personalTask(`Begin: ${title}`, { estimateMinutes: durationMinutes, dueDate: date }),
        { date, start, durationMinutes, title: `Begin: ${title}`, workspaceId: null, topicId: null, importance: 'medium', status: 'planned', sessionId: null, origin: 'manual', replacedById: null },
        now,
        'explore',
      );
      next = r.db;
      ideaTask = r.task;
    }
    created.ideas.push({ thoughtId: added.thought.id, title, step: ideaTask, date: i.begin?.date ?? null, start: i.begin?.start ?? null });
  }

  const reset: MindReset = { id: uid('mr'), createdAt: stamp(now), tasks, focusTasks, choices, ideas, released: Math.max(0, Math.floor(input.releasedCount)) };
  next = { ...next, resets: [reset, ...next.resets] };
  return { db: next, reset, created };
}
