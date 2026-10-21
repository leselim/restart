import { useEffect, useId, useState } from 'react';
import { Button, Dialog, Field } from './ui';

/** Single-field dialog for renames and quick additions. */
export function PromptDialog({
  open,
  onClose,
  onSubmit,
  title,
  label,
  initial = '',
  submitLabel = 'Save',
  placeholder,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (value: string) => void;
  title: string;
  label: string;
  initial?: string;
  submitLabel?: string;
  placeholder?: string;
}) {
  const id = useId();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState('');
  useEffect(() => {
    if (open) {
      setValue(initial);
      setError('');
    }
  }, [open, initial]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) {
      setError(`${label} is required`);
      return;
    }
    if (value.trim().length > 120) {
      setError('Keep it under 120 characters');
      return;
    }
    onSubmit(value.trim());
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="narrow"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={`${id}-f`}>{submitLabel}</Button>
        </>
      }
    >
      <form id={`${id}-f`} onSubmit={submit} noValidate>
        <Field label={label} htmlFor={`${id}-i`} error={error}>
          <input id={`${id}-i`} className="input" value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} aria-invalid={!!error} data-autofocus />
        </Field>
      </form>
    </Dialog>
  );
}
