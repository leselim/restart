// Core data model for RESTART. All dates are stored as ISO strings.
// Calendar dates (no time) use 'yyyy-MM-dd' in the user's local time zone; clock times use 'HH:mm'.

export type ID = string;
export type ISODateTime = string; // full ISO timestamp, e.g. 2026-10-21T07:41:00.000Z
export type LocalDate = string; // 'yyyy-MM-dd' in local time
export type ClockTime = string; // 'HH:mm' in local time

export type Tint = 'sky' | 'lavender' | 'mint' | 'butter' | 'rose';
export type Importance = 'high' | 'medium' | 'low';

export type TopicStatus = 'not_started' | 'in_progress' | 'needs_review' | 'completed';
/** Self-rated understanding, deliberately separate from status: finishing is not the same as understanding. */
export type Understanding = 'unrated' | 'shaky' | 'partial' | 'solid';
export type ConceptLevel = 'understood' | 'partial' | 'needs_work';

export interface AvailabilityWindow {
  id: ID;
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
  start: ClockTime;
  end: ClockTime;
}

export interface Preferences {
  displayName: string;
  /** Free text: what the person is working on right now. */
  workingOn: string;
  goals: string[];
  availability: AvailabilityWindow[];
  sessionMinutes: number;
  /** Focus timer default in minutes. 0 = timer off by default. */
  focusTimerMinutes: number;
  weekStartsOn: 0 | 1;
  reduceMotion: 'system' | 'reduce';
  onboarded: boolean;
}

export interface Resource {
  id: ID;
  label: string;
  url: string;
}

/**
 * 'general' workspaces hold tasks, optionally grouped into sections.
 * 'learning' workspaces add topics with understanding ratings and review (the original course model).
 */
export type WorkspaceKind = 'general' | 'learning';

export interface Workspace {
  id: ID;
  title: string;
  kind: WorkspaceKind;
  /** Short label such as a course code. Learning workspaces only; may be empty. */
  code: string;
  description: string;
  /** Optional goal in the person's own words. */
  goal: string;
  /** Optional target date for the whole workspace. */
  deadline: LocalDate | null;
  notes: string;
  tint: Tint;
  archived: boolean;
  order: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  sample?: boolean;
}

/** Optional grouping inside a workspace. A workspace never needs one. */
export interface Section {
  id: ID;
  workspaceId: ID;
  title: string;
  order: number;
  sample?: boolean;
}

export interface Topic {
  id: ID;
  workspaceId: ID;
  sectionId: ID;
  title: string;
  status: TopicStatus;
  understanding: Understanding;
  /** Where exactly to resume, e.g. "Lesson 4, 12:30" or "p. 88". */
  position: string;
  notes: string;
  explanation: string;
  resources: Resource[];
  prerequisiteIds: ID[];
  estimateMinutes: number;
  order: number;
  /** Set when the person marks the topic completed; cleared if it is reopened. */
  completedAt: ISODateTime | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  sample?: boolean;
}

/**
 * A saved place. Every text field is optional. A checkpoint can belong to a workspace, a task or a topic,
 * or to none of them (a quick personal checkpoint).
 */
export interface Checkpoint {
  id: ID;
  workspaceId: ID | null;
  topicId: ID | null;
  taskId: ID | null;
  sessionId: ID | null;
  /** Where I stopped. */
  position: string;
  /** What I worked on. */
  covered: string;
  /** What I completed. */
  completed: string;
  /** What is still unresolved. */
  unresolved: string;
  /** What to do next. */
  nextAction: string;
  /** Learning workspaces only. 'unrated' elsewhere. */
  understanding: Understanding;
  resourceUrl: string;
  sessionDate: ISODateTime;
  durationMinutes: number;
  resolved: boolean;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  sample?: boolean;
}

export interface ConceptMark {
  id: ID;
  label: string;
  level: ConceptLevel;
}

export interface FocusSession {
  id: ID;
  workspaceId: ID | null;
  topicId: ID | null;
  taskId: ID | null;
  /** What the session was for, in the person's words. */
  label: string;
  objective: string;
  startedAt: ISODateTime;
  endedAt: ISODateTime;
  activeMinutes: number;
  notes: string;
  concepts: ConceptMark[];
  scheduleEntryId: ID | null;
  checkpointId: ID | null;
  sample?: boolean;
}

export interface CheckpointDraft {
  covered: string;
  completed: string;
  unresolved: string;
  position: string;
  nextAction: string;
}

/** The in-progress session. Persisted so a refresh or closed tab never loses work. */
export interface ActiveSession {
  id: ID;
  workspaceId: ID | null;
  topicId: ID | null;
  taskId: ID | null;
  label: string;
  objective: string;
  startedAt: ISODateTime;
  /** Set while paused. */
  pausedAt: ISODateTime | null;
  /** Total milliseconds spent paused (completed pauses only). */
  pausedMs: number;
  /** Optional focus timer length in minutes; null = no timer. */
  timerMinutes: number | null;
  notes: string;
  concepts: ConceptMark[];
  scheduleEntryId: ID | null;
  /** 'active' while focusing, 'wrapping' once the checkpoint form is open. */
  phase: 'active' | 'wrapping';
  endedAt: ISODateTime | null;
  draft: CheckpointDraft;
  updatedAt: ISODateTime;
}

export type TaskStatus = 'open' | 'done' | 'archived';
export interface Task {
  id: ID;
  title: string;
  description: string;
  workspaceId: ID | null;
  /** Optional section inside the workspace. */
  sectionId: ID | null;
  topicId: ID | null;
  /** Set to a day to make this one of that day's priorities. Up to three are suggested per day. */
  priorityDate: LocalDate | null;
  importance: Importance;
  estimateMinutes: number;
  dueDate: LocalDate | null;
  status: TaskStatus;
  createdAt: ISODateTime;
  completedAt: ISODateTime | null;
  sourceThoughtId: ID | null;
  sample?: boolean;
}

export type ThoughtCategory = 'personal' | 'work' | 'idea' | 'choice';
export type ThoughtStatus = 'inbox' | 'scheduled' | 'done' | 'archived';
/** task: became a task. explore: an idea given a first step. decided: a choice resolved. archived: kept but set aside. */
export type ThoughtOutcome = 'task' | 'explore' | 'decided' | 'archived' | 'done';
export interface Thought {
  id: ID;
  title: string;
  description: string;
  category: ThoughtCategory;
  dueDate: LocalDate | null;
  status: ThoughtStatus;
  createdAt: ISODateTime;
  capturedInSessionId: ID | null;
  taskId: ID | null;
  /** Optional link to a workspace, set while sorting. */
  workspaceId: ID | null;
  /** While in the inbox: hidden from "to sort" until this day. */
  reviewOn: LocalDate | null;
  /** For choices: the day a decision is needed by. */
  decideBy: LocalDate | null;
  /** How this thought was resolved. Null while it is still waiting. */
  outcome: ThoughtOutcome | null;
  /** What was decided, for choices resolved with a decision. */
  decision: string;
  resolvedAt: ISODateTime | null;
  updatedAt: ISODateTime;
  sample?: boolean;
}

/**
 * Stored status. "missed" is never stored: a planned entry whose end time has passed
 * without being completed is derived as missed (see logic/schedule.ts).
 */
export type ScheduleStatus = 'planned' | 'completed' | 'skipped' | 'deferred' | 'rescheduled';
export interface ScheduleEntry {
  id: ID;
  date: LocalDate;
  start: ClockTime;
  durationMinutes: number;
  title: string;
  workspaceId: ID | null;
  topicId: ID | null;
  taskId: ID | null;
  importance: Importance;
  status: ScheduleStatus;
  sessionId: ID | null;
  origin: 'manual' | 'auto' | 'catchup';
  /** When rescheduled by catch-up, points to the entry that replaced it. */
  replacedById: ID | null;
  createdAt: ISODateTime;
  sample?: boolean;
}

export interface Deadline {
  id: ID;
  title: string;
  workspaceId: ID | null;
  dueDate: LocalDate;
  importance: Importance;
  done: boolean;
  createdAt: ISODateTime;
  sample?: boolean;
}

export interface Reflection {
  id: ID;
  weekStart: LocalDate;
  wentWell: string;
  gotInTheWay: string;
  nextWeek: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  sample?: boolean;
}

/**
 * A finished 10-minute mind reset. Only counts are kept: what was released is deliberately never stored,
 * and everything else lives on as ordinary tasks and thoughts.
 */
export interface MindReset {
  id: ID;
  createdAt: ISODateTime;
  tasks: number;
  focusTasks: number;
  choices: number;
  ideas: number;
  released: number;
}

export interface Database {
  version: number;
  preferences: Preferences;
  workspaces: Workspace[];
  sections: Section[];
  topics: Topic[];
  checkpoints: Checkpoint[];
  sessions: FocusSession[];
  activeSession: ActiveSession | null;
  tasks: Task[];
  thoughts: Thought[];
  schedule: ScheduleEntry[];
  deadlines: Deadline[];
  reflections: Reflection[];
  resets: MindReset[];
  meta: {
    createdAt: ISODateTime;
    sampleLoaded: boolean;
    lastOpenedAt: ISODateTime | null;
    /** Set when this data was upgraded from an older schema, so the person is told once. */
    migratedFrom?: number;
  };
}
