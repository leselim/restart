// Core data model for RESTART. All dates are stored as ISO strings.
// Calendar dates (no time) use 'yyyy-MM-dd' in the user's local time zone; clock times use 'HH:mm'.

export type ID = string;
export type ISODateTime = string; // full ISO timestamp, e.g. 2026-10-21T07:41:00.000Z
export type LocalDate = string; // 'yyyy-MM-dd' in local time
export type ClockTime = string; // 'HH:mm' in local time

export type Tint = 'sky' | 'lavender' | 'mint' | 'butter' | 'rose';
export type Importance = 'high' | 'medium' | 'low';

export type TopicStatus = 'not_started' | 'in_progress' | 'needs_review' | 'completed';
/** Self-rated understanding — deliberately separate from status: finishing is not the same as understanding. */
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
  studying: string;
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

export interface Course {
  id: ID;
  title: string;
  code: string;
  description: string;
  tint: Tint;
  archived: boolean;
  order: number;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  sample?: boolean;
}

export interface Module {
  id: ID;
  courseId: ID;
  title: string;
  order: number;
  sample?: boolean;
}

export interface Topic {
  id: ID;
  courseId: ID;
  moduleId: ID;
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
  /** Set when the learner marks the topic completed; cleared if it is reopened. */
  completedAt: ISODateTime | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  sample?: boolean;
}

export interface Checkpoint {
  id: ID;
  courseId: ID;
  topicId: ID;
  sessionId: ID | null;
  position: string;
  covered: string;
  understood: string;
  confusing: string;
  nextAction: string;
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

export interface StudySession {
  id: ID;
  courseId: ID;
  topicId: ID;
  task: string;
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
  understood: string;
  confusing: string;
  position: string;
  nextAction: string;
}

/** The in-progress session. Persisted so a refresh or closed tab never loses work. */
export interface ActiveSession {
  id: ID;
  courseId: ID;
  topicId: ID;
  task: string;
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
  /** 'active' while studying, 'wrapping' once the checkpoint form is open. */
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
  kind: 'study' | 'personal';
  courseId: ID | null;
  topicId: ID | null;
  importance: Importance;
  estimateMinutes: number;
  dueDate: LocalDate | null;
  status: TaskStatus;
  createdAt: ISODateTime;
  completedAt: ISODateTime | null;
  sourceThoughtId: ID | null;
  sample?: boolean;
}

export type ThoughtCategory = 'personal' | 'study' | 'idea';
export type ThoughtStatus = 'inbox' | 'scheduled' | 'done' | 'archived';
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
  courseId: ID | null;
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
  courseId: ID | null;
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

export interface Database {
  version: number;
  preferences: Preferences;
  courses: Course[];
  modules: Module[];
  topics: Topic[];
  checkpoints: Checkpoint[];
  sessions: StudySession[];
  activeSession: ActiveSession | null;
  tasks: Task[];
  thoughts: Thought[];
  schedule: ScheduleEntry[];
  deadlines: Deadline[];
  reflections: Reflection[];
  meta: {
    createdAt: ISODateTime;
    sampleLoaded: boolean;
    lastOpenedAt: ISODateTime | null;
  };
}
