// Minimal form state with Zod validation. Errors appear after a submit attempt or once a field is touched.
import { useCallback, useState } from 'react';
import { z } from 'zod';

export function useZodForm<S extends z.ZodTypeAny>(schema: S, initial: z.input<S>) {
  type V = z.input<S>;
  const [values, setValues] = useState<V>(initial);
  const [touched, setTouched] = useState<Partial<Record<keyof V, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);

  const parsed = schema.safeParse(values);
  const allErrors: Partial<Record<keyof V, string>> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof V;
      if (key !== undefined && !allErrors[key]) allErrors[key] = issue.message;
    }
  }
  const errors: Partial<Record<keyof V, string>> = {};
  for (const k of Object.keys(allErrors) as Array<keyof V>) if (submitted || touched[k]) errors[k] = allErrors[k];

  const set = useCallback(<K extends keyof V>(key: K, value: V[K]) => setValues((v: V) => ({ ...v, [key]: value })), []);
  const touch = useCallback((key: keyof V) => setTouched((t) => ({ ...t, [key]: true })), []);
  const reset = useCallback((next: V) => {
    setValues(next);
    setTouched({});
    setSubmitted(false);
  }, []);

  /** Returns parsed data when valid, otherwise null (and reveals errors). */
  const submit = (): z.output<S> | null => {
    setSubmitted(true);
    return parsed.success ? parsed.data : null;
  };

  return { values, set, touch, errors, submit, reset, valid: parsed.success };
}

export const requiredText = (label: string, max = 140) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be ${max} characters or fewer`);

export const optionalUrl = z
  .string()
  .trim()
  .refine((s) => s === '' || /^https?:\/\/\S+\.\S+/.test(s), 'Enter a full link starting with http:// or https://');
