// Guards for RESTART's positioning: it is for anyone who has fallen behind, not for one kind of person.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { NOW, baseDb, withWorkspace } from './helpers';
import { sampleDatabase } from '../src/lib/data/sample';
import { addTask, setPriority, updateTask, updateTopic } from '../src/lib/data/mutations';
import { nextAction, weekSummary } from '../src/lib/logic/insights';
import { plannableTasks, proposeWeek } from '../src/lib/logic/schedule';
import { findConflicts } from '../src/lib/logic/schedule';
import { addDays, startOfWeek, today } from '../src/lib/dates';
import type { Database } from '../src/lib/types';

const TODAY = today(NOW);

function withTasks(db: Database, specs: Array<{ title: string; due: number | null; minutes?: number; importance?: 'high' | 'medium' | 'low' }>): Database {
  let d = db;
  for (const s of specs) {
    d = addTask(d, { title: s.title, description: '', workspaceId: null, topicId: null, importance: s.importance ?? 'medium', estimateMinutes: s.minutes ?? 30, dueDate: s.due === null ? null : addDays(TODAY, s.due) }, NOW).db;
  }
  return d;
}

// ---------- Planner fills from tasks as well as topics ----------

test('filling a week plans tasks when there are no topics at all', () => {
  const db = withTasks(baseDb(), [{ title: 'Send the invoices', due: 2 }, { title: 'Prepare the agenda', due: 1 }]);
  const proposals = proposeWeek(db, [TODAY, addDays(TODAY, 1), addDays(TODAY, 2)], NOW);
  assert.ok(proposals.length >= 2, 'tasks alone are enough to fill free time');
  assert.deepEqual(proposals.slice(0, 2).map((p) => p.title), ['Prepare the agenda', 'Send the invoices'], 'soonest due date first');
  assert.ok(proposals.every((p) => p.taskId), 'every proposal points at its task');
});

test('today’s priorities come before tasks with a due date, and undated backlog is left alone', () => {
  let db = withTasks(baseDb(), [{ title: 'Due soon', due: 1 }, { title: 'My priority', due: 9 }, { title: 'Someday', due: null }]);
  const pri = db.tasks.find((t) => t.title === 'My priority')!;
  db = setPriority(db, pri.id, TODAY).db;
  assert.deepEqual(plannableTasks(db, NOW).map((t) => t.title), ['My priority', 'Due soon']);
});

test('a task gets only as many sessions as its estimate needs, and tasks already planned are skipped', () => {
  const db = withTasks(baseDb(), [{ title: 'Quick job', due: 1, minutes: 30 }]);
  const week = [0, 1, 2, 3, 4].map((n) => addDays(TODAY, n));
  const proposals = proposeWeek(db, week, NOW);
  assert.equal(proposals.length, 1, 'a 30 minute task needs one 45 minute session, not one per free slot');
  const planned = { ...db, schedule: [{ ...(proposals[0] as any), id: 'x', taskId: db.tasks[0].id, status: 'planned', sessionId: null, origin: 'auto', replacedById: null, createdAt: NOW.toISOString() }] } as unknown as Database;
  assert.equal(plannableTasks(planned, NOW).length, 0);
});

test('tasks and topics mix: tasks first, then the topic queue, with no conflicts', () => {
  const { db: d0 } = withWorkspace(baseDb(), 'Exam', ['Topic A', 'Topic B']);
  const db = withTasks(d0, [{ title: 'Send the invoices', due: 1 }]);
  const proposals = proposeWeek(db, [0, 1, 2, 3].map((n) => addDays(TODAY, n)), NOW);
  assert.equal(proposals[0].title, 'Send the invoices');
  assert.ok(proposals.some((p) => p.title === 'Topic A'));
  for (const p of proposals) assert.equal(findConflicts(db.schedule, p).length, 0);
});

// ---------- Progress counts tasks, not only topics ----------

test('the week summary counts completed tasks as well as topics', () => {
  let db = withTasks(baseDb(), [{ title: 'Done today', due: null }]);
  db = updateTask(db, db.tasks[0].id, { status: 'done', completedAt: NOW.toISOString() }, NOW);
  const s = weekSummary(db, startOfWeek(TODAY, 1), NOW);
  assert.equal(s.tasksCompleted, 1);
  assert.equal(s.topicsCompleted, 0);
});

// ---------- Today suggests what you chose before what is flagged for review ----------

test('a priority you chose outranks a topic marked for review', () => {
  const { db: d0, topicIds } = withWorkspace(baseDb(), 'Exam', ['Topic A']);
  let db = updateTopic(d0, topicIds[0], { status: 'needs_review' }, NOW);
  db = withTasks(db, [{ title: 'Send the invoices', due: 1 }]);
  db = setPriority(db, db.tasks[0].id, TODAY).db;
  const a = nextAction(db, NOW);
  assert.equal(a.kind, 'start_priority');
  assert.equal(a.title, 'Send the invoices');
});

// ---------- The sample shows many kinds of life, not mainly study ----------

test('the sample data is balanced across kinds of work', () => {
  const s = sampleDatabase(NOW);
  const learning = s.workspaces.filter((w) => w.kind === 'learning');
  assert.ok(s.workspaces.length >= 6, 'at least six workspaces');
  assert.equal(learning.length, 1, 'exactly one learning workspace');
  assert.ok(s.workspaces.filter((w) => w.kind === 'general').length >= 5);
  const tasksOutsideLearning = s.tasks.filter((t) => !learning.some((w) => w.id === t.workspaceId)).length;
  assert.ok(s.topics.length <= 8 && s.topics.length < tasksOutsideLearning / 2, 'topics never dominate');
  const spread = (ids: Array<string | null>) => new Set(ids.filter(Boolean)).size;
  assert.ok(spread(s.checkpoints.map((c) => c.workspaceId)) >= 5, 'saved places across at least five workspaces');
  assert.ok(spread(s.sessions.map((x) => x.workspaceId)) >= 5, 'focus sessions across at least five workspaces');
  assert.ok(spread(s.deadlines.map((d) => d.workspaceId)) >= 4, 'deadlines across at least four workspaces');
  const learningSessions = s.sessions.filter((x) => learning.some((w) => w.id === x.workspaceId)).length;
  assert.ok(learningSessions / s.sessions.length <= 0.34, 'at most a third of the sessions are learning');
  const text = JSON.stringify([s.tasks, s.thoughts, s.checkpoints, s.reflections, s.deadlines]);
  assert.ok(!/lecturer|quiz|flashcard|homework|assignment/i.test(text), 'no school wording outside the exam topics');
});

// ---------- Interface source stays free of student-only wording and banned punctuation ----------

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? sourceFiles(p) : /\.(tsx?)$/.test(p) ? [p] : [];
  });
}

test('interface source has no em dashes, interpuncts or student-only wording', () => {
  const root = path.resolve(import.meta.dirname, '../src');
  const problems: string[] = [];
  for (const file of sourceFiles(root)) {
    if (file.endsWith(path.join('data', 'migrate.ts'))) continue; // migrations must name the old keys
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // comments are not interface text
      if (/[—·]/.test(line)) problems.push(`${path.relative(root, file)}:${i + 1} dash or interpunct`);
      if (/\bstud(y|ying|ies|ent|ents)\b|\blecturer\b|\bsyllabus\b|\bhomework\b/i.test(line)) problems.push(`${path.relative(root, file)}:${i + 1} student-only wording`);
    });
  }
  assert.deepEqual(problems, []);
});
