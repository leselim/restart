// Realistic sample data, generated relative to "now" so the story always reads correctly. One person with a lot on:
// a product launch, a client website, business admin, a job search, a personal project, a certification exam and
// everyday errands. Only the exam uses topics and understanding; everything else is tasks. There is a fresh
// checkpoint, missed sessions, an open question and deadlines coming up.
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

/** [key, title, status, understanding, position, prerequisite keys, estimate minutes, days ago it was completed] */
type TopicSeed = [key: string, title: string, status: TopicStatus, understanding: Understanding, position?: string, prereqs?: string[], minutes?: number, completedDaysAgo?: number];

const EXAM_SECTIONS: Array<{ title: string; topics: TopicSeed[] }> = [
  {
    title: 'Foundations',
    topics: [
      ['lifecycle', 'The project lifecycle', 'completed', 'solid', '', [], 45, 25],
      ['stakeholders', 'Stakeholders and communication', 'completed', 'partial', '', [], 45, 12],
      ['scope', 'Scope and requirements', 'completed', 'solid', '', ['lifecycle'], 45, 4],
    ],
  },
  {
    title: 'Planning and delivery',
    topics: [
      ['scheduling', 'Scheduling and the critical path', 'in_progress', 'partial', 'Chapter 7, critical path example', ['scope'], 60],
      ['budgeting', 'Budgets and earned value', 'needs_review', 'shaky', 'Earned value table', ['scope'], 60],
      ['risk', 'Risk management', 'not_started', 'unrated', '', ['scope'], 45],
      ['quality', 'Quality and change control', 'not_started', 'unrated', '', ['risk'], 45],
      ['closing', 'Closing a project', 'not_started', 'unrated', '', [], 30],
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
    workingOn: 'A product launch, a client website and business admin',
    goals: ['Launch the new feature on time', 'Hand over the client website', 'Find a part-time role', 'Pass the certification exam'],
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

  // ---- Workspaces ----
  const ws = (key: string, title: string, kind: Workspace['kind'], tint: Workspace['tint'], description: string, goal: string, deadline: string | null, order: number, extra: Partial<Workspace> = {}): Workspace => ({
    id: `sample-ws-${key}`, title, kind, code: '', description, goal, deadline, notes: '', tint, archived: false, order, createdAt: daysAgo(30), updatedAt: daysAgo(1), sample: true, ...extra,
  });
  const workspaces: Workspace[] = [
    ws('launch', 'Product launch', 'general', 'lavender', 'Bring the new booking feature to customers.', 'Launch on the agreed date', addDays(t, 16), 0, { notes: 'Launch date agreed with the team. Support needs a briefing a week before.' }),
    ws('client', 'Client website', 'general', 'butter', 'Marketing site for a small design studio.', 'Hand over by the end of the month', addDays(t, 18), 1, { notes: 'Colour palette is final. One sans typeface throughout.' }),
    ws('admin', 'Business admin', 'general', 'mint', 'Invoices, tax and renewals that keep the business running.', '', null, 2),
    ws('job', 'Find a new role', 'general', 'rose', 'A part-time design lead role, remote or in Cape Town.', 'Three interviews by the end of next month', null, 3),
    ws('project', 'Gran’s 80th photo book', 'general', 'sky', 'A printed book of family photos for the party.', 'Order the proof two weeks before', addDays(t, 25), 4),
    ws('exam', 'Certification exam', 'learning', 'lavender', 'Project management certification, taken in a testing centre.', '', addDays(t, 26), 5, { code: 'EXM' }),
    ws('home', 'Home and life', 'general', 'butter', 'Errands and admin that keep piling up.', '', null, 6),
  ];
  const sections: Section[] = [
    { id: 'sample-sc-launch-prepare', workspaceId: 'sample-ws-launch', title: 'Prepare', order: 0, sample: true },
    { id: 'sample-sc-launch-announce', workspaceId: 'sample-ws-launch', title: 'Announce', order: 1, sample: true },
    { id: 'sample-sc-client-design', workspaceId: 'sample-ws-client', title: 'Design', order: 0, sample: true },
    { id: 'sample-sc-client-build', workspaceId: 'sample-ws-client', title: 'Build', order: 1, sample: true },
  ];

  // ---- Exam topics (the one learning workspace) ----
  const topics: Topic[] = [];
  const tid = (key: string) => `sample-tp-exam-${key}`;
  EXAM_SECTIONS.forEach((m, mi) => {
    const sectionId = `sample-sc-exam-${mi}`;
    sections.push({ id: sectionId, workspaceId: 'sample-ws-exam', title: m.title, order: mi, sample: true });
    m.topics.forEach(([key, title, status, understanding, position = '', prereqs = [], minutes = 45, completedDaysAgo], ti) => {
      topics.push({
        id: tid(key), workspaceId: 'sample-ws-exam', sectionId, title, status, understanding, position, notes: '', explanation: '', resources: [],
        prerequisiteIds: prereqs.map(tid), estimateMinutes: minutes, order: ti,
        completedAt: status === 'completed' ? daysAgo(completedDaysAgo ?? 20) : null,
        createdAt: daysAgo(40), updatedAt: daysAgo(status === 'completed' ? 4 : 2), sample: true,
      });
    });
  });
  const topic = (key: string) => topics.find((x) => x.id === tid(key))!;
  topic('budgeting').notes = 'Earned value compares work done with work planned. Cost variance = earned value minus actual cost.';
  topic('scheduling').notes = 'The critical path is the longest chain of dependent tasks. Float is how long a task can slip without moving the end date.';
  topic('scheduling').resources = [{ id: 'sample-rs-1', label: 'Course notes, chapter 7', url: 'https://example.com/exam-notes-ch7' }];

  // ---- Sessions and checkpoints ----
  const sessions: FocusSession[] = [];
  const checkpoints: Checkpoint[] = [];
  type Target = { workspace: string; topic?: string; task?: string; label?: string };
  const addSession = (
    n: number,
    start: string,
    minutes: number,
    target: Target,
    cp: Partial<Checkpoint>,
  ): string => {
    const id = `sample-se-${sessions.length}`;
    const startedAt = iso(addDays(t, -n), start);
    const endedAt = new Date(Date.parse(startedAt) + minutes * 60_000).toISOString();
    const cpId = `sample-cp-${checkpoints.length}`;
    const workspaceId = `sample-ws-${target.workspace}`;
    const topicId = target.topic ? tid(target.topic) : null;
    const taskId = target.task ? `sample-tk-${target.task}` : null;
    sessions.push({ id, workspaceId, topicId, taskId, label: target.label ?? 'Focus session', objective: '', startedAt, endedAt, activeMinutes: minutes, notes: '', concepts: [], scheduleEntryId: null, checkpointId: cpId, sample: true });
    checkpoints.push({
      id: cpId, workspaceId, topicId, taskId, sessionId: id, position: '', covered: '', completed: '', unresolved: '', nextAction: '', understanding: 'unrated', resourceUrl: '',
      sessionDate: endedAt, durationMinutes: minutes, resolved: false, createdAt: endedAt, updatedAt: endedAt, sample: true, ...cp,
    });
    return id;
  };

  const sLifecycle = addSession(13, '18:35', 50, { workspace: 'exam', topic: 'lifecycle' }, { position: 'End of chapter 2', covered: 'The five phases and how they overlap', completed: 'Mapping each phase to a real project', nextAction: 'Start stakeholders', understanding: 'solid', resolved: true });
  addSession(9, '12:30', 45, { workspace: 'launch', task: '20', label: 'Agree the launch date' }, { covered: 'Dependencies between design, build and support', completed: 'Launch date agreed with the team', nextAction: 'Turn the date into a checklist', resolved: true });
  const sBudget = addSession(6, '18:35', 55, { workspace: 'exam', topic: 'budgeting' }, { position: 'Earned value table', covered: 'Planned value, earned value and actual cost', completed: 'How to read a cost variance', unresolved: 'When to use estimate at completion rather than the original budget', nextAction: 'Redo the earned value table from scratch and write a one page summary', understanding: 'shaky' });
  addSession(7, '20:00', 40, { workspace: 'project', task: '40', label: 'Collect photos' }, { position: 'Waiting on Uncle Themba’s folder', covered: 'Asked cousins and aunts for their best photos', completed: 'Photos from two of the four family branches', unresolved: 'Two branches have not replied yet', nextAction: 'Send a reminder message to both branches' });
  const sHome = addSession(4, '19:00', 70, { workspace: 'client', task: '10', label: 'Homepage layout' }, { covered: 'Hero, work grid and footer', completed: 'Grid breakpoints', nextAction: 'Finish the contact section', resolved: true });
  const sAdmin = addSession(5, '17:45', 35, { workspace: 'admin', task: '30', label: 'Send outstanding invoices' }, { position: 'Invoice 5 of 7', covered: 'Checked every open invoice against the work delivered', completed: 'Sent four of seven invoices', unresolved: 'Three clients need updated purchase order numbers', nextAction: 'Email the three clients to ask for purchase order numbers' });
  addSession(3, '12:15', 30, { workspace: 'job', task: '14', label: 'CV edits' }, { position: 'Projects section', covered: 'Rewrote the summary and the last two roles', completed: 'Summary and role history', nextAction: 'Add the studio project with one clear result' });
  addSession(2, '17:30', 50, { workspace: 'launch', task: '21', label: 'Launch checklist' }, { position: 'Section 3, billing flows', covered: 'Went through the checklist with the booking flows open', completed: 'Sections 1 and 2 signed off', unresolved: 'Waiting for finance to confirm the refund wording', nextAction: 'Send the refund question to finance, then continue with section 3' });
  const sSchedule = addSession(2, '18:30', 52, { workspace: 'exam', topic: 'scheduling' }, { position: 'Chapter 7, critical path example', covered: 'Forward and backward pass on a small network', completed: 'Finding the critical path by hand', unresolved: 'How float is calculated when two paths share a task', nextAction: 'Finish the worked example, then do the practice questions', understanding: 'partial', resourceUrl: 'https://example.com/exam-notes-ch7' });
  addSession(1, '19:30', 55, { workspace: 'client', task: '11', label: 'Homepage and navigation' }, { position: 'Completed the homepage layout', covered: 'Homepage layout and the navigation component', completed: 'Homepage layout', unresolved: 'Mobile navigation is not working', nextAction: 'Fix the navigation component and test it on a phone' });

  // ---- Planner ----
  const schedule: ScheduleEntry[] = [];
  const entry = (n: number, start: string, minutes: number, title: string, target: Target, status: ScheduleEntry['status'], sessionId: string | null = null, importance: ScheduleEntry['importance'] = 'medium', origin: ScheduleEntry['origin'] = 'manual') => {
    const id = `sample-sch-${schedule.length}`;
    schedule.push({
      id, date: addDays(t, n), start, durationMinutes: minutes, title, workspaceId: `sample-ws-${target.workspace}`,
      topicId: target.topic ? tid(target.topic) : null, taskId: target.task ? `sample-tk-${target.task}` : null,
      importance, status, sessionId, origin, replacedById: null, createdAt: daysAgo(14), sample: true,
    });
    const s = sessions.find((x) => x.id === sessionId);
    if (s) s.scheduleEntryId = id;
  };
  entry(-13, '18:30', 45, 'The project lifecycle', { workspace: 'exam', topic: 'lifecycle' }, 'completed', sLifecycle, 'medium', 'auto');
  entry(-6, '18:30', 60, 'Budgets and earned value', { workspace: 'exam', topic: 'budgeting' }, 'completed', sBudget, 'medium', 'auto');
  entry(-5, '17:30', 40, 'Send outstanding invoices', { workspace: 'admin', task: '30' }, 'completed', sAdmin);
  entry(-4, '19:00', 75, 'Homepage layout', { workspace: 'client', task: '10' }, 'completed', sHome);
  entry(-2, '18:30', 60, 'Scheduling and the critical path', { workspace: 'exam', topic: 'scheduling' }, 'completed', sSchedule, 'medium', 'auto');
  // Missed: the last day slipped.
  entry(-1, '18:30', 45, 'Finish sending invoices', { workspace: 'admin', task: '30' }, 'planned', null, 'high');
  entry(-1, '19:35', 25, 'Redo the earned value table', { workspace: 'exam', topic: 'budgeting' }, 'planned', null, 'low');
  // Ahead.
  entry(0, '18:30', 30, 'Prepare the team meeting agenda', { workspace: 'launch', task: '22' }, 'planned', null, 'high');
  entry(0, '20:00', 45, 'Fix the mobile navigation', { workspace: 'client', task: '11' }, 'planned', null, 'high');
  entry(1, '18:30', 40, 'Update CV with the latest project', { workspace: 'job', task: '14' }, 'planned', null, 'high');
  entry(2, '18:30', 45, 'Scheduling and the critical path', { workspace: 'exam', topic: 'scheduling' }, 'planned', null, 'medium', 'auto');
  entry(3, '18:30', 60, 'Finish the launch checklist', { workspace: 'launch', task: '21' }, 'planned', null, 'high');
  entry(5, '18:30', 60, 'Prepare the VAT return', { workspace: 'admin', task: '31' }, 'planned', null, 'high');

  // ---- Tasks ----
  const tk = (n: number, title: string, workspace: string | null, sectionId: string | null, importance: Task['importance'], minutes: number, due: number | null, extra: Partial<Task> = {}): Task => ({
    id: `sample-tk-${n}`, title, description: '', workspaceId: workspace ? `sample-ws-${workspace}` : null, sectionId, topicId: null, priorityDate: null, importance, estimateMinutes: minutes,
    dueDate: due === null ? null : addDays(t, due), status: 'open', createdAt: daysAgo(6), completedAt: null, sourceThoughtId: null, sample: true, ...extra,
  });
  const tasks: Task[] = [
    // Client website
    tk(10, 'Homepage layout', 'client', 'sample-sc-client-design', 'high', 90, -3, { status: 'done', completedAt: daysAgo(1, '20:05') }),
    tk(11, 'Fix the mobile navigation', 'client', 'sample-sc-client-build', 'high', 60, 2, { description: 'Menu does not open on small screens.', priorityDate: t }),
    tk(12, 'Write the About page', 'client', 'sample-sc-client-design', 'medium', 45, 6),
    tk(13, 'Choose hosting', 'client', 'sample-sc-client-build', 'low', 20, null),
    tk(15, 'Collect the client’s feedback', 'client', null, 'medium', 30, 5),
    // Job search
    tk(14, 'Update CV with the latest project', 'job', null, 'high', 40, 1),
    tk(16, 'Apply to three roles', 'job', null, 'medium', 90, 4),
    tk(17, 'Ask Sipho for a reference', 'job', null, 'medium', 10, null),
    // Product launch
    tk(20, 'Confirm the launch date with the team', 'launch', 'sample-sc-launch-prepare', 'high', 30, -9, { status: 'done', completedAt: daysAgo(9, '13:15') }),
    tk(21, 'Finish the launch checklist', 'launch', 'sample-sc-launch-prepare', 'high', 60, 3),
    tk(22, 'Prepare the team meeting agenda', 'launch', 'sample-sc-launch-prepare', 'high', 30, 1, { priorityDate: t }),
    tk(23, 'Decide the wording on the pricing page', 'launch', 'sample-sc-launch-prepare', 'high', 30, 3, { description: 'Two options from marketing. Pick one and tell them.' }),
    tk(24, 'Draft the announcement email', 'launch', 'sample-sc-launch-announce', 'medium', 45, 8),
    tk(25, 'Brief customer support', 'launch', 'sample-sc-launch-announce', 'medium', 30, 9),
    // Business admin
    tk(30, 'Send outstanding invoices', 'admin', null, 'high', 45, -1, { description: 'Three still need purchase order numbers.', priorityDate: t }),
    tk(31, 'Prepare the VAT return', 'admin', null, 'high', 60, 6),
    tk(32, 'Renew business insurance', 'admin', null, 'medium', 20, 12),
    tk(33, 'Reconcile the bank statement', 'admin', null, 'low', 40, null),
    // Photo book
    tk(40, 'Collect photos from the family', 'project', null, 'medium', 40, 5),
    tk(41, 'Choose a printer and a size', 'project', null, 'medium', 30, 10),
    tk(42, 'Write the captions', 'project', null, 'low', 60, 18),
    // Exam
    tk(50, 'Do the critical path practice questions', 'exam', null, 'medium', 40, 2, { topicId: tid('scheduling') }),
    tk(51, 'Summarise earned value in one page', 'exam', null, 'medium', 30, -1, { topicId: tid('budgeting') }),
    // Home
    tk(60, 'Book the dentist', 'home', null, 'low', 10, null),
    tk(61, 'Pay the electricity bill', 'home', null, 'medium', 10, 1),
    tk(62, 'Renew the car licence disc', null, null, 'medium', 15, 3, { sourceThoughtId: 'sample-th-3' }),
  ];

  const deadlines: Deadline[] = [
    { id: 'sample-dl-0', title: 'VAT return due', workspaceId: 'sample-ws-admin', dueDate: addDays(t, 6), importance: 'high', done: false, createdAt: daysAgo(20), sample: true },
    { id: 'sample-dl-1', title: 'Launch date', workspaceId: 'sample-ws-launch', dueDate: addDays(t, 16), importance: 'high', done: false, createdAt: daysAgo(9), sample: true },
    { id: 'sample-dl-2', title: 'Part-time role application closes', workspaceId: 'sample-ws-job', dueDate: addDays(t, 6), importance: 'high', done: false, createdAt: daysAgo(8), sample: true },
    { id: 'sample-dl-3', title: 'Hand over the website', workspaceId: 'sample-ws-client', dueDate: addDays(t, 18), importance: 'medium', done: false, createdAt: daysAgo(20), sample: true },
    { id: 'sample-dl-4', title: 'Certification exam', workspaceId: 'sample-ws-exam', dueDate: addDays(t, 26), importance: 'high', done: false, createdAt: daysAgo(30), sample: true },
  ];

  const th = (n: number, title: string, category: Thought['category'], extra: Partial<Thought> = {}): Thought => ({
    id: `sample-th-${n}`, title, description: '', category, dueDate: null, status: 'inbox', createdAt: daysAgo(2, '18:52'), capturedInSessionId: null, taskId: null, workspaceId: null, reviewOn: null, decideBy: null, outcome: null, decision: '', resolvedAt: null, updatedAt: daysAgo(2, '18:52'), sample: true, ...extra,
  });
  const thoughts: Thought[] = [
    th(0, 'Ask finance about the refund wording', 'work', { dueDate: addDays(t, 2), capturedInSessionId: 'sample-se-7' }),
    th(1, 'Check how long the printer needs for a proof', 'work', { description: 'Came up while collecting photos.', createdAt: daysAgo(7, '20:25'), capturedInSessionId: 'sample-se-3' }),
    th(2, 'A two minute demo video for launch day', 'idea', { createdAt: daysAgo(4, '19:05') }),
    th(3, 'Renew the car licence disc', 'personal', { status: 'scheduled', outcome: 'task', resolvedAt: daysAgo(1, '08:10'), dueDate: addDays(t, 3), createdAt: daysAgo(2, '18:40'), taskId: 'sample-tk-62' }),
    th(4, 'Buy printer ink', 'personal', { createdAt: daysAgo(1, '20:15') }),
    th(5, 'Should I raise my rates for new clients?', 'choice', { createdAt: daysAgo(3, '21:10'), decideBy: addDays(t, 2), reviewOn: addDays(t, 2), workspaceId: 'sample-ws-client' }),
    th(6, 'Check footer link contrast on the client site', 'work', { createdAt: daysAgo(1, '19:50'), capturedInSessionId: 'sample-se-9' }),
    th(7, 'Offer a monthly care plan to website clients', 'idea', { createdAt: daysAgo(9, '17:30') }),
    th(8, 'Look into co-working space near the studio', 'idea', { createdAt: daysAgo(12, '09:15'), reviewOn: addDays(t, 14) }),
    th(9, 'Which payment provider for the booking feature?', 'choice', { status: 'done', outcome: 'decided', decision: 'Use the provider the team already has an account with. Revisit after launch.', resolvedAt: daysAgo(2, '14:20'), createdAt: daysAgo(6, '10:00'), workspaceId: 'sample-ws-launch' }),
  ];

  const lastWeek = addDays(startOfWeek(t, 1), -7);
  const reflections: Reflection[] = [
    {
      id: 'sample-rf-0',
      weekStart: lastWeek,
      wentWell: 'Agreed the launch date with the team and kept two evening sessions on the website.',
      gotInTheWay: 'Invoices and admin took all of Thursday, and a client call ran long.',
      nextWeek: 'Do admin in one short block on Monday so it stops spilling into the rest of the week.',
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

/** Remove every sample record while keeping the person's own data and preferences. */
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
