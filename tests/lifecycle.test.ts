// The action lifecycle: capture, clarify, decide, act, review. Everything here is deterministic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NOW, baseDb, task as makeTask, withWorkspace } from './helpers';
import { sampleDatabase } from '../src/lib/data/sample';
import { SCHEMA_VERSION, migrateRaw } from '../src/lib/data/migrate';
import { parseDatabase } from '../src/lib/data/schema';
import { addScheduleEntries, addTask, addThought, completeMindReset, sortThought, updateTask, updateThought } from '../src/lib/data/mutations';
import { nextAction, weeklyOutcomes, workload } from '../src/lib/logic/insights';
import { ageInDays, parkedThoughts, reviewState, suggestOutcome, suggestWorkspace, thoughtsToSort } from '../src/lib/logic/sorting';
import { buildResetPlan, entriesForBlocks } from '../src/lib/logic/resetPlan';
import { entry } from './helpers';
import { addDays, startOfWeek, today } from '../src/lib/dates';
import type { Checkpoint, Database, FocusSession, Thought } from '../src/lib/types';

const TODAY = today(NOW);
const at10 = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

function park(db: Database, title: string, category: Thought['category'] = 'work', daysAgo = 0): { db: Database; id: string } {
  const r = addThought(db, { title, description: '', category, dueDate: null }, at10(-daysAgo));
  return { db: r.db, id: r.thought.id };
}

// ---------- Schema v3 ----------

test('schema v3: older thoughts gain outcome fields without losing anything', () => {
  const old = {
    version: 2,
    thoughts: [
      { id: 'a', title: 'Open one', description: '', category: 'work', dueDate: null, status: 'inbox', createdAt: NOW.toISOString(), capturedInSessionId: null, taskId: null },
      { id: 'b', title: 'Made a task', description: '', category: 'work', dueDate: null, status: 'scheduled', createdAt: NOW.toISOString(), capturedInSessionId: null, taskId: 't1' },
      { id: 'c', title: 'Done one', description: '', category: 'idea', dueDate: null, status: 'done', createdAt: NOW.toISOString(), capturedInSessionId: null, taskId: null },
    ],
  };
  const { data, from } = migrateRaw(old, []);
  assert.equal(from, 2);
  assert.equal(data.version, SCHEMA_VERSION);
  assert.equal(SCHEMA_VERSION, 3);
  const th = (data.thoughts as Array<Record<string, unknown>>).map((t) => [t.id, t.outcome, t.workspaceId, t.reviewOn]);
  assert.deepEqual(th, [['a', null, null, null], ['b', 'task', null, null], ['c', 'done', null, null]]);
  const parsed = parseDatabase(old);
  assert.equal(parsed.db.thoughts.length, 3);
  assert.equal(parsed.db.thoughts[0].status, 'inbox');
});

// ---------- Sorting ----------

test('sorting: a thought becomes a task and the sort can be undone exactly', () => {
  const { db: d0, id } = park(baseDb(), 'Email the accountant');
  const r = sortThought(d0, id, { kind: 'task', task: { title: 'Email the accountant', description: '', workspaceId: null, topicId: null, importance: 'medium', estimateMinutes: 15, dueDate: addDays(TODAY, 2) } }, NOW);
  const th = r.db.thoughts[0];
  assert.equal(th.status, 'scheduled');
  assert.equal(th.outcome, 'task');
  assert.ok(th.resolvedAt);
  assert.equal(r.db.tasks.length, 1);
  assert.equal(r.db.tasks[0].sourceThoughtId, id);
  const back = r.undo(r.db);
  assert.equal(back.tasks.length, 0);
  assert.equal(back.thoughts[0].status, 'inbox');
  assert.equal(back.thoughts[0].outcome, null);
});

test('sorting: an idea gets a first step and, if chosen, a block in the plan', () => {
  const { db: d0, id } = park(baseDb(), 'Offer a care plan', 'idea');
  const slot = { date: addDays(TODAY, 1), start: '18:00', durationMinutes: 30, title: 'x', workspaceId: null, topicId: null, importance: 'medium' as const, status: 'planned' as const, sessionId: null, origin: 'manual' as const, replacedById: null };
  const r = sortThought(d0, id, { kind: 'explore', step: 'List three clients who might want it', dueDate: null, slot }, NOW);
  assert.equal(r.db.thoughts[0].outcome, 'explore');
  assert.equal(r.db.tasks[0].title, 'List three clients who might want it');
  assert.equal(r.db.schedule.length, 1);
  assert.equal(r.db.schedule[0].title, 'List three clients who might want it');
  assert.equal(r.db.schedule[0].taskId, r.db.tasks[0].id);
  const back = r.undo(r.db);
  assert.equal(back.schedule.length, 0);
  assert.equal(back.tasks.length, 0);
});

test('sorting: deciding records the decision and an optional follow up', () => {
  const { db: d0, id } = park(baseDb(), 'Raise my rates?', 'choice');
  const r = sortThought(d0, id, { kind: 'decide', decision: 'Yes, 10 percent from January.', followUp: { title: 'Email clients the new rates', dueDate: addDays(TODAY, 5) } }, NOW);
  assert.equal(r.db.thoughts[0].outcome, 'decided');
  assert.equal(r.db.thoughts[0].status, 'done');
  assert.equal(r.db.thoughts[0].decision, 'Yes, 10 percent from January.');
  assert.equal(r.db.tasks.length, 1);
  assert.equal(thoughtsToSort(r.db, NOW).length, 0);
  assert.equal(r.undo(r.db).tasks.length, 0);
});

test('sorting: decide by and look again later hide a thought until its day, then bring it back', () => {
  const { db: d0, id } = park(baseDb(), 'Which provider?', 'choice');
  const r = sortThought(d0, id, { kind: 'decideBy', date: addDays(TODAY, 5) }, NOW);
  assert.equal(thoughtsToSort(r.db, NOW).length, 0);
  assert.equal(parkedThoughts(r.db, NOW).length, 1);
  assert.equal(thoughtsToSort(r.db, at10(2)).length,  0, 'still waiting three days out');
  assert.equal(thoughtsToSort(r.db, at10(3)).length, 1, 'a choice returns two days before its decide-by day');
  const l = sortThought(d0, id, { kind: 'later', date: addDays(TODAY, 7) }, NOW);
  assert.equal(thoughtsToSort(l.db, at10(6)).length, 0);
  assert.equal(thoughtsToSort(l.db, at10(7)).length, 1);
});

test('sorting: releasing removes a thought on purpose and Undo puts it back where it was', () => {
  let { db, id } = park(baseDb(), 'First');
  const second = park(db, 'Second');
  db = second.db;
  const r = sortThought(db, id, { kind: 'release' }, NOW);
  assert.equal(r.db.thoughts.length, 1);
  const back = r.undo(r.db);
  assert.deepEqual(back.thoughts.map((t) => t.id), db.thoughts.map((t) => t.id));
});

test('sorting: linking to a workspace keeps the thought in the inbox', () => {
  const { db: d0, workspaceId } = withWorkspace(baseDb(), 'Exam', ['A']);
  const { db, id } = park(d0, 'Check the syllabus');
  const r = sortThought(db, id, { kind: 'link', workspaceId }, NOW);
  assert.equal(r.db.thoughts[0].workspaceId, workspaceId);
  assert.equal(r.db.thoughts[0].status, 'inbox');
});

test('sorting: an unknown thought changes nothing', () => {
  const db = baseDb();
  assert.equal(sortThought(db, 'nope', { kind: 'release' }, NOW).db, db);
});

// ---------- Review and suggestions ----------

test('the inbox asks for a review only when it needs one', () => {
  let db = baseDb();
  assert.equal(reviewState(db, NOW).due, false);
  for (let i = 0; i < 4; i++) db = park(db, `Thought ${i}`).db;
  assert.equal(reviewState(db, NOW).due, false, 'four fresh thoughts are fine');
  db = park(db, 'Fifth').db;
  assert.equal(reviewState(db, NOW).due, true);
  const old = park(baseDb(), 'Old one', 'work', 9).db;
  assert.equal(reviewState(old, NOW).due, true);
  assert.match(reviewState(old, NOW).reason, /9 days/);
  const ch = sortThought(park(baseDb(), 'Choose', 'choice').db, park(baseDb(), 'x').id, { kind: 'release' }, NOW);
  void ch;
  const c0 = park(baseDb(), 'Pick one', 'choice');
  const c1 = sortThought(c0.db, c0.id, { kind: 'decideBy', date: addDays(TODAY, 1) }, NOW).db;
  const soon = reviewState(c1, at10(0));
  assert.equal(soon.decisionsDue, 1);
  assert.equal(soon.due, true);
});

test('suggested outcomes follow the kind of thought and say why', () => {
  const idea = park(baseDb(), 'A video', 'idea').db.thoughts[0];
  assert.equal(suggestOutcome(idea, NOW).outcome, 'explore');
  const stale = park(baseDb(), 'A video', 'idea', 20).db.thoughts[0];
  assert.equal(suggestOutcome(stale, NOW).outcome, 'later');
  assert.match(suggestOutcome(stale, NOW).why, /20 days/);
  const choice = park(baseDb(), 'Which?', 'choice').db.thoughts[0];
  assert.equal(suggestOutcome(choice, NOW).outcome, 'decide');
  const job = park(baseDb(), 'Buy ink', 'personal').db.thoughts[0];
  assert.equal(suggestOutcome(job, NOW).outcome, 'task');
  assert.equal(ageInDays(stale, NOW), 20);
});

test('a workspace is suggested from a shared word, never guessed', () => {
  const { db: d0, workspaceId } = withWorkspace(baseDb(), 'Certification exam', ['A']);
  const hit = park(d0, 'Book the exam centre').db.thoughts[0];
  assert.equal(suggestWorkspace(d0, hit)?.workspaceId, workspaceId);
  const miss = park(d0, 'Buy printer ink').db.thoughts[0];
  assert.equal(suggestWorkspace(d0, miss), null);
});

// ---------- Recommendations ----------

const open = (db: Database, over: Parameters<typeof makeTask>[0]) => ({ ...db, tasks: [...db.tasks, makeTask(over)] });
const checkpoint = (over: Partial<Checkpoint>): Checkpoint => ({
  id: 'cp1', workspaceId: null, topicId: null, taskId: null, sessionId: 'se0', position: 'Step 3', covered: '', completed: '', unresolved: '', nextAction: 'Send the draft', understanding: 'unrated',
  resourceUrl: '', sessionDate: at10(-9).toISOString(), durationMinutes: 30, resolved: false, createdAt: at10(-9).toISOString(), updatedAt: at10(-9).toISOString(), ...over,
});

test('recommendations: work due tomorrow outranks a saved place from last week, and says why', () => {
  let db = open(baseDb(), { id: 'due', title: 'Send the quote', dueDate: addDays(TODAY, 1), estimateMinutes: 30 });
  db = { ...db, checkpoints: [checkpoint({})] };
  const a = nextAction(db, NOW);
  assert.equal(a.title, 'Send the quote');
  assert.ok(a.because.some((b) => /due tomorrow/i.test(b)), a.because.join(' | '));
  assert.ok(a.because.some((b) => /free today/.test(b)), 'effort is compared with free time');
});

test('recommendations: overdue beats important-but-undated, and a chosen priority beats ordinary work', () => {
  let db = open(baseDb(), { id: 'late', title: 'Pay the supplier', dueDate: addDays(TODAY, -2) });
  db = open(db, { id: 'imp', title: 'Think about strategy', importance: 'high' });
  assert.equal(nextAction(db, NOW).title, 'Pay the supplier');
  let p = open(baseDb(), { id: 'p1', title: 'Chosen one', priorityDate: TODAY });
  p = open(p, { id: 'p2', title: 'Another', dueDate: addDays(TODAY, 5) });
  const a = nextAction(p, NOW);
  assert.equal(a.title, 'Chosen one');
  assert.equal(a.kind, 'start_priority');
});

test('recommendations: undated, unimportant tasks do not crowd out everything else', () => {
  const db = open(baseDb(), { id: 'x', title: 'Someday job' });
  const a = nextAction(db, NOW);
  assert.equal(a.kind, 'start_task', 'still offered when nothing else exists');
  const withCp = { ...db, checkpoints: [checkpoint({ id: 'cp2', sessionDate: at10(-1).toISOString() })] };
  assert.equal(nextAction(withCp, NOW).kind, 'continue_checkpoint');
});

test('recommendations: a long task is flagged when it will not fit the time left today', () => {
  const db = open(baseDb(), { id: 'big', title: 'Write the report', importance: 'high', estimateMinutes: 240 });
  const a = nextAction(db, NOW);
  assert.match(a.note ?? '', /more than the 90/);
});

test('recommendations: a block starting within 90 minutes is honoured, a later one competes', () => {
  const db0 = baseDb();
  const soon = entry({ date: TODAY, start: '11:00', title: 'Client call prep' });
  const withSoon = addScheduleEntries(db0, [soon]);
  assert.equal(nextAction(withSoon, NOW).kind, 'start_planned');
  const evening = entry({ date: TODAY, start: '18:00', title: 'Evening block' });
  let db = addScheduleEntries(open(db0, { id: 'urgent', title: 'File the return', dueDate: TODAY }), [evening]);
  assert.equal(nextAction(db, NOW).title, 'File the return', 'due today beats an evening block');
  db = addScheduleEntries(db0, [evening]);
  assert.equal(nextAction(db, NOW).title, 'Evening block');
});

test('recommendations: "Not today" removes a suggestion without changing any data', () => {
  let db = open(baseDb(), { id: 'a', title: 'First', dueDate: addDays(TODAY, 1) });
  db = open(db, { id: 'b', title: 'Second', dueDate: addDays(TODAY, 3) });
  const before = JSON.stringify(db);
  const a = nextAction(db, NOW);
  assert.equal(a.title, 'First');
  assert.equal(a.alternatives[0].title, 'Second');
  const b = nextAction(db, NOW, { skip: [a.key] });
  assert.equal(b.title, 'Second');
  assert.equal(JSON.stringify(db), before);
});

test('recommendations: at most two distinct alternatives, and the result is repeatable', () => {
  let db = baseDb();
  for (let i = 0; i < 5; i++) db = open(db, { id: `t${i}`, title: `Task ${i}`, dueDate: addDays(TODAY, i + 1) });
  const a = nextAction(db, NOW);
  assert.ok(a.alternatives.length <= 2);
  assert.ok(!a.alternatives.some((x) => x.key === a.key));
  assert.deepEqual(nextAction(db, NOW), a);
});

test('recommendations: a choice due soon is surfaced, and settling it removes it', () => {
  const c = park(baseDb(), 'Which payment provider?', 'choice');
  const db = sortThought(c.db, c.id, { kind: 'decideBy', date: TODAY }, NOW).db;
  const a = nextAction(db, NOW);
  assert.equal(a.kind, 'decide_choice');
  assert.equal(a.thoughtId, c.id);
  const settled = sortThought(db, c.id, { kind: 'decide', decision: 'Stripe' }, NOW).db;
  assert.notEqual(nextAction(settled, NOW).kind, 'decide_choice');
});

test('recommendations: more due this week than free time points to catch-up with the numbers', () => {
  let db = baseDb();
  for (let i = 0; i < 4; i++) db = open(db, { id: `w${i}`, title: `Big ${i}`, dueDate: addDays(TODAY, 2), estimateMinutes: 240 });
  const w = workload(db, NOW);
  assert.ok(w && w.over && w.neededMinutes === 960);
  assert.match(w!.message, /Something needs to move/);
  const a = nextAction(db, NOW);
  assert.ok(a.because.some((b) => /due in the next seven days/.test(b)) || a.alternatives.some((x) => x.kind === 'catch_up') || a.kind === 'catch_up');
  assert.equal(workload(baseDb(), NOW)?.over, false);
});

// ---------- Outcome insights ----------

test('outcomes count what resolved, not what was captured', () => {
  const ws = startOfWeek(TODAY, 1);
  let db = baseDb();
  // a commitment completed
  db = addTask(db, { title: 'Send invoice', description: '', workspaceId: null, topicId: null, importance: 'medium', estimateMinutes: 20, dueDate: TODAY }, NOW).db;
  db = updateTask(db, db.tasks[0].id, { status: 'done', completedAt: NOW.toISOString() }, NOW);
  // an undated, unprioritised task is not a commitment
  db = addTask(db, { title: 'Tidy desk', description: '', workspaceId: null, topicId: null, importance: 'low', estimateMinutes: 10, dueDate: null }, NOW).db;
  db = updateTask(db, db.tasks[1].id, { status: 'done', completedAt: NOW.toISOString() }, NOW);
  // a decision
  const c = park(db, 'Pick a printer', 'choice');
  db = sortThought(c.db, c.id, { kind: 'decide', decision: 'The cheaper one' }, NOW).db;
  // an idea explored: first step done
  const i = park(db, 'A demo video', 'idea');
  const sorted = sortThought(i.db, i.id, { kind: 'explore', step: 'Outline the script', dueDate: null }, NOW);
  db = updateTask(sorted.db, sorted.taskId as string, { status: 'done', completedAt: NOW.toISOString() }, NOW);
  // thoughts merely captured do not count
  db = park(db, 'Just a thought').db;
  const o = weeklyOutcomes(db, ws, NOW);
  assert.equal(o.commitmentsCompleted, 1);
  assert.equal(o.decisionsResolved, 1);
  assert.equal(o.ideasExplored, 1);
  assert.equal(o.thoughtsSorted, 2);
  assert.equal(o.waiting.toSort, 1);
});

test('outcomes: interrupted work resumed and plans recovered', () => {
  const ws = startOfWeek(TODAY, 1);
  let db = baseDb();
  db = addTask(db, { title: 'Finish proposal', description: '', workspaceId: null, topicId: null, importance: 'medium', estimateMinutes: 45, dueDate: null }, NOW).db;
  const tk = db.tasks[0].id;
  const stoppedAt = new Date(NOW.getTime() - 2 * 86_400_000);
  const resumedAt = new Date(NOW.getTime() - 3_600_000);
  const session = (id: string, startedAt: Date): FocusSession => ({ id, workspaceId: null, topicId: null, taskId: tk, label: 'Proposal', objective: '', startedAt: startedAt.toISOString(), endedAt: new Date(startedAt.getTime() + 1_800_000).toISOString(), activeMinutes: 30, notes: '', concepts: [], scheduleEntryId: null, checkpointId: null });
  db = { ...db, sessions: [session('s1', stoppedAt), session('s2', resumedAt)], checkpoints: [checkpoint({ id: 'c1', taskId: tk, sessionId: 's1', sessionDate: stoppedAt.toISOString() })] };
  assert.equal(weeklyOutcomes(db, ws, NOW).workResumed, 1);
  const rec = entry({ date: TODAY, start: '18:00', origin: 'catchup', createdAt: NOW.toISOString() });
  const rec2 = entry({ date: TODAY, start: '19:00', origin: 'catchup', createdAt: NOW.toISOString() });
  assert.equal(weeklyOutcomes(addScheduleEntries(db, [rec, rec2]), ws, NOW).plansRecovered, 1, 'one approval is one recovery');
});

// ---------- Mind reset becomes a plan ----------

test('reset result: nothing is scheduled until the person approves', () => {
  const r = completeMindReset(baseDb(), {
    tasks: [{ title: 'Call the bank', today: true }, { title: 'Book the dentist', today: true }, { title: 'Sort receipts', today: false }],
    choices: [{ title: 'Switch accountant?' }, { title: 'New laptop?', settle: { step: 'Check the warranty', dueDate: addDays(TODAY, 2) } }],
    ideas: [{ title: 'Podcast' }, { title: 'Photo walk', begin: { date: addDays(TODAY, 1), start: '18:00', durationMinutes: 30 } }],
    releasedCount: 2,
  }, NOW);
  assert.equal(r.created.focusTasks.length, 2);
  assert.equal(r.created.otherTasks.length, 1);
  assert.equal(r.created.choices[1].step?.title, 'Check the warranty');
  assert.equal(r.created.ideas[1].step?.title, 'Begin: Photo walk');
  assert.equal(r.db.thoughts.find((t) => t.title === 'Photo walk')?.outcome, 'explore');
  const scheduledBefore = r.db.schedule.length;
  const plan = buildResetPlan(r.db, r.created, NOW);
  assert.equal(r.db.schedule.length, scheduledBefore, 'building the plan changes nothing');
  assert.equal(plan.blocks.length, 2);
  assert.equal(plan.canWait.length, 1);
  assert.ok(plan.next.because.length > 0);
  assert.match(plan.fit, /fit/);
  const approved = addScheduleEntries(r.db, entriesForBlocks(plan.blocks, NOW));
  assert.equal(approved.schedule.length, scheduledBefore + 2);
  // the two blocks never overlap each other
  const [a, b] = approved.schedule.slice(-2);
  assert.ok(a.date !== b.date || a.start !== b.start);
  assert.equal(r.db.resets[0].released, 2, 'only the number released is kept');
  assert.equal(r.db.thoughts.length, 4, 'released worries create no records');
});

test('reset result: without availability the plan says so instead of inventing times', () => {
  const db0 = { ...baseDb(), preferences: { ...baseDb().preferences, availability: [] } };
  const r = completeMindReset(db0, { tasks: [{ title: 'Call the bank', today: true }], choices: [], ideas: [], releasedCount: 0 }, NOW);
  const plan = buildResetPlan(r.db, r.created, NOW);
  assert.equal(plan.blocks.length, 0);
  assert.equal(plan.unplaced.length, 1);
  assert.match(plan.fit, /Settings/);
});

// ---------- Sample data shows the lifecycle ----------

test('the sample data includes parked, decided and waiting thoughts, and a decision due soon', () => {
  const s = sampleDatabase(NOW);
  assert.ok(s.thoughts.some((t) => t.outcome === 'decided' && t.decision));
  assert.ok(s.thoughts.some((t) => t.status === 'inbox' && t.reviewOn && t.reviewOn > TODAY), 'one is parked until later');
  assert.ok(s.thoughts.some((t) => t.category === 'choice' && t.decideBy), 'one choice has a decide-by day');
  assert.ok(thoughtsToSort(s, NOW).length >= 5);
  assert.equal(parkedThoughts(s, NOW).length >= 1, true);
  const o = weeklyOutcomes(s, startOfWeek(TODAY, 1), NOW);
  assert.ok(o.waiting.toSort >= 5);
  assert.ok(updateThought(s, 'sample-th-0', { title: 'x' }, NOW).thoughts.find((t) => t.id === 'sample-th-0')?.updatedAt === NOW.toISOString());
});
