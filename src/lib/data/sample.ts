// Realistic sample workspace, generated relative to "now" so the story always reads correctly:
// a partly finished course, a fresh checkpoint, a topic to review, missed sessions, a deadline coming up.
// Every sample record is flagged `sample: true` and uses a "sample-" id so it can be removed cleanly.
import type {
  AvailabilityWindow,
  Checkpoint,
  Course,
  Database,
  Deadline,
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
import { addDays, at, startOfWeek, today } from '../dates';
import { emptyDatabase } from './schema';

type TopicSeed = [title: string, status: TopicStatus, understanding: Understanding, position?: string, prereqs?: string[], minutes?: number];

const COURSES: Array<{ key: string; title: string; code: string; tint: Course['tint']; description: string; modules: Array<{ title: string; topics: Array<[string, ...TopicSeed]> }> }> = [
  {
    key: 'cloud',
    title: 'Cloud Fundamentals',
    code: 'CLF',
    tint: 'lavender',
    description: 'Core cloud concepts for the practitioner exam: compute, storage, identity and networking.',
    modules: [
      {
        title: 'Cloud concepts',
        topics: [
          ['what-is-cloud', 'What cloud computing is', 'completed', 'solid'],
          ['shared-resp', 'The shared responsibility model', 'completed', 'solid'],
          ['global-infra', 'Regions and availability zones', 'completed', 'partial'],
        ],
      },
      {
        title: 'Compute and storage',
        topics: [
          ['vms', 'Virtual machines and instance types', 'completed', 'solid'],
          ['object-storage', 'Object storage and storage classes', 'needs_review', 'shaky', 'Lesson 2.4, storage classes table'],
          ['block-file', 'Block vs file storage', 'in_progress', 'partial', 'Video 3 of 5 at 06:40', ['object-storage'], 60],
          ['databases', 'Managed databases', 'not_started', 'unrated', '', ['block-file']],
        ],
      },
      {
        title: 'Identity and security',
        topics: [
          ['iam-users', 'Users, groups and permissions', 'not_started', 'unrated', '', [], 45],
          ['iam-roles', 'Roles and policies', 'not_started', 'unrated', '', ['iam-users'], 60],
          ['encryption', 'Encryption at rest and in transit', 'not_started', 'unrated'],
        ],
      },
      {
        title: 'Networking',
        topics: [
          ['vpc', 'Virtual networks and subnets', 'not_started', 'unrated', '', ['iam-users']],
          ['load-balancing', 'Load balancing and scaling', 'not_started', 'unrated', '', ['vpc']],
        ],
      },
    ],
  },
  {
    key: 'python',
    title: 'Programming Fundamentals',
    code: 'PRG',
    tint: 'mint',
    description: 'Python from first principles, with weekly exercises.',
    modules: [
      {
        title: 'Basics',
        topics: [
          ['variables', 'Variables and types', 'completed', 'solid'],
          ['conditionals', 'Conditionals', 'completed', 'solid'],
          ['loops', 'Loops', 'completed', 'partial'],
        ],
      },
      {
        title: 'Functions',
        topics: [
          ['functions', 'Defining functions', 'completed', 'solid'],
          ['scope', 'Scope and return values', 'in_progress', 'partial', 'Chapter 6, p. 112', ['functions']],
          ['recursion', 'Recursion', 'not_started', 'unrated', '', ['scope'], 60],
        ],
      },
      {
        title: 'Data structures',
        topics: [
          ['lists', 'Lists and slicing', 'not_started', 'unrated', '', ['loops']],
          ['dicts', 'Dictionaries', 'not_started', 'unrated', '', ['lists']],
        ],
      },
    ],
  },
  {
    key: 'stats',
    title: 'Statistics for Data',
    code: 'STA',
    tint: 'butter',
    description: 'Descriptive statistics and probability for working with data.',
    modules: [
      {
        title: 'Describing data',
        topics: [
          ['centre', 'Mean, median and mode', 'completed', 'solid'],
          ['spread', 'Spread and variance', 'needs_review', 'shaky', 'Worked example 3'],
          ['distributions', 'Shape of a distribution', 'not_started', 'unrated', '', ['spread']],
        ],
      },
      {
        title: 'Probability',
        topics: [
          ['probability', 'Basic probability', 'not_started', 'unrated'],
          ['conditional', 'Conditional probability', 'not_started', 'unrated', '', ['probability']],
        ],
      },
    ],
  },
];

export function samplePreferences(): Preferences {
  const windows: Array<[number, string, string]> = [
    [1, '18:30', '20:00'],
    [2, '18:30', '20:00'],
    [3, '18:30', '19:30'],
    [4, '18:30', '20:00'],
    [6, '09:00', '11:30'],
  ];
  const availability: AvailabilityWindow[] = windows.map(([weekday, start, end], i) => ({ id: `sample-av-${i}`, weekday, start, end }));
  return {
    displayName: 'Thandi',
    studying: 'Cloud and programming foundations',
    goals: ['Pass the cloud practitioner exam', 'Get comfortable writing Python'],
    availability,
    sessionMinutes: 45,
    focusTimerMinutes: 25,
    weekStartsOn: 1,
    reduceMotion: 'system',
    onboarded: true,
  };
}

export function buildSampleData(now: Date = new Date()): Omit<Database, 'version' | 'preferences' | 'meta' | 'activeSession'> {
  const t = today(now);
  const iso = (date: string, time: string) => at(date, time).toISOString();
  const daysAgo = (n: number, time = '19:00') => iso(addDays(t, -n), time);

  const courses: Course[] = [];
  const modules: Module[] = [];
  const topics: Topic[] = [];
  const tid = (course: string, key: string) => `sample-tp-${course}-${key}`;

  COURSES.forEach((c, ci) => {
    const courseId = `sample-co-${c.key}`;
    courses.push({ id: courseId, title: c.title, code: c.code, description: c.description, tint: c.tint, archived: false, order: ci, createdAt: daysAgo(40), updatedAt: daysAgo(2), sample: true });
    c.modules.forEach((m, mi) => {
      const moduleId = `sample-mo-${c.key}-${mi}`;
      modules.push({ id: moduleId, courseId, title: m.title, order: mi, sample: true });
      m.topics.forEach(([key, title, status, understanding, position = '', prereqs = [], minutes = 45], ti) => {
        topics.push({
          id: tid(c.key, key),
          courseId,
          moduleId,
          title,
          status,
          understanding,
          position,
          notes: '',
          explanation: '',
          resources: [],
          prerequisiteIds: prereqs.map((p) => tid(c.key, p)),
          estimateMinutes: minutes,
          order: ti,
          completedAt: status === 'completed' ? daysAgo(30 - ci * 4 - mi * 3 - ti) : null,
          createdAt: daysAgo(40),
          updatedAt: daysAgo(status === 'completed' ? 20 : 3),
          sample: true,
        });
      });
    });
  });

  // Completed topics this week, so progress shows real movement.
  const fns = topics.find((x) => x.id === tid('python', 'functions'))!;
  fns.completedAt = daysAgo(3);
  const loops = topics.find((x) => x.id === tid('python', 'loops'))!;
  loops.completedAt = daysAgo(6);

  // Topic detail for the most active ones.
  const blockFile = topics.find((x) => x.id === tid('cloud', 'block-file'))!;
  blockFile.notes = 'Block = raw volumes attached to one machine. File = shared folders over the network. Object = whole files addressed by key.';
  blockFile.resources = [
    { id: 'sample-rs-1', label: 'Course video series: Storage services', url: 'https://example.com/storage-videos' },
    { id: 'sample-rs-2', label: 'Comparison worksheet (PDF)', url: 'https://example.com/storage-worksheet.pdf' },
  ];
  const objectStorage = topics.find((x) => x.id === tid('cloud', 'object-storage'))!;
  objectStorage.notes = 'Storage classes trade retrieval speed for price. Lifecycle rules move objects between classes automatically.';
  objectStorage.explanation = 'Think of object storage like a coat check: you hand over the coat, get a ticket (key), and use the ticket to get it back.';
  const scope = topics.find((x) => x.id === tid('python', 'scope'))!;
  scope.notes = 'LEGB rule: Local, Enclosing, Global, Built-in.';
  scope.resources = [{ id: 'sample-rs-3', label: 'Textbook chapter 6', url: 'https://example.com/python-ch6' }];

  // Sessions and checkpoints over the past two weeks.
  const sessions: StudySession[] = [];
  const checkpoints: Checkpoint[] = [];
  const addSession = (
    n: number,
    start: string,
    minutes: number,
    course: string,
    key: string,
    cp: Partial<Checkpoint> & { position: string; covered: string; nextAction: string; understanding: Understanding },
    resolved = false,
  ) => {
    const id = `sample-se-${sessions.length}`;
    const startedAt = iso(addDays(t, -n), start);
    const endedAt = new Date(Date.parse(startedAt) + minutes * 60_000).toISOString();
    const cpId = `sample-cp-${checkpoints.length}`;
    sessions.push({ id, courseId: `sample-co-${course}`, topicId: tid(course, key), task: 'Study', objective: '', startedAt, endedAt, activeMinutes: minutes, notes: '', concepts: [], scheduleEntryId: null, checkpointId: cpId, sample: true });
    checkpoints.push({
      id: cpId,
      courseId: `sample-co-${course}`,
      topicId: tid(course, key),
      sessionId: id,
      understood: '',
      confusing: '',
      resourceUrl: '',
      sessionDate: endedAt,
      durationMinutes: minutes,
      resolved,
      createdAt: endedAt,
      updatedAt: endedAt,
      sample: true,
      ...cp,
    });
    return id;
  };

  addSession(13, '18:35', 50, 'cloud', 'vms', { position: 'End of module video', covered: 'Instance families and sizing', understood: 'How to pick an instance size for a workload', nextAction: 'Start object storage', understanding: 'solid' }, true);
  addSession(12, '18:40', 40, 'python', 'loops', { position: 'Exercise set 4, question 6', covered: 'for and while loops, break and continue', understood: 'Looping over ranges and lists', confusing: '', nextAction: 'Finish exercises 6–10', understanding: 'partial' }, true);
  addSession(10, '09:10', 85, 'stats', 'spread', { position: 'Worked example 3', covered: 'Range, IQR and variance', understood: 'IQR and why it ignores outliers', confusing: 'Why sample variance divides by n − 1 instead of n', nextAction: 'Rework example 3 slowly, then try the practice set', understanding: 'shaky' });
  addSession(8, '18:30', 45, 'python', 'functions', { position: 'Chapter 5 summary', covered: 'Parameters, default values, return', understood: 'Return vs print', nextAction: 'Start chapter 6 on scope', understanding: 'solid' }, true);
  addSession(6, '18:35', 55, 'cloud', 'object-storage', { position: 'Lesson 2.4, storage classes table', covered: 'Buckets, keys, object versioning', understood: 'How keys and buckets work', confusing: 'Which storage class to use for rarely accessed backups, and how retrieval fees work', nextAction: 'Re-read the storage classes table and make a comparison note', understanding: 'shaky' });
  addSession(4, '18:45', 35, 'python', 'scope', { position: 'Chapter 6, p. 112', covered: 'Local vs global variables, the LEGB rule', understood: 'Why a function cannot change a global without the global keyword', confusing: 'Closures — the enclosing scope example', nextAction: 'Re-read p. 112 example, then do exercises 6.1–6.3', understanding: 'partial' });
  addSession(2, '18:30', 52, 'cloud', 'block-file', { position: 'Video 3 of 5 at 06:40', covered: 'Block storage volumes, snapshots and how they attach to a single machine', understood: 'Block storage behaves like a hard drive for one machine', confusing: 'When to choose file storage over block storage for a shared team drive', nextAction: 'Finish video 3, then do the comparison worksheet', resourceUrl: 'https://example.com/storage-videos', understanding: 'partial' });

  // Recurring schedule: completed past sessions, a few missed ones, and the coming week.
  const schedule: ScheduleEntry[] = [];
  const entry = (n: number, start: string, minutes: number, course: string, key: string, status: ScheduleEntry['status'], sessionIdx: number | null = null, importance: ScheduleEntry['importance'] = 'medium') => {
    const topic = topics.find((x) => x.id === tid(course, key))!;
    const id = `sample-sch-${schedule.length}`;
    schedule.push({
      id,
      date: addDays(t, n),
      start,
      durationMinutes: minutes,
      title: topic.title,
      courseId: `sample-co-${course}`,
      topicId: topic.id,
      taskId: null,
      importance,
      status,
      sessionId: sessionIdx === null ? null : sessions[sessionIdx].id,
      origin: 'auto',
      replacedById: null,
      createdAt: daysAgo(14),
      sample: true,
    });
    if (sessionIdx !== null) sessions[sessionIdx].scheduleEntryId = id;
  };
  entry(-13, '18:30', 45, 'cloud', 'vms', 'completed', 0);
  entry(-12, '18:30', 45, 'python', 'loops', 'completed', 1);
  entry(-8, '18:30', 45, 'python', 'functions', 'completed', 3);
  entry(-6, '18:30', 60, 'cloud', 'object-storage', 'completed', 4);
  entry(-4, '18:30', 45, 'python', 'scope', 'completed', 5);
  entry(-2, '18:30', 60, 'cloud', 'block-file', 'completed', 6);
  // Missed: the last few days slipped.
  entry(-3, '18:30', 45, 'stats', 'spread', 'planned', null, 'medium');
  entry(-1, '18:30', 60, 'cloud', 'iam-users', 'planned', null, 'high');
  entry(-1, '19:35', 25, 'python', 'scope', 'planned', null, 'low');
  // Ahead.
  entry(0, '18:30', 45, 'cloud', 'block-file', 'planned');
  entry(2, '18:30', 45, 'python', 'scope', 'planned');
  entry(3, '18:30', 45, 'cloud', 'iam-roles', 'planned', null, 'high');

  const tasks: Task[] = [
    { id: 'sample-tk-0', title: 'Finish the storage comparison worksheet', description: 'Block vs file vs object, one row per use case.', kind: 'study', courseId: 'sample-co-cloud', topicId: tid('cloud', 'block-file'), importance: 'high', estimateMinutes: 40, dueDate: addDays(t, 2), status: 'open', createdAt: daysAgo(5), completedAt: null, sourceThoughtId: null, sample: true },
    { id: 'sample-tk-1', title: 'Exercises 6.1–6.3 on scope', description: '', kind: 'study', courseId: 'sample-co-python', topicId: tid('python', 'scope'), importance: 'medium', estimateMinutes: 30, dueDate: addDays(t, 1), status: 'open', createdAt: daysAgo(4), completedAt: null, sourceThoughtId: null, sample: true },
    { id: 'sample-tk-2', title: 'Summarise storage classes in one page', description: 'For the review on object storage.', kind: 'study', courseId: 'sample-co-cloud', topicId: tid('cloud', 'object-storage'), importance: 'medium', estimateMinutes: 30, dueDate: addDays(t, -1), status: 'open', createdAt: daysAgo(6), completedAt: null, sourceThoughtId: null, sample: true },
    { id: 'sample-tk-3', title: 'Practice set: variance', description: '', kind: 'study', courseId: 'sample-co-stats', topicId: tid('stats', 'spread'), importance: 'low', estimateMinutes: 45, dueDate: addDays(t, 6), status: 'open', createdAt: daysAgo(9), completedAt: null, sourceThoughtId: null, sample: true },
    { id: 'sample-tk-4', title: 'Renew bus card', description: '', kind: 'personal', courseId: null, topicId: null, importance: 'medium', estimateMinutes: 15, dueDate: addDays(t, 3), status: 'open', createdAt: daysAgo(2), completedAt: null, sourceThoughtId: 'sample-th-3', sample: true },
    { id: 'sample-tk-5', title: 'Loops exercises 6–10', description: '', kind: 'study', courseId: 'sample-co-python', topicId: tid('python', 'loops'), importance: 'medium', estimateMinutes: 30, dueDate: addDays(t, -9), status: 'done', createdAt: daysAgo(12), completedAt: daysAgo(10), sourceThoughtId: null, sample: true },
  ];

  const deadlines: Deadline[] = [
    { id: 'sample-dl-0', title: 'Cloud quiz 2 — storage and identity', courseId: 'sample-co-cloud', dueDate: addDays(t, 5), importance: 'high', done: false, createdAt: daysAgo(20), sample: true },
    { id: 'sample-dl-1', title: 'Python assignment 1', courseId: 'sample-co-python', dueDate: addDays(t, 9), importance: 'medium', done: false, createdAt: daysAgo(20), sample: true },
  ];

  const thoughts: Thought[] = [
    { id: 'sample-th-0', title: 'Email lecturer about the quiz format', description: '', category: 'study', dueDate: addDays(t, 2), status: 'inbox', createdAt: daysAgo(2, '18:52'), capturedInSessionId: 'sample-se-6', taskId: null, sample: true },
    { id: 'sample-th-1', title: 'Look up archive storage retrieval times', description: 'Came up during object storage.', category: 'study', dueDate: null, status: 'inbox', createdAt: daysAgo(6, '19:10'), capturedInSessionId: 'sample-se-4', taskId: null, sample: true },
    { id: 'sample-th-2', title: 'Make flashcards for identity terms', description: 'Users, groups, roles, policies.', category: 'idea', dueDate: null, status: 'inbox', createdAt: daysAgo(4, '19:05'), capturedInSessionId: null, taskId: null, sample: true },
    { id: 'sample-th-3', title: 'Renew bus card', description: '', category: 'personal', dueDate: addDays(t, 3), status: 'scheduled', createdAt: daysAgo(2, '18:40'), capturedInSessionId: 'sample-se-6', taskId: 'sample-tk-4', sample: true },
    { id: 'sample-th-4', title: 'Buy printer ink', description: '', category: 'personal', dueDate: null, status: 'inbox', createdAt: daysAgo(1, '20:15'), capturedInSessionId: null, taskId: null, sample: true },
  ];

  const lastWeek = addDays(startOfWeek(t, 1), -7);
  const reflections: Reflection[] = [
    {
      id: 'sample-rf-0',
      weekStart: lastWeek,
      wentWell: 'Kept the Monday and Tuesday evening sessions. Functions finally clicked.',
      gotInTheWay: 'Saturday morning disappeared to errands.',
      nextWeek: 'Shorter sessions on weeknights rather than one long Saturday block.',
      createdAt: daysAgo(3),
      updatedAt: daysAgo(3),
      sample: true,
    },
  ];

  return { courses, modules, topics, checkpoints, sessions, tasks, thoughts, schedule, deadlines, reflections };
}

export function sampleDatabase(now: Date = new Date()): Database {
  const base = emptyDatabase(now);
  return { ...base, ...buildSampleData(now), preferences: samplePreferences(), meta: { ...base.meta, sampleLoaded: true } };
}

/** Remove every sample record while keeping the learner's own data and preferences. */
export function withoutSample(db: Database): Database {
  const keep = <T extends { sample?: boolean; id: string }>(xs: T[]) => xs.filter((x) => !x.sample && !x.id.startsWith('sample-'));
  const courses = keep(db.courses);
  const courseIds = new Set(courses.map((c) => c.id));
  const topics = keep(db.topics).filter((t) => courseIds.has(t.courseId));
  const topicIds = new Set(topics.map((t) => t.id));
  return {
    ...db,
    courses,
    modules: keep(db.modules).filter((m) => courseIds.has(m.courseId)),
    topics: topics.map((t) => ({ ...t, prerequisiteIds: t.prerequisiteIds.filter((p) => topicIds.has(p)) })),
    checkpoints: keep(db.checkpoints).filter((c) => topicIds.has(c.topicId)),
    sessions: keep(db.sessions).filter((s) => topicIds.has(s.topicId)),
    activeSession: db.activeSession && topicIds.has(db.activeSession.topicId) ? db.activeSession : null,
    tasks: keep(db.tasks),
    thoughts: keep(db.thoughts),
    schedule: keep(db.schedule),
    deadlines: keep(db.deadlines),
    reflections: keep(db.reflections),
    meta: { ...db.meta, sampleLoaded: false },
  };
}

export function hasSampleData(db: Database): boolean {
  return db.courses.some((c) => c.sample) || db.thoughts.some((t) => t.sample) || db.tasks.some((t) => t.sample);
}
