import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { baseDb, NOW, withWorkspace } from './helpers';
import {
  MAX_PRIORITIES,
  addSection,
  addTask,
  createWorkspace,
  deleteTask,
  deleteWorkspace,
  finishSession,
  prioritiesFor,
  saveCheckpoint,
  setPriority,
  startSession,
} from '../src/lib/data/mutations';
import { endSession } from '../src/lib/logic/session';
import { createRepository, memoryDriver } from '../src/lib/data/repository';
import { parseDatabase } from '../src/lib/data/schema';
import { SCHEMA_VERSION } from '../src/lib/data/migrate';
import { latestCheckpoint } from '../src/lib/logic/insights';
import { today, at } from '../src/lib/dates';

const task = (workspaceId: string | null, title = 'Write the brief') => ({ title, description: '', workspaceId, topicId: null, importance: 'medium' as const, estimateMinutes: 30, dueDate: null });

test('a general workspace needs no sections and accepts tasks straight away', () => {
  const { db, workspace, section } = createWorkspace(baseDb(), { title: 'Job search', tint: 'mint' }, NOW);
  assert.equal(workspace.kind, 'general');
  assert.equal(section, null);
  const r = addTask(db, task(workspace.id), NOW);
  assert.equal(r.task.sectionId, null);
  assert.equal(r.db.tasks.length, 1);
});

test('sections are optional and tasks may sit in one', () => {
  const { db, workspace } = createWorkspace(baseDb(), { title: 'Website', tint: 'sky' }, NOW);
  const { db: withSection, section } = addSection(db, workspace.id, 'Launch');
  const r = addTask(withSection, { ...task(workspace.id), sectionId: section.id }, NOW);
  assert.equal(r.task.sectionId, section.id);
});

test('a task can exist with no workspace at all', () => {
  const r = addTask(baseDb(), task(null, 'Renew passport photos'), NOW);
  assert.equal(r.task.workspaceId, null);
});

test('learning workspaces keep topics and a first section', () => {
  const { db, topicIds, sectionId } = withWorkspace(baseDb(), 'Python', ['Loops', 'Functions']);
  assert.equal(db.topics.length, 2);
  assert.ok(db.sections.some((s) => s.id === sectionId));
  assert.equal(topicIds.length, 2);
});

test('a focus session needs no workspace and never completes a task', () => {
  const t = addTask(baseDb(), task(null, 'Plan the move'), NOW);
  let db = startSession(t.db, { workspaceId: null, topicId: null, taskId: t.task.id, label: 'Plan the move', objective: '', timerMinutes: 25, scheduleEntryId: null }, NOW);
  assert.ok(db.activeSession);
  const wrap = { ...db.activeSession!, ...endSession(db.activeSession!, at('2026-10-21', '10:30')) };
  db = { ...db, activeSession: wrap };
  const r = finishSession(db, { covered: 'Listed rooms', completed: '', unresolved: '', position: 'Kitchen', nextAction: 'Book the van', understanding: 'unrated', status: 'not_started', createFollowUp: false }, at('2026-10-21', '10:30'))!;
  assert.equal(r.db.tasks.find((x) => x.id === t.task.id)!.status, 'open');
  assert.equal(r.checkpoint!.taskId, t.task.id);
  assert.equal(r.checkpoint!.workspaceId, null);
});

test('finishing with every field empty saves the time but no checkpoint', () => {
  let db = startSession(baseDb(), { workspaceId: null, topicId: null, taskId: null, label: 'Admin', objective: '', timerMinutes: null, scheduleEntryId: null }, NOW);
  db = { ...db, activeSession: { ...db.activeSession!, ...endSession(db.activeSession!, at('2026-10-21', '10:20')) } };
  const r = finishSession(db, { covered: '', completed: '', unresolved: '', position: '', nextAction: '', understanding: 'unrated', status: 'not_started', createFollowUp: false }, at('2026-10-21', '10:20'))!;
  assert.equal(r.checkpoint, null);
  assert.equal(r.db.sessions.length, 1);
  assert.equal(r.db.checkpoints.length, 0);
});

test('a place can be saved without a timed session, and empty places are refused', () => {
  const { db, workspace } = createWorkspace(baseDb(), { title: 'Home', tint: 'rose' }, NOW);
  assert.equal(saveCheckpoint(db, { workspaceId: workspace.id }, NOW), null);
  const r = saveCheckpoint(db, { workspaceId: workspace.id, position: 'Painted the hall', nextAction: 'Second coat' }, NOW)!;
  assert.equal(latestCheckpoint(r.db, { workspaceId: workspace.id })!.nextAction, 'Second coat');
});

test('history survives deleting the task or workspace it belonged to', () => {
  const { db: d0, workspace } = createWorkspace(baseDb(), { title: 'Home', tint: 'rose' }, NOW);
  const t = addTask(d0, task(workspace.id, 'Paint'), NOW);
  const cp = saveCheckpoint(t.db, { workspaceId: workspace.id, taskId: t.task.id, position: 'Hall' }, NOW)!;
  const afterTask = deleteTask(cp.db, t.task.id);
  assert.equal(afterTask.checkpoints.length, 1);
  assert.equal(afterTask.checkpoints[0].taskId, null);
  // Deleting a whole workspace is an explicit, confirmed act and removes that workspace's own history.
  const afterWs = deleteWorkspace(afterTask, workspace.id);
  assert.equal(afterWs.checkpoints.length, 0);
  assert.equal(afterWs.workspaces.length, 0);
});

test('priorities: at most three a day, a fourth is refused, release makes room', () => {
  let db = baseDb();
  const ids: string[] = [];
  for (let i = 0; i < 4; i++) {
    const r = addTask(db, task(null, `Task ${i}`), NOW);
    db = r.db;
    ids.push(r.task.id);
  }
  const d = '2026-10-21';
  for (let i = 0; i < MAX_PRIORITIES; i++) {
    const r = setPriority(db, ids[i], d);
    assert.ok(r.ok);
    db = r.db;
  }
  const fourth = setPriority(db, ids[3], d);
  assert.equal(fourth.ok, false);
  assert.equal(prioritiesFor(db, d).length, 3);
  db = setPriority(db, ids[0], null).db;
  assert.ok(setPriority(db, ids[3], d).ok);
});

test('migration: the v1 fixture upgrades without losing a record', () => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v1-database.json', import.meta.url), 'utf8'));
  const res = parseDatabase(raw, NOW);
  assert.equal(res.dropped, 0, res.problems.join('; '));
  assert.equal(res.db.workspaces.length, raw.courses.length);
  assert.ok(res.db.workspaces.every((w) => w.kind === 'learning'));
  assert.equal(res.db.topics.length, raw.topics.length);
  assert.equal(res.db.checkpoints.length, raw.checkpoints.length);
  assert.equal(res.db.sessions.length, raw.sessions.length);
  assert.equal(res.db.meta.migratedFrom, 1);
  assert.equal(res.db.version, SCHEMA_VERSION);
});

test('migration: the original data is backed up and the upgrade is saved', () => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v1-database.json', import.meta.url), 'utf8'));
  const driver = memoryDriver();
  driver.setItem('restart.workspace', JSON.stringify(raw));
  const repo = createRepository(driver);
  const loaded = repo.load();
  assert.equal(loaded.migratedFrom, 1);
  assert.ok(driver.getItem('restart.premigration.v1'));
  assert.equal(repo.save(loaded.db).ok, true);
  const again = createRepository(driver).load();
  assert.equal(again.migratedFrom ?? null, null);
  assert.equal(again.db.workspaces.length, raw.courses.length);
});

test('export then import round-trips workspaces, tasks and places', () => {
  const { db: d0, workspace } = createWorkspace(baseDb(), { title: 'Home', tint: 'rose' }, NOW);
  const t = addTask(d0, task(workspace.id, 'Paint'), NOW);
  const cp = saveCheckpoint(t.db, { workspaceId: workspace.id, taskId: t.task.id, position: 'Hall' }, NOW)!;
  const json = JSON.stringify(cp.db);
  const back = parseDatabase(JSON.parse(json), NOW);
  assert.equal(back.dropped, 0);
  assert.equal(back.db.workspaces.length, 1);
  assert.equal(back.db.tasks.length, 1);
  assert.equal(back.db.checkpoints[0].position, 'Hall');
});

test('corrupt JSON is recovered from rather than crashing', () => {
  const driver = memoryDriver();
  driver.setItem('restart.workspace', '{not json');
  const loaded = createRepository(driver).load();
  assert.equal(loaded.db.workspaces.length, 0);
  assert.ok(loaded.problems.length > 0);
});

test('dates are local calendar days, not UTC', () => {
  const lateEvening = new Date(2026, 9, 21, 23, 30);
  assert.equal(today(lateEvening), '2026-10-21');
  const early = new Date(2026, 9, 22, 0, 15);
  assert.equal(today(early), '2026-10-22');
});
