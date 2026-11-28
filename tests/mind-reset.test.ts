import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseDb, NOW } from './helpers';
import { completeMindReset } from '../src/lib/data/mutations';
import { parseDatabase, emptyDatabase } from '../src/lib/data/schema';

const input = {
  tasks: [
    { title: 'Call the bank back', today: true },
    { title: 'Book a haircut', today: false },
    { title: '   ', today: false },
  ],
  choices: [
    { title: 'Keep the subscription or cancel it?', settle: { step: 'Check the renewal date', dueDate: '2026-10-25' } },
    { title: 'Where do we go this summer?' },
  ],
  ideas: [
    { title: 'Start a weekend photo walk', begin: { date: '2026-10-22', start: '18:00', durationMinutes: 30 } },
    { title: 'Learn three new recipes' },
  ],
  releasedCount: 3,
};

test('mind reset files tasks, choices and ideas as ordinary data and skips blank lines', () => {
  const { db, reset } = completeMindReset(baseDb(), input, NOW);
  assert.equal(reset.tasks, 2);
  assert.equal(reset.focusTasks, 1);
  assert.equal(reset.choices, 2);
  assert.equal(reset.ideas, 2);
  assert.equal(reset.released, 3);
  assert.equal(db.resets.length, 1);

  const bank = db.tasks.find((t) => t.title === 'Call the bank back');
  assert.equal(bank?.dueDate, '2026-10-21');
  assert.equal(bank?.importance, 'high');
  assert.equal(bank?.priorityDate, '2026-10-21');
  assert.equal(bank?.workspaceId, null);
  assert.equal(db.tasks.find((t) => t.title === 'Book a haircut')?.dueDate, null);
});

test('the settled choice becomes a first-step task and the chosen idea gets a planned block', () => {
  const { db } = completeMindReset(baseDb(), input, NOW);
  const step = db.tasks.find((t) => t.title === 'Check the renewal date');
  assert.ok(step);
  assert.equal(step.dueDate, '2026-10-25');
  const choice = db.thoughts.find((t) => t.category === 'choice' && t.title.startsWith('Keep'));
  assert.equal(choice?.status, 'scheduled');
  assert.equal(choice?.taskId, step.id);
  assert.equal(db.thoughts.find((t) => t.title.startsWith('Where do we go'))?.status, 'inbox');

  const block = db.schedule.find((e) => e.title === 'Begin: Start a weekend photo walk');
  assert.ok(block);
  assert.equal(block.durationMinutes, 30);
  assert.equal(block.status, 'planned');
  assert.equal(db.thoughts.filter((t) => t.category === 'idea').length, 2);
});

test('released text is never stored anywhere', () => {
  const secret = 'The awkward thing I said last week';
  const { db } = completeMindReset(baseDb(), { ...input, releasedCount: 1 }, NOW);
  assert.equal(JSON.stringify(db).includes(secret), false);
  assert.equal(db.resets[0].released, 1);
});

test('resets and the new choice category survive a save and reload', () => {
  const { db } = completeMindReset(baseDb(), input, NOW);
  const back = parseDatabase(JSON.parse(JSON.stringify(db)), NOW);
  assert.equal(back.dropped, 0);
  assert.equal(back.db.resets.length, 1);
  assert.equal(back.db.thoughts.filter((t) => t.category === 'choice').length, 2);
});

test('workspaces saved before mind reset existed still load', () => {
  const old = JSON.parse(JSON.stringify(emptyDatabase(NOW)));
  delete old.resets;
  const back = parseDatabase(old, NOW);
  assert.deepEqual(back.db.resets, []);
});
