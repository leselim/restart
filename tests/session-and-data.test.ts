import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseDb, NOW, withWorkspace } from './helpers';
import { elapsedMs, endSession, isUnattended, pauseSession, reopenSession, resumeSession, timerState, trimToLastActivity } from '../src/lib/logic/session';
import { addThought, convertThought, createsCycle, deleteSection, addSection, finishSession, moveTopic, startSession, suggestedStatus, updateTopic } from '../src/lib/data/mutations';
import { createRepository, memoryDriver, STORAGE_KEY } from '../src/lib/data/repository';
import { parseDatabase } from '../src/lib/data/schema';
import { sampleDatabase, withoutSample } from '../src/lib/data/sample';
import { latestCheckpoint, nextAction } from '../src/lib/logic/insights';

const plus = (ms: number) => new Date(NOW.getTime() + ms);
const MIN = 60_000;

function started() {
  const c = withWorkspace(baseDb(), 'Workspace', ['Topic A', 'Topic B']);
  const db = startSession(c.db, { workspaceId: c.workspaceId, topicId: c.topicIds[0], taskId: null, label: 'Focus', objective: '', timerMinutes: 25, scheduleEntryId: null }, NOW);
  return { ...c, db };
}

// ---------- Timing ----------

test('elapsed time comes from timestamps and excludes pauses', () => {
  let s = started().db.activeSession!;
  assert.equal(elapsedMs(s, plus(10 * MIN)), 10 * MIN);
  s = pauseSession(s, plus(10 * MIN));
  assert.equal(elapsedMs(s, plus(40 * MIN)), 10 * MIN, 'frozen while paused, however long');
  s = resumeSession(s, plus(40 * MIN));
  assert.equal(elapsedMs(s, plus(45 * MIN)), 15 * MIN);
  const t = timerState(s, plus(45 * MIN))!;
  assert.equal(t.remainingMs, 10 * MIN);
  assert.equal(t.done, false);
});

test('a session survives serialisation (refresh) with its clock intact', () => {
  const { db } = started();
  const repo = createRepository(memoryDriver(), () => NOW);
  repo.save(db);
  const reloaded = repo.load().db.activeSession!;
  assert.equal(elapsedMs(reloaded, plus(7 * MIN)), 7 * MIN);
});

test('ending freezes the clock; going back counts the form time as paused', () => {
  let s = started().db.activeSession!;
  s = endSession(s, plus(20 * MIN));
  assert.equal(elapsedMs(s, plus(30 * MIN)), 20 * MIN);
  s = reopenSession(s, plus(30 * MIN));
  assert.equal(elapsedMs(s, plus(35 * MIN)), 25 * MIN);
});

test('a forgotten session can be trimmed to the last activity', () => {
  const s = started().db.activeSession!;
  assert.equal(isUnattended(s, plus(5 * MIN)), false);
  assert.equal(isUnattended(s, plus(3 * 60 * MIN)), true);
  const trimmed = trimToLastActivity(s);
  assert.equal(elapsedMs(trimmed, plus(3 * 60 * MIN)), 0);
});

// ---------- Checkpoints ----------

test('finishing writes one session and one checkpoint, and updates the topic position', () => {
  const { db, topicIds } = started();
  const r = finishSession(db, { covered: 'Intro', completed: 'Basics', unresolved: '', position: 'p. 12', nextAction: 'Read p. 13', understanding: 'partial', status: 'in_progress', createFollowUp: true }, plus(30 * MIN))!;
  assert.equal(r.db.sessions.length, 1);
  assert.equal(r.db.checkpoints.length, 1);
  assert.equal(r.db.activeSession, null);
  assert.equal(r.session.activeMinutes, 30);
  assert.equal(r.db.topics.find((t) => t.id === topicIds[0])!.position, 'p. 12');
  assert.equal(r.followUp, null, 'no follow-up when nothing is unclear');
  assert.equal(finishSession(r.db, { covered: '', completed: '', unresolved: '', position: '', nextAction: '', understanding: 'partial', status: 'in_progress', createFollowUp: false }), null, 'cannot finish twice');
});

test('unclear understanding is never suggested as completed, and creates a follow-up task', () => {
  const { db, topicIds } = started();
  const topic = db.topics.find((t) => t.id === topicIds[0]);
  assert.equal(suggestedStatus(topic, { unresolved: 'Closures', understanding: 'partial' }, []), 'needs_review');
  assert.equal(suggestedStatus(topic, { unresolved: '', understanding: 'solid' }, [{ id: 'c', label: 'x', level: 'needs_work' }]), 'needs_review');
  assert.equal(suggestedStatus(topic, { unresolved: '', understanding: 'solid' }, []), 'in_progress');
  const r = finishSession(db, { covered: '', completed: '', unresolved: 'Closures confuse me', position: 'p. 3', nextAction: '', understanding: 'shaky', status: 'needs_review', createFollowUp: true }, plus(5 * MIN))!;
  assert.ok(r.followUp);
  assert.equal(r.db.topics.find((t) => t.id === topicIds[0])!.status, 'needs_review');
});

test('switching workspaces never overwrites another workspace’s place', () => {
  const a = withWorkspace(baseDb(), 'Workspace A', ['A1']);
  const b = withWorkspace(a.db, 'Workspace B', ['B1']);
  let db = startSession(b.db, { workspaceId: a.workspaceId, topicId: a.topicIds[0], taskId: null, label: '', objective: '', timerMinutes: null, scheduleEntryId: null }, NOW);
  db = finishSession(db, { covered: '', completed: '', unresolved: '', position: 'A: p. 5', nextAction: '', understanding: 'partial', status: 'in_progress', createFollowUp: false }, plus(MIN))!.db;
  db = startSession(db, { workspaceId: b.workspaceId, topicId: b.topicIds[0], taskId: null, label: '', objective: '', timerMinutes: null, scheduleEntryId: null }, plus(2 * MIN));
  db = finishSession(db, { covered: '', completed: '', unresolved: '', position: 'B: video 2', nextAction: '', understanding: 'partial', status: 'in_progress', createFollowUp: false }, plus(3 * MIN))!.db;
  assert.equal(latestCheckpoint(db, { workspaceId: a.workspaceId })!.position, 'A: p. 5');
  assert.equal(latestCheckpoint(db, { workspaceId: b.workspaceId })!.position, 'B: video 2');
});

test('only one session at a time', () => {
  const { db, workspaceId, topicIds } = started();
  const again = startSession(db, { workspaceId, topicId: topicIds[1], taskId: null, label: '', objective: '', timerMinutes: null, scheduleEntryId: null }, plus(MIN));
  assert.equal(again.activeSession!.topicId, topicIds[0]);
});

// ---------- Learning structure ----------

test('topics reorder across section boundaries and deleting a section keeps its topics', () => {
  const c = withWorkspace(baseDb(), 'C', ['A', 'B']);
  const { db: withM2, section: m2 } = addSection(c.db, c.workspaceId, 'Second');
  let db = moveTopic(withM2, c.topicIds[1], 1);
  assert.equal(db.topics.find((t) => t.id === c.topicIds[1])!.sectionId, m2.id);
  db = deleteSection(db, m2.id);
  assert.equal(db.topics.length, 2);
  assert.ok(db.topics.every((t) => t.sectionId === c.sectionId));
});

test('prerequisite cycles are prevented', () => {
  const c = withWorkspace(baseDb(), 'C', ['A', 'B']);
  const db = updateTopic(c.db, c.topicIds[1], { prerequisiteIds: [c.topicIds[0]] });
  assert.equal(createsCycle(db.topics, c.topicIds[0], c.topicIds[1]), true);
  const after = updateTopic(db, c.topicIds[0], { prerequisiteIds: [c.topicIds[1]] });
  assert.deepEqual(after.topics.find((t) => t.id === c.topicIds[0])!.prerequisiteIds, []);
});

test('completing a topic records when; reopening clears it', () => {
  const c = withWorkspace(baseDb(), 'C', ['A']);
  let db = updateTopic(c.db, c.topicIds[0], { status: 'completed' }, NOW);
  assert.ok(db.topics[0].completedAt);
  db = updateTopic(db, c.topicIds[0], { status: 'needs_review' }, NOW);
  assert.equal(db.topics[0].completedAt, null);
});

test('a parked thought converts into a task with a planned slot', () => {
  const { db: d0, thought } = addThought(baseDb(), { title: 'Email tutor', description: '', category: 'work', dueDate: null }, NOW);
  const r = convertThought(d0, thought.id, { title: 'Email tutor', description: '', workspaceId: null, topicId: null, importance: 'medium', estimateMinutes: 15, dueDate: null }, { date: '2026-10-22', start: '18:00', durationMinutes: 15, title: 'Email tutor', workspaceId: null, topicId: null, importance: 'medium', status: 'planned', sessionId: null, origin: 'manual', replacedById: null }, NOW);
  assert.equal(r.db.thoughts[0].status, 'scheduled');
  assert.equal(r.db.thoughts[0].taskId, r.task.id);
  assert.equal(r.entry!.taskId, r.task.id);
});

// ---------- Persistence ----------

test('repository round-trips and keeps unreadable data instead of destroying it', () => {
  const driver = memoryDriver({ [STORAGE_KEY]: '{not json' });
  const repo = createRepository(driver, () => NOW);
  const r = repo.load();
  assert.equal(r.fresh, true);
  assert.equal(r.problems.length, 1);
  assert.ok(Object.keys(driver.dump()).some((k) => k.startsWith('restart.recovered.')));
});

test('malformed records are dropped individually; dangling references are cleaned', () => {
  const sample = sampleDatabase(NOW);
  const raw = JSON.parse(JSON.stringify(sample));
  raw.topics.push({ id: 'broken', title: '' }); // invalid
  raw.topics.push({ ...raw.topics[0] }); // duplicate id
  raw.checkpoints.push({ ...raw.checkpoints[0], id: 'orphan', topicId: 'does-not-exist' });
  raw.workspaces[0].tint = 'neon'; // bad enum falls back
  const { db, dropped } = parseDatabase(raw, NOW);
  assert.equal(dropped, 2);
  assert.equal(db.topics.length, sample.topics.length);
  // History is never dropped over a dangling link; the link is cleared instead.
  assert.equal(db.checkpoints.find((c) => c.id === 'orphan')?.topicId, null);
  assert.equal(db.workspaces[0].tint, 'sky');
});

test('version 0 data is migrated', () => {
  const sample = sampleDatabase(NOW);
  const v0: Record<string, unknown> = { ...JSON.parse(JSON.stringify(sample)), version: undefined, parkingLot: sample.thoughts, thoughts: undefined };
  const { db } = parseDatabase(v0, NOW);
  assert.equal(db.thoughts.length, sample.thoughts.length);
});

test('import rejects files that are not RESTART exports', () => {
  const repo = createRepository(memoryDriver(), () => NOW);
  assert.equal(repo.importJson('nope').ok, false);
  assert.equal(repo.importJson('{"hello":1}').ok, false);
  const exported = repo.exportJson(sampleDatabase(NOW));
  const r = repo.importJson(exported);
  assert.ok(r.ok && r.db.workspaces.length === 7);
});

test('sample data is flagged and removable without touching the person’s own data', () => {
  const sample = sampleDatabase(NOW);
  const mine = withWorkspace(sample, 'My own workspace', ['Mine']);
  const cleaned = withoutSample(mine.db);
  assert.deepEqual(cleaned.workspaces.map((c) => c.title), ['My own workspace']);
  assert.equal(cleaned.topics.length, 1);
  assert.equal(cleaned.schedule.length, 0);
  assert.equal(cleaned.checkpoints.length, 0);
});

// ---------- Next action ----------

test('next action: an open session comes first, and every suggestion explains itself', () => {
  const { db } = started();
  assert.equal(nextAction(db, NOW).kind, 'resume_session');
  const sample = sampleDatabase(NOW);
  const k = nextAction(sample, NOW).kind;
  assert.ok(['start_planned', 'continue_checkpoint', 'start_priority', 'start_task'].includes(k), k);
  const a = nextAction(sample, NOW);
  assert.ok(a.because.length >= 1 && a.reason.length > 0, 'a reason is always given');
  const empty = baseDb();
  assert.equal(nextAction(empty, NOW).kind, 'add_material');
});
