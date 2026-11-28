// Realistic sample data, generated relative to "now" so the story always reads correctly. One person, several
// kinds of work: a website project, a job search, two learning workspaces and a few everyday errands, with
// a fresh checkpoint, a topic to review, missed sessions and a deadline coming up.
// Every sample record is flagged `sample: true` and uses a "sample-" id so it can be removed cleanly.
import type {
  AvailabilityWindow,
  Checkpoint,
  Workspace,
  Database,
  Deadline,
  Section,
  Preferences,
  Reflection,
  ScheduleEntry,
  FocusSession,
  Task,
  Thought,
  Topic,
  TopicStatus,
  Understanding,
} from '../types';
import { addDays, at, startOfWeek, today } from '../dates';
import { emptyDatabase } from './schema';

type TopicSeed = [title: string, status: TopicStatus, understanding: Understanding, position?: string, prereqs?: string[], minutes?: number];

const LEARNING: Array<{ key: string; title: string; code: string; tint: Workspace['tint']; description: string; sections: Array<{ title: string; topics: Array<[string, ...TopicSeed]> }> }> = [
  {
    key: 'cloud',
    title: 'Cloud Fundamentals',
    code: 'CLF',
    tint: 'lavender',
    description: 'Core cloud concepts for the practitioner exam: compute, storage, identity and networking.',
    sections: [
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
    sections: [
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
    workingOn: 'A studio website, a job search and cloud foundations',
    goals: ['Launch the studio website', 'Find a new role', 'Pass the cloud practitioner exam'],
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

  const workspaces: Workspace[] = [];
  const sections: Section[] = [];
  const topics: Topic[] = [];
  const tid = (workspace: string, key: string) => `sample-tp-${workspace}-${key}`;

  LEARNING.forEach((c, ci) => {
    const workspaceId = `sample-ws-${c.key}`;
    workspaces.push({ id: workspaceId, title: c.title, kind: 'learning', code: c.code, description: c.description, goal: '', deadline: null, notes: '', tint: c.tint, archived: false, order: ci + 3, createdAt: daysAgo(40), updatedAt: daysAgo(2), sample: true });
    c.sections.forEach((m, mi) => {
      const sectionId = `sample-sc-${c.key}-${mi}`;
      sections.push({ id: sectionId, workspaceId, title: m.title, order: mi, sample: true });
      m.topics.forEach(([key, title, status, understanding, position = '', prereqs = [], minutes = 45], ti) => {
        topics.push({
          id: tid(c.key, key),
          workspaceId,
          sectionId,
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
    { id: 'sample-rs-1', label: 'Workspace video series: Storage services', url: 'https://example.com/storage-videos' },
    { id: 'sample-rs-2', label: 'Comparison worksheet (PDF)', url: 'https://example.com/storage-worksheet.pdf' },
  ];
  const objectStorage = topics.find((x) => x.id === tid('cloud', 'object-storage'))!;
  objectStorage.notes = 'Storage classes trade retrieval speed for price. Lifecycle rules move objects between classes automatically.';
  objectStorage.explanation = 'Think of object storage like a coat check: you hand over the coat, get a ticket (key), and use the ticket to get it back.';
  const scope = topics.find((x) => x.id === tid('python', 'scope'))!;
  scope.notes = 'LEGB rule: Local, Enclosing, Global, Built-in.';
  scope.resources = [{ id: 'sample-rs-3', label: 'Textbook chapter 6', url: 'https://example.com/python-ch6' }];

  // Sessions and checkpoints over the past two weeks.
  const sessions: FocusSession[] = [];
  const checkpoints: Checkpoint[] = [];
  const addSession = (
    n: number,
    start: string,
    minutes: number,
    workspace: string,
    key: string,
    cp: Partial<Checkpoint> & { position: string; covered: string; nextAction: string; understanding: Understanding },
    resolved = false,
  ) => {
    const id = `sample-se-${sessions.length}`;
    const startedAt = iso(addDays(t, -n), start);
    const endedAt = new Date(Date.parse(startedAt) + minutes * 60_000).toISOString();
    const cpId = `sample-cp-${checkpoints.length}`;
    sessions.push({ id, workspaceId: `sample-ws-${workspace}`, topicId: tid(workspace, key), taskId: null, label: 'Focus session', objective: '', startedAt, endedAt, activeMinutes: minutes, notes: '', concepts: [], scheduleEntryId: null, checkpointId: cpId, sample: true });
    checkpoints.push({
      id: cpId,
      workspaceId: `sample-ws-${workspace}`,
      topicId: tid(workspace, key),
      taskId: null,
      sessionId: id,
      completed: '',
      unresolved: '',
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

  addSession(13, '18:35', 50, 'cloud', 'vms', { position: 'End of section video', covered: 'Instance families and sizing', completed: 'How to pick an instance size for a workload', nextAction: 'Start object storage', understanding: 'solid' }, true);
  addSession(12, '18:40', 40, 'python', 'loops', { position: 'Exercise set 4, question 6', covered: 'for and while loops, break and continue', completed: 'Looping over ranges and lists', unresolved: '', nextAction: 'Finish exercises 6–10', understanding: 'partial' }, true);
  addSession(8, '18:30', 45, 'python', 'functions', { position: 'Chapter 5 summary', covered: 'Parameters, default values, return', completed: 'Return vs print', nextAction: 'Start chapter 6 on scope', understanding: 'solid' }, true);
  addSession(6, '18:35', 55, 'cloud', 'object-storage', { position: 'Lesson 2.4, storage classes table', covered: 'Buckets, keys, object versioning', completed: 'How keys and buckets work', unresolved: 'Which storage class to use for rarely accessed backups, and how retrieval fees work', nextAction: 'Re-read the storage classes table and make a comparison note', understanding: 'shaky' });
  addSession(4, '18:45', 35, 'python', 'scope', { position: 'Chapter 6, p. 112', covered: 'Local vs global variables, the LEGB rule', completed: 'Why a function cannot change a global without the global keyword', unresolved: 'Closures: the enclosing scope example', nextAction: 'Re-read p. 112 example, then do exercises 6.1–6.3', understanding: 'partial' });
  addSession(2, '18:30', 52, 'cloud', 'block-file', { position: 'Video 3 of 5 at 06:40', covered: 'Block storage volumes, snapshots and how they attach to a single machine', completed: 'Block storage behaves like a hard drive for one machine', unresolved: 'When to choose file storage over block storage for a shared team drive', nextAction: 'Finish video 3, then do the comparison worksheet', resourceUrl: 'https://example.com/storage-videos', understanding: 'partial' });

  // Recurring schedule: completed past sessions, a few missed ones, and the coming week.
  const schedule: ScheduleEntry[] = [];
  const entry = (n: number, start: string, minutes: number, workspace: string, key: string, status: ScheduleEntry['status'], sessionIdx: number | null = null, importance: ScheduleEntry['importance'] = 'medium') => {
    const topic = topics.find((x) => x.id === tid(workspace, key))!;
    const id = `sample-sch-${schedule.length}`;
    schedule.push({
      id,
      date: addDays(t, n),
      start,
      durationMinutes: minutes,
      title: topic.title,
      workspaceId: `sample-ws-${workspace}`,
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
  entry(-8, '18:30', 45, 'python', 'functions', 'completed', 2);
  entry(-6, '18:30', 60, 'cloud', 'object-storage', 'completed', 3);
  entry(-4, '18:30', 45, 'python', 'scope', 'completed', 4);
  entry(-2, '18:30', 60, 'cloud', 'block-file', 'completed', 5);
  // Missed: the last few days slipped.
  entry(-1, '18:30', 60, 'cloud', 'iam-users', 'planned', null, 'high');
  entry(-1, '19:35', 25, 'python', 'scope', 'planned', null, 'low');
  // Ahead.
  entry(0, '18:30', 45, 'cloud', 'block-file', 'planned');
  entry(2, '18:30', 45, 'python', 'scope', 'planned');
  entry(3, '18:30', 45, 'cloud', 'iam-roles', 'planned', null, 'high');

  const tasks: Task[] = [
    { id: 'sample-tk-0', title: 'Finish the storage comparison worksheet', description: 'Block vs file vs object, one row per use case.', workspaceId: 'sample-ws-cloud', sectionId: null, topicId: tid('cloud', 'block-file'), priorityDate: null, importance: 'high', estimateMinutes: 40, dueDate: addDays(t, 2), status: 'open', createdAt: daysAgo(5), completedAt: null, sourceThoughtId: null, sample: true },
    { id: 'sample-tk-1', title: 'Exercises 6.1–6.3 on scope', description: '', workspaceId: 'sample-ws-python', sectionId: null, topicId: tid('python', 'scope'), priorityDate: null, importance: 'medium', estimateMinutes: 30, dueDate: addDays(t, 1), status: 'open', createdAt: daysAgo(4), completedAt: null, sourceThoughtId: null, sample: true },
    { id: 'sample-tk-2', title: 'Summarise storage classes in one page', description: 'For the review on object storage.', workspaceId: 'sample-ws-cloud', sectionId: null, topicId: tid('cloud', 'object-storage'), priorityDate: null, importance: 'medium', estimateMinutes: 30, dueDate: addDays(t, -1), status: 'open', createdAt: daysAgo(6), completedAt: null, sourceThoughtId: null, sample: true },
    { id: 'sample-tk-4', title: 'Renew bus card', description: '', workspaceId: null, sectionId: null, topicId: null, priorityDate: null, importance: 'medium', estimateMinutes: 15, dueDate: addDays(t, 3), status: 'open', createdAt: daysAgo(2), completedAt: null, sourceThoughtId: 'sample-th-3', sample: true },
    { id: 'sample-tk-5', title: 'Loops exercises 6–10', description: '', workspaceId: 'sample-ws-python', sectionId: null, topicId: tid('python', 'loops'), priorityDate: null, importance: 'medium', estimateMinutes: 30, dueDate: addDays(t, -9), status: 'done', createdAt: daysAgo(12), completedAt: daysAgo(10), sourceThoughtId: null, sample: true },
  ];

  const deadlines: Deadline[] = [
    { id: 'sample-dl-0', title: 'Cloud quiz 2: storage and identity', workspaceId: 'sample-ws-cloud', dueDate: addDays(t, 5), importance: 'high', done: false, createdAt: daysAgo(20), sample: true },
    { id: 'sample-dl-1', title: 'Python assignment 1', workspaceId: 'sample-ws-python', dueDate: addDays(t, 9), importance: 'medium', done: false, createdAt: daysAgo(20), sample: true },
  ];

  const thoughts: Thought[] = [
    { id: 'sample-th-0', title: 'Email lecturer about the quiz format', description: '', category: 'work', dueDate: addDays(t, 2), status: 'inbox', createdAt: daysAgo(2, '18:52'), capturedInSessionId: 'sample-se-5', taskId: null, sample: true },
    { id: 'sample-th-1', title: 'Look up archive storage retrieval times', description: 'Came up during object storage.', category: 'work', dueDate: null, status: 'inbox', createdAt: daysAgo(6, '19:10'), capturedInSessionId: 'sample-se-3', taskId: null, sample: true },
    { id: 'sample-th-2', title: 'Make flashcards for identity terms', description: 'Users, groups, roles, policies.', category: 'idea', dueDate: null, status: 'inbox', createdAt: daysAgo(4, '19:05'), capturedInSessionId: null, taskId: null, sample: true },
    { id: 'sample-th-3', title: 'Renew bus card', description: '', category: 'personal', dueDate: addDays(t, 3), status: 'scheduled', createdAt: daysAgo(2, '18:40'), capturedInSessionId: 'sample-se-5', taskId: 'sample-tk-4', sample: true },
    { id: 'sample-th-4', title: 'Buy printer ink', description: '', category: 'personal', dueDate: null, status: 'inbox', createdAt: daysAgo(1, '20:15'), capturedInSessionId: null, taskId: null, sample: true },
  ];


  // ---- General workspaces: not learning, no topics ----
  const gw = (key: string, title: string, tint: Workspace['tint'], description: string, goal: string, deadline: string | null, order: number, notes = ''): Workspace => ({
    id: `sample-ws-${key}`, title, kind: 'general', code: '', description, goal, deadline, notes, tint, archived: false, order, createdAt: daysAgo(30), updatedAt: daysAgo(1), sample: true,
  });
  workspaces.unshift(
    gw('site', 'Studio website', 'butter', 'Portfolio and enquiry page for a small design studio.', 'Launch before the end of the month', addDays(t, 18), 0, 'Colour palette is final. Fonts: one sans, one serif for headings only.'),
    gw('job', 'Find a new role', 'rose', 'Product design roles, remote or in Cape Town.', 'Three interviews by the end of next month', null, 1),
    gw('home', 'Home and life', 'sky', 'Errands and admin that keep piling up.', '', null, 2),
  );
  sections.push(
    { id: 'sample-sc-site-design', workspaceId: 'sample-ws-site', title: 'Design', order: 0, sample: true },
    { id: 'sample-sc-site-build', workspaceId: 'sample-ws-site', title: 'Build', order: 1, sample: true },
  );
  const tk = (n: number, title: string, ws: string | null, sectionId: string | null, importance: Task['importance'], minutes: number, due: number | null, extra: Partial<Task> = {}): Task => ({
    id: `sample-tk-${n}`, title, description: '', workspaceId: ws ? `sample-ws-${ws}` : null, sectionId, topicId: null, priorityDate: null, importance, estimateMinutes: minutes,
    dueDate: due === null ? null : addDays(t, due), status: 'open', createdAt: daysAgo(6), completedAt: null, sourceThoughtId: null, sample: true, ...extra,
  });
  tasks.push(
    tk(10, 'Homepage layout', 'site', 'sample-sc-site-design', 'high', 90, -3, { status: 'done', completedAt: daysAgo(1, '20:05') }),
    tk(11, 'Fix the mobile navigation', 'site', 'sample-sc-site-build', 'high', 60, 2, { description: 'Menu does not open on small screens.', priorityDate: t }),
    tk(12, 'Write the About page', 'site', 'sample-sc-site-design', 'medium', 45, 6),
    tk(13, 'Choose hosting', 'site', 'sample-sc-site-build', 'low', 20, null),
    tk(14, 'Update CV with the latest project', 'job', null, 'high', 40, 1, { priorityDate: t }),
    tk(15, 'Apply to three roles', 'job', null, 'medium', 90, 4),
    tk(16, 'Ask Sipho for a reference', 'job', null, 'medium', 10, null),
    tk(17, 'Book the dentist', 'home', null, 'low', 10, null),
    tk(18, 'Pay the electricity bill', 'home', null, 'medium', 10, 1),
  );
  deadlines.push({ id: 'sample-dl-2', title: 'Product designer application closes', workspaceId: 'sample-ws-job', dueDate: addDays(t, 6), importance: 'high', done: false, createdAt: daysAgo(8), sample: true });

  const addTaskSession = (n: number, start: string, minutes: number, taskId: string, label: string, workspaceId: string, cp: Partial<Checkpoint>) => {
    const id = `sample-se-${sessions.length}`;
    const startedAt = iso(addDays(t, -n), start);
    const endedAt = new Date(Date.parse(startedAt) + minutes * 60_000).toISOString();
    const cpId = `sample-cp-${checkpoints.length}`;
    sessions.push({ id, workspaceId, topicId: null, taskId, label, objective: '', startedAt, endedAt, activeMinutes: minutes, notes: '', concepts: [], scheduleEntryId: null, checkpointId: cpId, sample: true });
    checkpoints.push({ id: cpId, workspaceId, topicId: null, taskId, sessionId: id, position: '', covered: '', completed: '', unresolved: '', nextAction: '', understanding: 'unrated', resourceUrl: '', sessionDate: endedAt, durationMinutes: minutes, resolved: false, createdAt: endedAt, updatedAt: endedAt, sample: true, ...cp });
  };
  addTaskSession(4, '19:00', 70, 'sample-tk-10', 'Homepage layout', 'sample-ws-site', { covered: 'Hero, work grid and footer', completed: 'Grid breakpoints', nextAction: 'Finish the contact section', resolved: true });
  addTaskSession(1, '19:30', 55, 'sample-tk-11', 'Homepage and navigation', 'sample-ws-site', {
    position: 'Completed the homepage layout',
    covered: 'Homepage layout and the navigation component',
    completed: 'Homepage layout',
    unresolved: 'Mobile navigation is not working',
    nextAction: 'Fix the navigation component and test it on mobile',
  });
  addTaskSession(3, '12:15', 30, 'sample-tk-14', 'CV edits', 'sample-ws-job', { covered: 'Rewrote the summary and the last two roles', completed: 'Summary and role history', nextAction: 'Add the studio project with one clear result', position: 'Projects section' });
  const nowIdx = sessions.length;
  void nowIdx;
  schedule.push(
    { id: 'sample-sch-20', date: t, start: '20:00', durationMinutes: 45, title: 'Fix the mobile navigation', workspaceId: 'sample-ws-site', topicId: null, taskId: 'sample-tk-11', importance: 'high', status: 'planned', sessionId: null, origin: 'manual', replacedById: null, createdAt: daysAgo(1), sample: true },
    { id: 'sample-sch-21', date: addDays(t, 1), start: '18:30', durationMinutes: 40, title: 'Update CV with the latest project', workspaceId: 'sample-ws-job', topicId: null, taskId: 'sample-tk-14', importance: 'high', status: 'planned', sessionId: null, origin: 'manual', replacedById: null, createdAt: daysAgo(1), sample: true },
  );
  thoughts.push({ id: 'sample-th-5', title: 'Check footer link contrast', description: '', category: 'work', dueDate: null, status: 'inbox', createdAt: daysAgo(1, '19:50'), capturedInSessionId: 'sample-se-7', taskId: null, sample: true });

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

  return { workspaces, sections, topics, checkpoints, sessions, tasks, thoughts, schedule, deadlines, reflections, resets: [] };
}

export function sampleDatabase(now: Date = new Date()): Database {
  const base = emptyDatabase(now);
  return { ...base, ...buildSampleData(now), preferences: samplePreferences(), meta: { ...base.meta, sampleLoaded: true } };
}

/** Remove every sample record while keeping the learner's own data and preferences. */
export function withoutSample(db: Database): Database {
  const keep = <T extends { sample?: boolean; id: string }>(xs: T[]) => xs.filter((x) => !x.sample && !x.id.startsWith('sample-'));
  const workspaces = keep(db.workspaces);
  const workspaceIds = new Set(workspaces.map((c) => c.id));
  const topics = keep(db.topics).filter((t) => workspaceIds.has(t.workspaceId));
  const topicIds = new Set(topics.map((t) => t.id));
  const tasks = keep(db.tasks);
  const taskIds = new Set(tasks.map((t) => t.id));
  // The person's own records keep their history, so a real checkpoint that pointed at a sample item only loses the link.
  const relink = <T extends { workspaceId: string | null; topicId: string | null; taskId?: string | null }>(r: T): T => ({
    ...r,
    workspaceId: r.workspaceId && workspaceIds.has(r.workspaceId) ? r.workspaceId : null,
    topicId: r.topicId && topicIds.has(r.topicId) ? r.topicId : null,
    ...('taskId' in r ? { taskId: r.taskId && taskIds.has(r.taskId) ? r.taskId : null } : {}),
  });
  return {
    ...db,
    workspaces,
    sections: keep(db.sections).filter((m) => workspaceIds.has(m.workspaceId)),
    topics: topics.map((t) => ({ ...t, prerequisiteIds: t.prerequisiteIds.filter((p) => topicIds.has(p)) })),
    checkpoints: keep(db.checkpoints).map(relink),
    sessions: keep(db.sessions).map(relink),
    activeSession: db.activeSession ? relink(db.activeSession) : null,
    tasks: tasks.map((t) => ({ ...t, workspaceId: t.workspaceId && workspaceIds.has(t.workspaceId) ? t.workspaceId : null, topicId: t.topicId && topicIds.has(t.topicId) ? t.topicId : null })),
    thoughts: keep(db.thoughts),
    schedule: keep(db.schedule),
    deadlines: keep(db.deadlines),
    reflections: keep(db.reflections),
    meta: { ...db.meta, sampleLoaded: false },
  };
}

export function hasSampleData(db: Database): boolean {
  return db.workspaces.some((c) => c.sample) || db.thoughts.some((t) => t.sample) || db.tasks.some((t) => t.sample);
}
