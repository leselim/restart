import { useEffect, useId, useState } from 'react';
import { z } from 'zod';
import { useStore } from '../lib/store';
import { addThought } from '../lib/data/mutations';
import { requiredText, useZodForm } from '../lib/forms';
import type { ThoughtCategory } from '../lib/types';
import { Button, Dialog, Field, Segmented, useToast } from './ui';
import { IconChevronDown, IconChevronUp } from './icons';

const schema = z.object({
  title: requiredText('A short note'),
  description: z.string().max(2000),
  category: z.enum(['personal', 'work', 'idea', 'choice']),
  dueDate: z.string(),
});

export const CATEGORY_LABEL: Record<ThoughtCategory, string> = { personal: 'Personal task', work: 'Work or project task', idea: 'Future idea', choice: 'Open choice' };

/** Park a thought in a few seconds without losing your place. */
export function QuickCapture({ open, onClose }: { open: boolean; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const id = useId();
  const [more, setMore] = useState(false);
  const form = useZodForm(schema, { title: '', description: '', category: 'personal', dueDate: '' });
  const inSession = !!store.get().activeSession;

  useEffect(() => {
    if (open) {
      form.reset({ title: '', description: '', category: 'personal', dueDate: '' });
      setMore(false);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (e?: React.FormEvent) => {
    e?.preventDefault();
    const data = form.submit();
    if (!data) return;
    store.update((db) => addThought(db, { ...data, dueDate: data.dueDate || null }).db);
    onClose();
    toast.show(inSession ? 'Parked. Your session is right where you left it.' : 'Parked in your thought parking lot.');
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Park a thought"
      description={inSession ? 'Get it out of your head, then get back to focusing.' : 'Capture it now, sort it out later.'}
      footer={
        <>
          <span className="spacer xs muted">
            <kbd>Enter</kbd> to save, <kbd>Esc</kbd> to close
          </span>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={`${id}-form`}>
            Park it
          </Button>
        </>
      }
    >
      <form id={`${id}-form`} onSubmit={save} className="stack gap-4" noValidate>
        <Field label="What’s on your mind?" htmlFor={`${id}-title`} error={form.errors.title}>
          <input
            id={`${id}-title`}
            className="input"
            value={form.values.title}
            onChange={(e) => form.set('title', e.target.value)}
            placeholder="e.g. Reply to Sipho about Saturday"
            aria-invalid={!!form.errors.title}
            autoComplete="off"
            data-autofocus
          />
        </Field>
        <Segmented
          name={`${id}-cat`}
          label="Type"
          value={form.values.category as ThoughtCategory}
          onChange={(v) => form.set('category', v)}
          options={(Object.keys(CATEGORY_LABEL) as ThoughtCategory[]).map((k) => ({ value: k, label: CATEGORY_LABEL[k] }))}
        />
        <button type="button" className="link-btn row gap-1" style={{ alignSelf: 'flex-start', textDecoration: 'none' }} aria-expanded={more} onClick={() => setMore((m) => !m)}>
          {more ? <IconChevronUp size={14} aria-hidden="true" /> : <IconChevronDown size={14} aria-hidden="true" />}
          {more ? 'Fewer details' : 'Add details or a date'}
        </button>
        {more && (
          <div className="stack gap-4 enter">
            <Field label="Details" optional htmlFor={`${id}-desc`}>
              <textarea id={`${id}-desc`} className="textarea" rows={3} value={form.values.description} onChange={(e) => form.set('description', e.target.value)} />
            </Field>
            <Field label="Due date" optional htmlFor={`${id}-due`}>
              <input id={`${id}-due`} type="date" className="input" value={form.values.dueDate} onChange={(e) => form.set('dueDate', e.target.value)} />
            </Field>
          </div>
        )}
      </form>
    </Dialog>
  );
}
