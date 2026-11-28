import { useEffect, useId } from 'react';
import { z } from 'zod';
import type { Section, Topic, TopicStatus } from '../../lib/types';
import { requiredText, useZodForm } from '../../lib/forms';
import { Button, Dialog, Field, STATUS_LABEL } from '../ui';

const schema = z.object({
  title: requiredText('Topic name', 120),
  sectionId: z.string().min(1, 'Choose a section'),
  position: z.string().max(160),
  estimateMinutes: z.coerce.number({ invalid_type_error: 'Enter minutes' }).int('Whole minutes').min(5, 'At least 5 minutes').max(600, 'At most 600 minutes'),
  status: z.enum(['not_started', 'in_progress', 'needs_review', 'completed']),
});

export type TopicFormValues = z.output<typeof schema>;

export function TopicFormDialog({
  open,
  onClose,
  onSubmit,
  sections,
  defaultSectionId,
  initial,
  defaultMinutes,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (v: TopicFormValues) => void;
  sections: Section[];
  defaultSectionId?: string;
  initial?: Topic;
  defaultMinutes: number;
}) {
  const id = useId();
  const blank = { title: '', sectionId: defaultSectionId ?? sections[0]?.id ?? '', position: '', estimateMinutes: String(defaultMinutes) as unknown as number, status: 'not_started' as TopicStatus };
  const form = useZodForm(schema, blank);

  useEffect(() => {
    if (!open) return;
    form.reset(
      initial
        ? { title: initial.title, sectionId: initial.sectionId, position: initial.position, estimateMinutes: initial.estimateMinutes, status: initial.status }
        : { ...blank, sectionId: defaultSectionId ?? sections[0]?.id ?? '' },
    );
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
      title={initial ? 'Edit topic' : 'Add a topic'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={`${id}-f`}>{initial ? 'Save topic' : 'Add topic'}</Button>
        </>
      }
    >
      <form id={`${id}-f`} className="stack gap-4" onSubmit={submit} noValidate>
        <Field label="Topic" htmlFor={`${id}-t`} error={form.errors.title}>
          <input id={`${id}-t`} className="input" value={form.values.title} onChange={(e) => form.set('title', e.target.value)} onBlur={() => form.touch('title')} aria-invalid={!!form.errors.title} placeholder="e.g. Recursion" data-autofocus />
        </Field>
        <div className="form-grid">
          <Field label="Section" htmlFor={`${id}-m`} error={form.errors.sectionId}>
            <select id={`${id}-m`} className="select" value={form.values.sectionId} onChange={(e) => form.set('sectionId', e.target.value)}>
              {sections.map((m) => (
                <option key={m.id} value={m.id}>{m.title}</option>
              ))}
            </select>
          </Field>
          <Field label="Status" htmlFor={`${id}-s`}>
            <select id={`${id}-s`} className="select" value={form.values.status} onChange={(e) => form.set('status', e.target.value as TopicStatus)}>
              {(Object.keys(STATUS_LABEL) as TopicStatus[]).map((s) => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </select>
          </Field>
          <Field label="Where you are" optional htmlFor={`${id}-p`} hint="Page, video time, exercise…">
            <input id={`${id}-p`} className="input" value={form.values.position} onChange={(e) => form.set('position', e.target.value)} placeholder="e.g. Chapter 3, p. 41" />
          </Field>
          <Field label="Estimated time (min)" htmlFor={`${id}-e`} error={form.errors.estimateMinutes}>
            <input id={`${id}-e`} className="input num" type="number" inputMode="numeric" min={5} max={600} step={5} value={String(form.values.estimateMinutes ?? '')} onChange={(e) => form.set('estimateMinutes', e.target.value as unknown as number)} onBlur={() => form.touch('estimateMinutes')} aria-invalid={!!form.errors.estimateMinutes} />
          </Field>
        </div>
      </form>
    </Dialog>
  );
}
