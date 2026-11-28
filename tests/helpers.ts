import type { Database, ScheduleEntry, Task } from '../src/lib/types';
import { emptyDatabase } from '../src/lib/data/schema';
import { addTopic, createWorkspace, updatePreferences } from '../src/lib/data/mutations';
import { at } from '../src/lib/dates';

/** Wednesday 21 October 2026, 10:00 local time. */
export const NOW = at('2026-10-21', '10:00');

export function baseDb(): Database {
  let db = emptyDatabase(NOW);
  db = updatePreferences(db, {
    onboarded: true,
    sessionMinutes: 45,
    availability: [
      { id: 'a1', weekday: 1, start: '18:00', end: '19:30' },
      { id: 'a2', weekday: 2, start: '18:00', end: '19:30' },
      { id: 'a3', weekday: 3, start: '18:00', end: '19:30' },
      { id: 'a4', weekday: 4, start: '18:00', end: '19:30' },
      { id: 'a5', weekday: 5, start: '18:00', end: '19:30' },
    ],
  });
  return db;
}

export function withWorkspace(db: Database, title: string, topics: string[]) {
  const { db: d1, workspace, section } = createWorkspace(db, { title, kind: 'learning', tint: 'sky' }, NOW);
  let d = d1;
  const ids: string[] = [];
  for (const t of topics) {
    const r = addTopic(d, workspace.id, { title: t, sectionId: section!.id }, NOW);
    d = r.db;
    ids.push(r.topic.id);
  }
  return { db: d, workspaceId: workspace.id, sectionId: section!.id, topicIds: ids };
}

let n = 0;
export function entry(partial: Partial<ScheduleEntry> & Pick<ScheduleEntry, 'date' | 'start'>): ScheduleEntry {
  return {
    id: `e${++n}`,
    durationMinutes: 45,
    title: 'Session',
    workspaceId: null,
    topicId: null,
    taskId: null,
    importance: 'medium',
    status: 'planned',
    sessionId: null,
    origin: 'manual',
    replacedById: null,
    createdAt: NOW.toISOString(),
    ...partial,
  };
}

export function task(partial: Partial<Task> & Pick<Task, 'title'>): Task {
  return {
    id: `t${++n}`,
    description: '',
    sectionId: null,
    priorityDate: null,
    workspaceId: null,
    topicId: null,
    importance: 'medium',
    estimateMinutes: 30,
    dueDate: null,
    status: 'open',
    createdAt: NOW.toISOString(),
    completedAt: null,
    sourceThoughtId: null,
    ...partial,
  };
}
