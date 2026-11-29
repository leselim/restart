// Versioned migrations for stored and imported data. Each step takes the raw JSON of version N
// and returns the raw JSON of version N+1. Steps never throw and never discard records: anything they
// cannot understand is passed through, and the schema layer decides what is valid afterwards.
//
//   v0  pre-versioned drafts ("currentSession", "parkingLot")
//   v1  courses, modules, topics, study sessions
//   v2  workspaces (general or learning), optional sections, tasks, focus sessions, general checkpoints
//   v3  thought outcomes: workspace link, revisit and decide-by dates, outcome, decision, resolved and updated times

export const SCHEMA_VERSION = 3;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

/** Copy `from` to `to` (when `to` is missing) and drop `from`. */
function renameKey(o: Obj, from: string, to: string): Obj {
  const { [from]: value, ...rest } = o;
  return from in o && !(to in o) ? { ...rest, [to]: value } : rest;
}

function v0to1(raw: Obj): Obj {
  return {
    ...raw,
    version: 1,
    activeSession: raw.activeSession ?? raw.currentSession ?? null,
    thoughts: raw.thoughts ?? raw.parkingLot ?? [],
  };
}

function checkpointKeys(o: Obj): Obj {
  return renameKey(renameKey(o, 'understood', 'completed'), 'confusing', 'unresolved');
}

function v1to2(raw: Obj): Obj {
  const workspaces = arr(raw.courses ?? raw.workspaces).map((c) => ({
    ...c,
    kind: 'learning', // Every existing course keeps its learning features.
    goal: typeof c.goal === 'string' ? c.goal : '',
    deadline: typeof c.deadline === 'string' ? c.deadline : null,
    notes: typeof c.notes === 'string' ? c.notes : '',
  }));
  const sections = arr(raw.modules ?? raw.sections).map((m) => renameKey(m, 'courseId', 'workspaceId'));
  const topics = arr(raw.topics).map((t) => renameKey(renameKey(t, 'courseId', 'workspaceId'), 'moduleId', 'sectionId'));
  const checkpoints = arr(raw.checkpoints).map((c) => ({ taskId: null, ...checkpointKeys(renameKey(c, 'courseId', 'workspaceId')) }));
  const sessions = arr(raw.sessions).map((s) => ({ taskId: null, ...renameKey(renameKey(s, 'courseId', 'workspaceId'), 'task', 'label') }));
  const tasks = arr(raw.tasks).map((t) => {
    const { kind: _kind, ...rest } = renameKey(t, 'courseId', 'workspaceId');
    return { sectionId: null, priorityDate: null, ...rest };
  });
  const thoughts = arr(raw.thoughts).map((t) => (t.category === 'study' ? { ...t, category: 'work' } : t));
  const schedule = arr(raw.schedule).map((e) => renameKey(e, 'courseId', 'workspaceId'));
  const deadlines = arr(raw.deadlines).map((d) => renameKey(d, 'courseId', 'workspaceId'));

  let activeSession: unknown = raw.activeSession ?? null;
  if (isObj(activeSession)) {
    const a = renameKey(renameKey(activeSession, 'courseId', 'workspaceId'), 'task', 'label');
    activeSession = {
      taskId: null,
      ...a,
      draft: isObj(a.draft) ? checkpointKeys(a.draft) : a.draft,
    };
  }

  const prefs = isObj(raw.preferences) ? renameKey(raw.preferences, 'studying', 'workingOn') : raw.preferences;
  const meta = isObj(raw.meta) ? { ...raw.meta, migratedFrom: 1 } : { migratedFrom: 1 };

  const { courses: _c, modules: _m, ...rest } = raw;
  return { ...rest, version: 2, workspaces, sections, topics, checkpoints, sessions, tasks, thoughts, schedule, deadlines, activeSession, preferences: prefs, meta };
}

function v2to3(raw: Obj): Obj {
  const thoughts = arr(raw.thoughts).map((t) => {
    const status = t.status;
    const created = typeof t.createdAt === 'string' ? t.createdAt : new Date().toISOString();
    return {
      workspaceId: null,
      reviewOn: null,
      decideBy: null,
      decision: '',
      // Existing resolved thoughts keep a sensible outcome so history reads correctly.
      outcome: status === 'scheduled' ? 'task' : status === 'done' ? 'done' : status === 'archived' ? 'archived' : null,
      resolvedAt: status === 'inbox' ? null : created,
      updatedAt: created,
      ...t,
    };
  });
  return { ...raw, version: 3, thoughts };
}

export interface MigrationResult {
  data: Obj;
  /** Version the data had before migrating; equals SCHEMA_VERSION when nothing changed. */
  from: number;
}

export function migrateRaw(raw: Obj, problems: string[]): MigrationResult {
  const from = typeof raw.version === 'number' && Number.isFinite(raw.version) ? Math.max(0, Math.floor(raw.version)) : 0;
  if (from > SCHEMA_VERSION) {
    problems.push(`Data was saved by a newer version of RESTART (v${from}); reading what is compatible`);
    return { data: raw, from };
  }
  let data = raw;
  if (from < 1) data = v0to1(data);
  if (from < 2) data = v1to2(data);
  if (from < 3) data = v2to3(data);
  return { data, from };
}
