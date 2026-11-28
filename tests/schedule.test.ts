import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseDb, entry, NOW, withWorkspace } from './helpers';
import { derivedStatus, findConflicts, freeSlotsForDate, isWithinAvailability, missedEntries, proposeWeek, studyQueue, subtract, suggestSlot } from '../src/lib/logic/schedule';
import { updateTopic } from '../src/lib/data/mutations';

test('detects overlapping sessions but not back-to-back ones', () => {
  const existing = [entry({ date: '2026-10-21', start: '18:00', durationMinutes: 45 })];
  assert.equal(findConflicts(existing, { date: '2026-10-21', start: '18:30', durationMinutes: 30 }).length, 1);
  assert.equal(findConflicts(existing, { date: '2026-10-21', start: '18:45', durationMinutes: 30 }).length, 0);
  assert.equal(findConflicts(existing, { date: '2026-10-22', start: '18:00', durationMinutes: 30 }).length, 0);
});

test('skipped, deferred and rescheduled entries free their slot', () => {
  const existing = [entry({ date: '2026-10-21', start: '18:00', status: 'deferred' })];
  assert.equal(findConflicts(existing, { date: '2026-10-21', start: '18:00', durationMinutes: 45 }).length, 0);
});

test('a planned session whose end has passed is derived as missed', () => {
  const past = entry({ date: '2026-10-20', start: '18:00' });
  const now = entry({ date: '2026-10-21', start: '09:45', durationMinutes: 30 });
  const later = entry({ date: '2026-10-21', start: '18:00' });
  assert.equal(derivedStatus(past, NOW), 'missed');
  assert.equal(derivedStatus(now, NOW), 'in_progress');
  assert.equal(derivedStatus(later, NOW), 'planned');
  assert.deepEqual(missedEntries([later, past, now], NOW).map((e) => e.id), [past.id]);
});

test('free slots are availability minus planned time and minus the past', () => {
  const db = baseDb();
  const busy = [entry({ date: '2026-10-22', start: '18:30', durationMinutes: 30 })];
  assert.deepEqual(freeSlotsForDate('2026-10-22', db.preferences.availability, busy, NOW), [
    { start: 18 * 60, end: 18 * 60 + 30 },
    { start: 19 * 60, end: 19 * 60 + 30 },
  ]);
  assert.deepEqual(freeSlotsForDate('2026-10-20', db.preferences.availability, [], NOW), [], 'past days have no free time');
  assert.deepEqual(freeSlotsForDate('2026-10-24', db.preferences.availability, [], NOW), [], 'no availability on Saturday');
});

test('subtract handles a busy block covering the whole window', () => {
  assert.deepEqual(subtract([{ start: 0, end: 60 }], [{ start: 0, end: 60 }]), []);
});

test('availability check and next-free-slot suggestion', () => {
  const db = baseDb();
  assert.equal(isWithinAvailability(db.preferences.availability, { date: '2026-10-21', start: '18:15', durationMinutes: 45 }), true);
  assert.equal(isWithinAvailability(db.preferences.availability, { date: '2026-10-21', start: '19:00', durationMinutes: 45 }), false);
  const busy = [entry({ date: '2026-10-21', start: '18:00', durationMinutes: 90 })];
  assert.deepEqual(suggestSlot(busy, db.preferences.availability, 45, '2026-10-21', 7, NOW), { date: '2026-10-22', start: '18:00', durationMinutes: 45 });
});

test('study queue: in progress, then review, then unblocked new topics', () => {
  const { db: d0, topicIds: [a, b, c, d] } = withWorkspace(baseDb(), 'Workspace', ['A', 'B', 'C', 'D']);
  let db = updateTopic(d0, b, { status: 'needs_review' });
  db = updateTopic(db, d, { status: 'in_progress' });
  db = updateTopic(db, c, { prerequisiteIds: [a] });
  assert.deepEqual(studyQueue(db).map((t) => t.title), ['D', 'B', 'A', 'C']);
});

test('filling a week never overwrites existing plans', () => {
  const { db: d0 } = withWorkspace(baseDb(), 'Workspace', ['A', 'B']);
  const existing = entry({ date: '2026-10-22', start: '18:00', durationMinutes: 90 });
  const db = { ...d0, schedule: [existing] };
  const proposals = proposeWeek(db, ['2026-10-21', '2026-10-22', '2026-10-23'], NOW);
  assert.ok(proposals.length > 0);
  assert.ok(proposals.every((p) => p.date !== '2026-10-22'), 'the fully booked day stays untouched');
  for (const p of proposals) assert.equal(findConflicts(db.schedule, p).length, 0);
});
