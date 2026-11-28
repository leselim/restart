import { useEffect, useId, useState } from 'react';
import { z } from 'zod';
import type { Importance, Task, Thought } from '../../lib/types';
import { useDb, useStore } from '../../lib/store';
import { requiredText, useZodForm } from '../../lib/forms';
import { addTask, convertThought, updateTask } from '../../lib/data/mutations';
import { findConflicts, suggestSlot } from '../../lib/logic/schedule';
import { formatDay, today } from '../../lib/dates';
import { Button, Dialog, Field, useToast } from '../ui';
import { IconAlert } from '../icons';

const schema = z.object({
  title: requiredText('Task'),
  description: z.string().max(2000),
  workspaceId: z.string(),
  sectionId: z.string(),
  topicId: z.string(),
  importance: z.enum(['high', 'medium', 'low']),
  estimateMinutes: z.coerce.number({ invalid_type_error: 'Enter minutes' }).int().min(5, 'At least 5 minutes').max(600, 'At most 600 minutes'),
  dueDate: z.string(),
  plan: z.boolean(),
  planDate: z.string(),
  planStart: z.string(),
}).superRefine((v, ctx) => {
  if (v.plan && !v.planDate) ctx.addIssue({ code: 'custom', path: ['planDate'], message: 'Choose a date' });
  if (v.plan && !v.planStart) ctx.addIssue({ code: 'custom', path: ['planStart'], message: 'Choose a time' });
});

/** Create or edit a task; when given a thought, converts it into a task (and optionally a planned slot). */
export function TaskDialog({ open, onClose, task, fromThought, defaults }: { open: boolean; onClose: () => void; task?: Task; fromThought?: Thought; defaults?: { workspaceId?: string; sectionId?: string } }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const id = useId();
  const workspaces = db.workspaces.filter((c) => !c.archived);
  const form = useZodForm(schema, blank());
  const [confirmOverlap, setConfirmOverlap] = useState(false);

  function blank() {
    return { title: '', description: '', workspaceId: defaults?.workspaceId ?? '', sectionId: defaults?.sectionId ?? '', topicId: '', importance: 'medium' as Importance, estimateMinutes: 30, dueDate: '', plan: false, planDate: today(), planStart: '18:30' };
  }

  useEffect(() => {
    if (!open) return;
    setConfirmOverlap(false);
    if (task) {
      form.reset({ ...blank(), title: task.title, description: task.description, workspaceId: task.workspaceId ?? '', sectionId: task.sectionId ?? '', topicId: task.topicId ?? '', importance: task.importance, estimateMinutes: task.estimateMinutes, dueDate: task.dueDate ?? '' });
    } else if (fromThought) {
      const slot = suggestSlot(db.schedule, db.preferences.availability, 30, today(), 7);
      form.reset({ ...blank(), title: fromThought.title, description: fromThought.description, dueDate: fromThought.dueDate ?? '', planDate: slot?.date ?? today(), planStart: slot?.start ?? '18:30' });
    } else form.reset(blank());
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const v = form.values;
  const chosen = workspaces.find((w) => w.id === v.workspaceId);
  const sections = db.sections.filter((m) => m.workspaceId === v.workspaceId).sort((a, b) => a.order - b.order);
  const topics = chosen?.kind === 'learning' ? db.topics.filter((t) => t.workspaceId === v.workspaceId) : [];
  const overlap = v.plan && v.planDate && v.planStart ? findConflicts(db.schedule, { date: v.planDate, start: v.planStart, durationMinutes: Number(v.estimateMinutes) || 30 }) : [];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const data = form.submit();
    if (!data) return;
    if (overlap.length && !confirmOverlap) {
      setConfirmOverlap(true);
      return;
    }
    const input = {
      title: data.title,
      description: data.description,
      workspaceId: data.workspaceId || null,
      sectionId: data.workspaceId && data.sectionId ? data.sectionId : null,
      topicId: data.workspaceId && data.topicId ? data.topicId : null,
      importance: data.importance,
      estimateMinutes: data.estimateMinutes,
      dueDate: data.dueDate || null,
    };
    if (task) {
      store.update((d) => updateTask(d, task.id, input));
      toast.show('Task updated');
    } else if (fromThought) {
      store.update((d) =>
        convertThought(
          d,
          fromThought.id,
          input,
          data.plan ? { date: data.planDate, start: data.planStart, durationMinutes: data.estimateMinutes, title: data.title, workspaceId: input.workspaceId, topicId: input.topicId, importance: data.importance, status: 'planned', sessionId: null, origin: 'manual', replacedById: null } : null,
        ).db,
      );
      toast.show(data.plan ? `Task created and planned for ${formatDay(data.planDate)} at ${data.planStart}` : 'Turned into a task');
    } else {
      store.update((d) => addTask(d, input).db);
      toast.show('Task added');
    }
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={task ? 'Edit task' : fromThought ? 'Turn into a task' : 'New task'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant={confirmOverlap ? 'danger' : 'primary'} type="submit" form={`${id}-f`}>{confirmOverlap ? 'Plan anyway' : task ? 'Save task' : 'Create task'}</Button>
        </>
      }
    >
      <form id={`${id}-f`} className="stack gap-4" onSubmit={submit} noValidate>
        <Field label="Task" htmlFor={`${id}-t`} error={form.errors.title}>
          <input id={`${id}-t`} className="input" value={v.title} onChange={(e) => form.set('title', e.target.value)} aria-invalid={!!form.errors.title} data-autofocus />
        </Field>
        <div className="form-grid">
          <Field label="Workspace" optional htmlFor={`${id}-c`}>
            <select id={`${id}-c`} className="select" value={v.workspaceId} onChange={(e) => { form.set('workspaceId', e.target.value); form.set('sectionId', ''); form.set('topicId', ''); }}>
              <option value="">No workspace</option>
              {workspaces.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </Field>
          {sections.length > 0 && (
            <Field label="Section" optional htmlFor={`${id}-sc`}>
              <select id={`${id}-sc`} className="select" value={v.sectionId} onChange={(e) => form.set('sectionId', e.target.value)}>
                <option value="">No section</option>
                {sections.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
              </select>
            </Field>
          )}
          {topics.length > 0 && (
            <Field label="Topic" optional htmlFor={`${id}-tp`}>
              <select id={`${id}-tp`} className="select" value={v.topicId} onChange={(e) => form.set('topicId', e.target.value)}>
                <option value="">No topic</option>
                {topics.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            </Field>
          )}
        </div>
        <div className="form-grid">
          <Field label="Due date" optional htmlFor={`${id}-d`}>
            <input id={`${id}-d`} className="input" type="date" value={v.dueDate} onChange={(e) => form.set('dueDate', e.target.value)} />
          </Field>
          <div className="form-grid" style={{ gap: 12 }}>
            <Field label="Importance" htmlFor={`${id}-i`}>
              <select id={`${id}-i`} className="select" value={v.importance} onChange={(e) => form.set('importance', e.target.value as Importance)}>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </Field>
            <Field label="Minutes" htmlFor={`${id}-e`} error={form.errors.estimateMinutes}>
              <input id={`${id}-e`} className="input num" type="number" min={5} max={600} step={5} value={String(v.estimateMinutes)} onChange={(e) => form.set('estimateMinutes', e.target.value as unknown as number)} />
            </Field>
          </div>
        </div>
        <Field label="Details" optional htmlFor={`${id}-ds`}>
          <textarea id={`${id}-ds`} className="textarea" rows={2} value={v.description} onChange={(e) => form.set('description', e.target.value)} />
        </Field>
        {fromThought && (
          <div className="stack gap-3">
            <label className="check small">
              <input type="checkbox" checked={v.plan} onChange={(e) => form.set('plan', e.target.checked)} />
              <span>Also put it on my planner</span>
            </label>
            {v.plan && (
              <div className="form-grid">
                <Field label="Date" htmlFor={`${id}-pd`} error={form.errors.planDate}>
                  <input id={`${id}-pd`} className="input" type="date" value={v.planDate} onChange={(e) => { form.set('planDate', e.target.value); setConfirmOverlap(false); }} />
                </Field>
                <Field label="Start" htmlFor={`${id}-ps`} error={form.errors.planStart}>
                  <input id={`${id}-ps`} className="input" type="time" value={v.planStart} onChange={(e) => { form.set('planStart', e.target.value); setConfirmOverlap(false); }} />
                </Field>
              </div>
            )}
            {overlap.length > 0 && (
              <div className="notice notice--warn" role="alert">
                <IconAlert aria-hidden="true" />
                <div className="notice__body small">Overlaps “{overlap[0].title}” at {overlap[0].start}. Pick another time, or press “Plan anyway” to keep both.</div>
              </div>
            )}
          </div>
        )}
      </form>
    </Dialog>
  );
}
