import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseDb, entry, NOW, task, withWorkspace } from './helpers';
import { applyPlan, buildPlan, collectBacklog } from '../src/lib/logic/catchup';
import { updateTopic } from '../src/lib/data/mutations';
import { isMissed } from '../src/lib/logic/schedule';
import { emptyDatabase } from '../src/lib/data/schema';

const opts = { horizonDays: 7, dailyLimit: null, fallbackStart: '18:00', now: NOW };

test('backlog ranks overdue first, then due date, then importance', () => {
  const db = baseDb();
  db.tasks = [
    task({ title: 'Due Friday, low', dueDate: '2026-10-23', importance: 'low' }),
    task({ title: 'Overdue', dueDate: '2026-10-19' }),
    task({ title: 'Due Friday, high', dueDate: '2026-10-23', importance: 'high' }),
    task({ title: 'Due next month', dueDate: '2026-11-20' }),
    task({ title: 'Errand with no workspace', dueDate: '2026-10-22' }),
  ];
  db.schedule = [entry({ date: '2026-10-20', start: '18:00', title: 'Missed, no deadline' })];
  const backlog = collectBacklog(db, 7, NOW);
  assert.deepEqual(backlog.map((b) => b.title), ['Overdue', 'Errand with no workspace', 'Due Friday, high', 'Due Friday, low', 'Missed, no deadline']);
  assert.ok(backlog[0].reasons.some((r) => r.startsWith('Overdue')));
});

test('prerequisites are placed before the topics that depend on them', () => {
  const { db: d0, workspaceId, topicIds: [a, b] } = withWorkspace(baseDb(), 'C', ['Basics', 'Advanced']);
  const db = updateTopic(d0, b, { prerequisiteIds: [a] });
  db.schedule = [
    entry({ date: '2026-10-19', start: '18:00', title: 'Advanced', topicId: b, workspaceId, importance: 'high' }),
    entry({ date: '2026-10-20', start: '18:00', title: 'Basics', topicId: a, workspaceId, importance: 'low' }),
  ];
  const backlog = collectBacklog(db, 7, NOW);
  assert.deepEqual(backlog.map((x) => x.title), ['Basics', 'Advanced']);
  const plan = buildPlan(db, backlog, {}, opts);
  const basics = plan.placements.find((p) => p.title === 'Basics')!;
  const adv = plan.placements.find((p) => p.title === 'Advanced')!;
  assert.ok(basics.date + basics.start < adv.date + adv.start);
});

test('does not dump everything into the next day — capacity per day is respected', () => {
  const db = baseDb();
  db.schedule = [1, 2, 3, 4].map((i) => entry({ date: '2026-10-20', start: '18:00', title: `Missed ${i}`, durationMinutes: 45 }));
  const backlog = collectBacklog(db, 7, NOW);
  const plan = buildPlan(db, backlog, {}, opts);
  const perDay = new Map<string, number>();
  for (const p of plan.placements) perDay.set(p.date, (perDay.get(p.date) ?? 0) + p.minutes);
  for (const [, mins] of perDay) assert.ok(mins <= 90, 'never more than the day’s 90 available minutes');
  assert.ok(perDay.size >= 2, 'work is spread over several days');
});

test('insufficient time: nothing is squeezed in, the reason is explained and trade-offs offered', () => {
  const db = baseDb();
  db.tasks = [
    task({ title: 'Big essay', dueDate: '2026-10-22', estimateMinutes: 120, importance: 'high' }),
    task({ title: 'Small reading', dueDate: '2026-10-27', estimateMinutes: 45, importance: 'low' }),
  ];
  const backlog = collectBacklog(db, 7, NOW);
  const plan = buildPlan(db, backlog, {}, { ...opts, dailyLimit: 60 });
  assert.ok(plan.workloadMinutes > 0);
  const essay = plan.unplaced.find((u) => u.key === backlog[0].key);
  assert.ok(essay, 'the 2-hour task cannot fit in 60-minute days before its deadline');
  assert.match(essay!.reason, /Needs 2h/);
  assert.ok(plan.placements.every((p) => p.minutes <= 60));
});

test('splitting lets a long item fit, with halves on different days when possible', () => {
  const db = baseDb();
  db.tasks = [task({ title: 'Long lab', dueDate: '2026-10-27', estimateMinutes: 120 })];
  const backlog = collectBacklog(db, 7, NOW);
  const unsplit = buildPlan(db, backlog, {}, opts);
  assert.equal(unsplit.unplaced.length, 1);
  const split = buildPlan(db, backlog, { [backlog[0].key]: 'split' }, opts);
  assert.equal(split.unplaced.length, 0);
  assert.equal(split.placements.length, 2);
  assert.notEqual(split.placements[0].date, split.placements[1].date);
});

test('conflicting deadlines on the same day: the more important item wins the earlier slot', () => {
  const db = baseDb();
  db.tasks = [
    task({ title: 'Medium', dueDate: '2026-10-21', estimateMinutes: 60, importance: 'medium' }),
    task({ title: 'High', dueDate: '2026-10-21', estimateMinutes: 60, importance: 'high' }),
  ];
  const backlog = collectBacklog(db, 7, NOW);
  const plan = buildPlan(db, backlog, {}, opts);
  assert.deepEqual(plan.placements.map((p) => p.title), ['High']);
  assert.equal(plan.unplaced.length, 1);
  assert.ok(plan.suggestions.length === 0 || plan.suggestions[0].toFitKey === backlog[1].key);
});

test('without availability, a daily allowance is used instead of assuming free time', () => {
  const db = emptyDatabase(NOW);
  db.tasks = [task({ title: 'A', dueDate: '2026-10-23', estimateMinutes: 30 })];
  const backlog = collectBacklog(db, 3, NOW);
  const plan = buildPlan(db, backlog, {}, { horizonDays: 3, dailyLimit: 30, fallbackStart: '19:00', now: NOW });
  assert.equal(plan.usedFallbackWindows, true);
  assert.equal(plan.capacityMinutes, 90);
  assert.equal(plan.placements[0].start, '19:00');
});

test('applying a plan keeps originals, marks them and records new entries', () => {
  const db = baseDb();
  const missedA = entry({ date: '2026-10-20', start: '18:00', title: 'A' });
  const missedB = entry({ date: '2026-10-19', start: '18:00', title: 'B' });
  const missedC = entry({ date: '2026-10-19', start: '18:50', title: 'C', durationMinutes: 30 });
  db.schedule = [missedA, missedB, missedC];
  const backlog = collectBacklog(db, 7, NOW);
  const decisions = { [`entry:${missedB.id}`]: 'defer', [`entry:${missedC.id}`]: 'remove' } as const;
  const plan = buildPlan(db, backlog, decisions, opts);
  const { db: next, summary } = applyPlan(db, backlog, decisions, plan, NOW);
  const byId = (id: string) => next.schedule.find((e) => e.id === id)!;
  assert.equal(byId(missedA.id).status, 'rescheduled');
  assert.ok(byId(missedA.id).replacedById);
  assert.equal(byId(missedB.id).status, 'deferred');
  assert.equal(byId(missedC.id).status, 'skipped');
  assert.equal(next.schedule.filter((e) => e.origin === 'catchup').length, 1);
  assert.equal(next.schedule.filter((e) => isMissed(e, NOW)).length, 0);
  assert.equal(summary.length, 3);
});
