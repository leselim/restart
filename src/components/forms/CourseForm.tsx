import { useEffect, useId } from 'react';
import { z } from 'zod';
import type { Course, Tint } from '../../lib/types';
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
  title: requiredText('Course name', 80),
  code: z.string().trim().max(4, 'Use up to 4 characters').regex(/^[A-Za-z0-9]*$/, 'Letters and numbers only'),
  description: z.string().max(400, 'Keep the description under 400 characters'),
  tint: z.enum(['sky', 'lavender', 'mint', 'butter', 'rose']),
  topics: z.string().max(4000),
});

export type CourseFormValues = z.output<typeof schema>;

export function CourseFormDialog({
  open,
  onClose,
  onSubmit,
  initial,
  suggestedTint = 'lavender',
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (v: CourseFormValues) => void;
  initial?: Course;
  suggestedTint?: Tint;
}) {
  const id = useId();
  const form = useZodForm(schema, { title: '', code: '', description: '', tint: suggestedTint, topics: '' });

  useEffect(() => {
    if (open) form.reset({ title: initial?.title ?? '', code: initial?.code ?? '', description: initial?.description ?? '', tint: initial?.tint ?? suggestedTint, topics: '' });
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
      title={initial ? 'Edit course' : 'New course'}
      description={initial ? undefined : 'A course holds modules and topics. You can add more detail any time.'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={`${id}-f`}>{initial ? 'Save changes' : 'Create course'}</Button>
        </>
      }
    >
      <form id={`${id}-f`} className="stack gap-4" onSubmit={submit} noValidate>
        <div className="form-grid" style={{ gridTemplateColumns: 'minmax(0,1fr) 110px' }}>
          <Field label="Course name" htmlFor={`${id}-t`} error={form.errors.title}>
            <input id={`${id}-t`} className="input" value={form.values.title} onChange={(e) => form.set('title', e.target.value)} onBlur={() => form.touch('title')} aria-invalid={!!form.errors.title} placeholder="e.g. Cloud Fundamentals" data-autofocus />
          </Field>
          <Field label="Short code" htmlFor={`${id}-c`} error={form.errors.code} hint="Shown on tiles">
            <input id={`${id}-c`} className="input" value={form.values.code} onChange={(e) => form.set('code', e.target.value.toUpperCase())} aria-invalid={!!form.errors.code} placeholder="CLF" maxLength={4} />
          </Field>
        </div>
        <Field label="What is it for?" optional htmlFor={`${id}-d`} error={form.errors.description}>
          <textarea id={`${id}-d`} className="textarea" rows={2} value={form.values.description} onChange={(e) => form.set('description', e.target.value)} placeholder="e.g. Preparing for the practitioner exam in December" />
        </Field>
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
        {!initial && (
          <Field label="Topics" optional htmlFor={`${id}-tp`} hint="One per line. Add “ | where you are” to record your current position, e.g. “Loops | Exercise 4”.">
            <textarea id={`${id}-tp`} className="textarea" rows={5} value={form.values.topics} onChange={(e) => form.set('topics', e.target.value)} placeholder={'Variables and types\nLoops | Exercise 4\nFunctions'} />
          </Field>
        )}
      </form>
    </Dialog>
  );
}

/** Parse "Title | position" lines into topic seeds. */
export function parseTopicLines(text: string): Array<{ title: string; position: string }> {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [title, ...rest] = l.split('|');
      return { title: title.trim().slice(0, 120), position: rest.join('|').trim().slice(0, 120) };
    })
    .filter((t) => t.title);
}
