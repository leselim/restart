import { useEffect, useId, useState } from 'react';
import type { Importance, ScheduleEntry } from '../../lib/types';
import { useDb, useStore } from '../../lib/store';
import { addScheduleEntry, updateScheduleEntry } from '../../lib/data/mutations';
import { findConflicts, isWithinAvailability, suggestSlot } from '../../lib/logic/schedule';
import { formatDay, isValidClock, isValidLocalDate, today } from '../../lib/dates';
import { Button, Dialog, Field, useToast } from '../ui';
import { IconAlert, IconInfo } from '../icons';

export interface EntryDraft {
  date: string;
  start: string;
  durationMinutes: number;
  workspaceId: string | null;
  topicId: string | null;
  title: string;
  importance: Importance;
  taskId?: string | null;
}

/** Create or move a planned session. Conflicts are shown, never silently overwritten. */
export function EntryDialog({ open, onClose, entry, draft, onSaved }: { open: boolean; onClose: () => void; entry?: ScheduleEntry; draft?: Partial<EntryDraft>; onSaved?: (e: ScheduleEntry) => void }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const id = useId();
  const workspaces = db.workspaces.filter((c) => !c.archived);
  const blank = (): EntryDraft => ({
    date: today(),
    start: '18:30',
    durationMinutes: db.preferences.sessionMinutes,
    workspaceId: workspaces[0]?.id ?? null,
    topicId: null,
    title: '',
    importance: 'medium',
    taskId: null,
  });
  const [v, setV] = useState<EntryDraft>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmConflict, setConfirmConflict] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setConfirmConflict(false);
    if (entry) setV({ date: entry.date, start: entry.start, durationMinutes: entry.durationMinutes, workspaceId: entry.workspaceId, topicId: entry.topicId, title: entry.title, importance: entry.importance, taskId: entry.taskId });
    else setV({ ...blank(), ...draft });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const topics = db.topics.filter((t) => t.workspaceId === v.workspaceId && t.status !== 'completed');
  const conflicts = isValidLocalDate(v.date) && isValidClock(v.start) && v.durationMinutes > 0 ? findConflicts(db.schedule, v, entry?.id) : [];
  const outside = db.preferences.availability.length > 0 && isValidLocalDate(v.date) && isValidClock(v.start) && !isWithinAvailability(db.preferences.availability, v);
  const alt = conflicts.length ? suggestSlot(db.schedule.filter((e) => e.id !== entry?.id), db.preferences.availability, v.durationMinutes, v.date < today() ? today() : v.date, 14) : null;

  const set = <K extends keyof EntryDraft>(k: K, val: EntryDraft[K]) => {
    setV((x) => ({ ...x, [k]: val }));
    setConfirmConflict(false);
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!isValidLocalDate(v.date)) e.date = 'Choose a date';
    if (!isValidClock(v.start)) e.start = 'Choose a start time';
    if (!(v.durationMinutes >= 5 && v.durationMinutes <= 600)) e.duration = 'Between 5 and 600 minutes';
    const topic = db.topics.find((t) => t.id === v.topicId);
    if (!v.title.trim() && !topic) e.title = 'Give the session a name or choose a topic';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!validate()) return;
    if (conflicts.length && !confirmConflict) {
      setConfirmConflict(true);
      return;
    }
    const topic = db.topics.find((t) => t.id === v.topicId);
    const title = v.title.trim() || topic?.title || 'Focus session';
    let saved: ScheduleEntry | undefined;
    if (entry) {
      store.update((d) => updateScheduleEntry(d, entry.id, { date: v.date, start: v.start, durationMinutes: v.durationMinutes, workspaceId: v.workspaceId, topicId: v.topicId, title, importance: v.importance, status: entry.status === 'deferred' || entry.status === 'skipped' ? 'planned' : entry.status }));
      saved = { ...entry, ...v, title } as ScheduleEntry;
      toast.show(`Moved to ${formatDay(v.date)} at ${v.start}`);
    } else {
      store.update((d) => {
        const r = addScheduleEntry(d, { date: v.date, start: v.start, durationMinutes: v.durationMinutes, workspaceId: v.workspaceId, topicId: v.topicId, taskId: v.taskId ?? null, title, importance: v.importance, status: 'planned', sessionId: null, origin: 'manual', replacedById: null });
        saved = r.entry;
        return r.db;
      });
      toast.show(`Planned for ${formatDay(v.date)} at ${v.start}`);
    }
    onClose();
    if (saved) onSaved?.(saved);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={entry ? 'Edit planned session' : 'Plan a session'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant={confirmConflict ? 'danger' : 'primary'} type="submit" form={`${id}-f`}>
            {confirmConflict ? 'Schedule anyway' : entry ? 'Save' : 'Plan session'}
          </Button>
        </>
      }
    >
      <form id={`${id}-f`} className="stack gap-4" onSubmit={save} noValidate>
        <div className="form-grid">
          <Field label="Workspace" htmlFor={`${id}-c`}>
            <select id={`${id}-c`} className="select" value={v.workspaceId ?? ''} onChange={(e) => { set('workspaceId', e.target.value || null); set('topicId', null); }}>
              <option value="">No workspace</option>
              {workspaces.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </Field>
          <Field label="Topic" optional htmlFor={`${id}-t`}>
            <select id={`${id}-t`} className="select" value={v.topicId ?? ''} onChange={(e) => set('topicId', e.target.value || null)} disabled={!v.workspaceId}>
              <option value="">Any topic</option>
              {topics.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
          </Field>
          <Field label="Name" optional={!!v.topicId} htmlFor={`${id}-n`} error={errors.title} className="span-2">
            <input id={`${id}-n`} className="input" value={v.title} onChange={(e) => set('title', e.target.value)} placeholder={db.topics.find((t) => t.id === v.topicId)?.title ?? 'e.g. Draft the launch announcement'} />
          </Field>
          <Field label="Date" htmlFor={`${id}-d`} error={errors.date}>
            <input id={`${id}-d`} className="input" type="date" value={v.date} onChange={(e) => set('date', e.target.value)} />
          </Field>
          <div className="form-grid" style={{ gap: 12 }}>
            <Field label="Start" htmlFor={`${id}-s`} error={errors.start}>
              <input id={`${id}-s`} className="input" type="time" value={v.start} onChange={(e) => set('start', e.target.value)} step={300} />
            </Field>
            <Field label="Minutes" htmlFor={`${id}-m`} error={errors.duration}>
              <input id={`${id}-m`} className="input num" type="number" min={5} max={600} step={5} value={v.durationMinutes} onChange={(e) => set('durationMinutes', Number(e.target.value))} />
            </Field>
          </div>
          <Field label="Importance" htmlFor={`${id}-i`}>
            <select id={`${id}-i`} className="select" value={v.importance} onChange={(e) => set('importance', e.target.value as Importance)}>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </Field>
        </div>

        {conflicts.length > 0 && (
          <div className="notice notice--warn" role="alert">
            <IconAlert aria-hidden="true" />
            <div className="notice__body">
              <p className="notice__title">This overlaps {conflicts.length === 1 ? 'another session' : `${conflicts.length} sessions`}</p>
              <ul className="mt-1">
                {conflicts.map((c) => <li key={c.id} className="small">{c.start}, {c.title} ({c.durationMinutes} min)</li>)}
              </ul>
              {alt && (
                <button type="button" className="link-btn mt-2" onClick={() => { setV((x) => ({ ...x, date: alt.date, start: alt.start })); setConfirmConflict(false); }}>
                  Use the next free slot: {formatDay(alt.date)} at {alt.start}
                </button>
              )}
              {confirmConflict && <p className="small mt-2">Press “Schedule anyway” to keep both. Nothing will be overwritten.</p>}
            </div>
          </div>
        )}
        {outside && conflicts.length === 0 && (
          <div className="notice notice--info">
            <IconInfo aria-hidden="true" />
            <div className="notice__body small">This is outside your usual working times. That’s fine, just checking it’s realistic.</div>
          </div>
        )}
      </form>
    </Dialog>
  );
}
