import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseDb, NOW, withCourse } from './helpers';
import { elapsedMs, endSession, isUnattended, pauseSession, reopenSession, resumeSession, timerState, trimToLastActivity } from '../src/lib/logic/session';
import { addThought, convertThought, createsCycle, deleteModule, addModule, finishSession, moveTopic, startSession, suggestedStatus, updateTopic } from '../src/lib/data/mutations';
import { createRepository, memoryDriver, STORAGE_KEY } from '../src/lib/data/repository';
import { parseDatabase } from '../src/lib/data/schema';
import { sampleDatabase, withoutSample } from '../src/lib/data/sample';
import { latestCheckpoint, nextAction } from '../src/lib/logic/insights';

const plus = (ms: number) => new Date(NOW.getTime() + ms);
const MIN = 60_000;

function started() {
  const c = withCourse(baseDb(), 'Course', ['Topic A', 'Topic B']);
  const db = startSession(c.db, { courseId: c.courseId, topicId: c.topicIds[0], task: 'Study', objective: '', timerMinutes: 25, scheduleEntryId: null }, NOW);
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
  const r = finishSession(db, { covered: 'Intro', understood: 'Basics', confusing: '', position: 'p. 12', nextAction: 'Read p. 13', understanding: 'partial', status: 'in_progress', createFollowUp: true }, plus(30 * MIN))!;
  assert.equal(r.db.sessions.length, 1);
  assert.equal(r.db.checkpoints.length, 1);
  assert.equal(r.db.activeSession, null);
  assert.equal(r.session.activeMinutes, 30);
  assert.equal(r.db.topics.find((t) => t.id === topicIds[0])!.position, 'p. 12');
  assert.equal(r.followUp, null, 'no follow-up when nothing is unclear');
  assert.equal(finishSession(r.db, { covered: '', understood: '', confusing: '', position: '', nextAction: '', understanding: 'partial', status: 'in_progress', createFollowUp: false }), null, 'cannot finish twice');
});

test('unclear understanding is never suggested as completed, and creates a follow-up task', () => {
  const { db, topicIds } = started();
  const topic = db.topics.find((t) => t.id === topicIds[0]);
  assert.equal(suggestedStatus(topic, { confusing: 'Closures', understanding: 'partial' }, []), 'needs_review');
  assert.equal(suggestedStatus(topic, { confusing: '', understanding: 'solid' }, [{ id: 'c', label: 'x', level: 'needs_work' }]), 'needs_review');
  assert.equal(suggestedStatus(topic, { confusing: '', understanding: 'solid' }, []), 'in_progress');
  const r = finishSession(db, { covered: '', understood: '', confusing: 'Closures confuse me', position: 'p. 3', nextAction: '', understanding: 'shaky', status: 'needs_review', createFollowUp: true }, plus(5 * MIN))!;
  assert.ok(r.followUp);
  assert.equal(r.db.topics.find((t) => t.id === topicIds[0])!.status, 'needs_review');
});

test('switching courses never overwrites another course’s place', () => {
  const a = withCourse(baseDb(), 'Course A', ['A1']);
  const b = withCourse(a.db, 'Course B', ['B1']);
  let db = startSession(b.db, { courseId: a.courseId, topicId: a.topicIds[0], task: '', objective: '', timerMinutes: null, scheduleEntryId: null }, NOW);
  db = finishSession(db, { covered: '', understood: '', confusing: '', position: 'A: p. 5', nextAction: '', understanding: 'partial', status: 'in_progress', createFollowUp: false }, plus(MIN))!.db;
  db = startSession(db, { courseId: b.courseId, topicId: b.topicIds[0], task: '', objective: '', timerMinutes: null, scheduleEntryId: null }, plus(2 * MIN));
  db = finishSession(db, { covered: '', understood: '', confusing: '', position: 'B: video 2', nextAction: '', understanding: 'partial', status: 'in_progress', createFollowUp: false }, plus(3 * MIN))!.db;
  assert.equal(latestCheckpoint(db, { courseId: a.courseId })!.position, 'A: p. 5');
  assert.equal(latestCheckpoint(db, { courseId: b.courseId })!.position, 'B: video 2');
});

test('only one session at a time', () => {
  const { db, courseId, topicIds } = started();
  const again = startSession(db, { courseId, topicId: topicIds[1], task: '', objective: '', timerMinutes: null, scheduleEntryId: null }, plus(MIN));
  assert.equal(again.activeSession!.topicId, topicIds[0]);
});

// ---------- Learning structure ----------

test('topics reorder across module boundaries and deleting a module keeps its topics', () => {
  const c = withCourse(baseDb(), 'C', ['A', 'B']);
  const { db: withM2, module: m2 } = addModule(c.db, c.courseId, 'Second');
  let db = moveTopic(withM2, c.topicIds[1], 1);
  assert.equal(db.topics.find((t) => t.id === c.topicIds[1])!.moduleId, m2.id);
  db = deleteModule(db, m2.id);
  assert.equal(db.topics.length, 2);
  assert.ok(db.topics.every((t) => t.moduleId === c.moduleId));
});

test('prerequisite cycles are prevented', () => {
  const c = withCourse(baseDb(), 'C', ['A', 'B']);
  const db = updateTopic(c.db, c.topicIds[1], { prerequisiteIds: [c.topicIds[0]] });
  assert.equal(createsCycle(db.topics, c.topicIds[0], c.topicIds[1]), true);
  const after = updateTopic(db, c.topicIds[0], { prerequisiteIds: [c.topicIds[1]] });
  assert.deepEqual(after.topics.find((t) => t.id === c.topicIds[0])!.prerequisiteIds, []);
});

test('completing a topic records when; reopening clears it', () => {
  const c = withCourse(baseDb(), 'C', ['A']);
  let db = updateTopic(c.db, c.topicIds[0], { status: 'completed' }, NOW);
  assert.ok(db.topics[0].completedAt);
  db = updateTopic(db, c.topicIds[0], { status: 'needs_review' }, NOW);
  assert.equal(db.topics[0].completedAt, null);
});

test('a parked thought converts into a task with a planned slot', () => {
  const { db: d0, thought } = addThought(baseDb(), { title: 'Email tutor', description: '', category: 'study', dueDate: null }, NOW);
  const r = convertThought(d0, thought.id, { title: 'Email tutor', description: '', kind: 'study', courseId: null, topicId: null, importance: 'medium', estimateMinutes: 15, dueDate: null }, { date: '2026-10-22', start: '18:00', durationMinutes: 15, title: 'Email tutor', courseId: null, topicId: null, importance: 'medium', status: 'planned', sessionId: null, origin: 'manual', replacedById: null }, NOW);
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
  raw.courses[0].tint = 'neon'; // bad enum falls back
  const { db, dropped } = parseDatabase(raw, NOW);
  assert.equal(dropped, 2);
  assert.equal(db.topics.length, sample.topics.length);
  assert.ok(!db.checkpoints.some((c) => c.id === 'orphan'));
  assert.equal(db.courses[0].tint, 'sky');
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
  assert.ok(r.ok && r.db.courses.length === 3);
});

test('sample data is flagged and removable without touching the learner’s own data', () => {
  const sample = sampleDatabase(NOW);
  const mine = withCourse(sample, 'My own course', ['Mine']);
  const cleaned = withoutSample(mine.db);
  assert.deepEqual(cleaned.courses.map((c) => c.title), ['My own course']);
  assert.equal(cleaned.topics.length, 1);
  assert.equal(cleaned.schedule.length, 0);
  assert.equal(cleaned.checkpoints.length, 0);
});

// ---------- Next action ----------

test('next action: open session first, then today’s plan, then the latest checkpoint', () => {
  const { db } = started();
  assert.equal(nextAction(db, NOW).kind, 'resume_session');
  const sample = sampleDatabase(NOW);
  const k = nextAction(sample, NOW).kind;
  assert.ok(k === 'start_planned' || k === 'continue_checkpoint', k);
  const empty = baseDb();
  assert.equal(nextAction(empty, NOW).kind, 'add_material');
});
