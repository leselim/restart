import { useEffect, useId } from 'react';
import { z } from 'zod';
import type { Workspace, Tint } from '../../lib/types';
import { requiredText, useZodForm } from '../../lib/forms';
import { Button, Dialog, Field, cx } from '../ui';
import { IconCheck } from '../icons';

export const TINTS: Array<{ value: Tint; label: string }> = [
  { value: 'lavender', label: 'Lavender' },
  { value: 'mint', label: 'Mint' },
  { value: 'butter', label: 'Butter' },
  { value: 'sky', label: 'Sky' },
  { value: 'rose', label: 'Rose' },
];

const schema = z.object({
  title: requiredText('Workspace name', 80),
  kind: z.enum(['general', 'learning']),
  goal: z.string().max(200, 'Keep the goal under 200 characters'),
  deadline: z.string(),
  tasks: z.string().max(4000),
  code: z.string().trim().max(4, 'Use up to 4 characters').regex(/^[A-Za-z0-9]*$/, 'Letters and numbers only'),
  description: z.string().max(400, 'Keep the description under 400 characters'),
  tint: z.enum(['sky', 'lavender', 'mint', 'butter', 'rose']),
  topics: z.string().max(4000),
});

export type WorkspaceFormValues = z.output<typeof schema>;

export function WorkspaceFormDialog({
  open,
  onClose,
  onSubmit,
  initial,
  suggestedTint = 'lavender',
  initialKind,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (v: WorkspaceFormValues) => void;
  initial?: Workspace;
  suggestedTint?: Tint;
  initialKind?: 'general' | 'learning';
}) {
  const id = useId();
  const form = useZodForm(schema, { title: '', kind: 'general' as 'general' | 'learning', goal: '', deadline: '', tasks: '', code: '', description: '', tint: suggestedTint, topics: '' });

  useEffect(() => {
    if (open) form.reset({ title: initial?.title ?? '', kind: initial?.kind ?? (initialKind ?? 'general'), goal: initial?.goal ?? '', deadline: initial?.deadline ?? '', tasks: '', code: initial?.code ?? '', description: initial?.description ?? '', tint: initial?.tint ?? suggestedTint, topics: '' });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const v = form.submit();
    if (v) onSubmit(v);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? 'Edit workspace' : 'New workspace'}
      description={initial ? undefined : 'Anything you are working towards. Sections are optional and you can add detail any time.'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={`${id}-f`}>{initial ? 'Save changes' : 'Create workspace'}</Button>
        </>
      }
    >
      <form id={`${id}-f`} className="stack gap-4" onSubmit={submit} noValidate>
        {!initial && (
          <label className="check">
            <input type="checkbox" checked={form.values.kind === 'learning'} onChange={(e) => form.set('kind', e.target.checked ? 'learning' : 'general')} />
            <span>
              <span className="strong">I’m learning something here</span>
              <span className="small muted" style={{ display: 'block' }}>Adds topics, and a way to rate how well you understand each one.</span>
            </span>
          </label>
        )}
        <div className="form-grid" style={form.values.kind === 'learning' ? { gridTemplateColumns: 'minmax(0,1fr) 110px' } : undefined}>
          <Field label="Name" htmlFor={`${id}-t`} error={form.errors.title}>
            <input id={`${id}-t`} className="input" value={form.values.title} onChange={(e) => form.set('title', e.target.value)} onBlur={() => form.touch('title')} aria-invalid={!!form.errors.title} placeholder={form.values.kind === 'learning' ? 'e.g. Certification exam' : 'e.g. Product launch'} data-autofocus />
          </Field>
          {form.values.kind === 'learning' && (
            <Field label="Short code" optional htmlFor={`${id}-c`} error={form.errors.code} hint="Shown on tiles">
              <input id={`${id}-c`} className="input" value={form.values.code} onChange={(e) => form.set('code', e.target.value.toUpperCase())} aria-invalid={!!form.errors.code} placeholder="EXM" maxLength={4} />
            </Field>
          )}
        </div>
        <Field label="What is it for?" optional htmlFor={`${id}-d`} error={form.errors.description}>
          <textarea id={`${id}-d`} className="textarea" rows={2} value={form.values.description} onChange={(e) => form.set('description', e.target.value)} placeholder="A sentence is plenty" />
        </Field>
        <div className="form-grid">
          <Field label="Goal" optional htmlFor={`${id}-g`} error={form.errors.goal}>
            <input id={`${id}-g`} className="input" value={form.values.goal} onChange={(e) => form.set('goal', e.target.value)} placeholder="e.g. Launch on the agreed date" />
          </Field>
          <Field label="Target date" optional htmlFor={`${id}-dl`}>
            <input id={`${id}-dl`} className="input" type="date" value={form.values.deadline} onChange={(e) => form.set('deadline', e.target.value)} />
          </Field>
        </div>
        <fieldset>
          <legend className="field__label" style={{ marginBottom: 8 }}>Card colour</legend>
          <div className="swatches" role="radiogroup" aria-label="Card colour">
            {TINTS.map((t) => (
              <label key={t.value} className={cx('swatch', `tint-${t.value}`)} title={t.label}>
                <input type="radio" name={`${id}-tint`} value={t.value} checked={form.values.tint === t.value} onChange={() => form.set('tint', t.value)} aria-label={t.label} />
                {form.values.tint === t.value && <IconCheck size={14} aria-hidden="true" />}
              </label>
            ))}
          </div>
        </fieldset>
        {!initial && form.values.kind === 'learning' && (
          <Field label="Topics" optional htmlFor={`${id}-tp`} hint="One per line. Add “ @ where you are” to record your current position, e.g. “Loops @ Exercise 4”.">
            <textarea id={`${id}-tp`} className="textarea" rows={5} value={form.values.topics} onChange={(e) => form.set('topics', e.target.value)} placeholder={'The project lifecycle\nScheduling @ Chapter 7\nRisk management'} />
          </Field>
        )}
        {!initial && form.values.kind === 'general' && (
          <Field label="First tasks" optional htmlFor={`${id}-tk`} hint="One per line. You can add more later.">
            <textarea id={`${id}-tk`} className="textarea" rows={4} value={form.values.tasks} onChange={(e) => form.set('tasks', e.target.value)} placeholder={'Confirm the date\nBook the venue\nSend the invitations'} />
          </Field>
        )}
      </form>
    </Dialog>
  );
}

/** Parse "Title @ position" lines into topic seeds. The older "Title | position" form still works. */
export function parseTopicLines(text: string): Array<{ title: string; position: string }> {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [title, ...rest] = l.split(/\s@\s|\|/);
      return { title: title.trim().slice(0, 120), position: rest.join(' ').trim().slice(0, 120) };
    })
    .filter((t) => t.title);
}
