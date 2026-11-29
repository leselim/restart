import { useEffect, useId, useMemo, useState } from 'react';
import { useDb, useStore } from '../../lib/store';
import { Button, Dialog, Field, Progress, useToast } from '../ui';
import { IconArrowRight, IconCalendarClock, IconCheck, IconChoice, IconIdea, IconRelease, IconTasks } from '../icons';
import { sortThought, type SortAction } from '../../lib/data/mutations';
import { suggestOutcome, suggestWorkspace, ageInDays, thoughtsToSort, type SuggestedOutcome } from '../../lib/logic/sorting';
import { suggestSlot } from '../../lib/logic/schedule';
import { addDays, formatDay, formatRelativeDay, today } from '../../lib/dates';
import type { ID, Thought } from '../../lib/types';

type Outcome = SuggestedOutcome;
type DecideMode = 'now' | 'day';

const OUTCOMES: Array<{ value: Outcome; label: string; hint: string; icon: typeof IconTasks }> = [
  { value: 'task', label: 'Make it a task', hint: 'A job to do, with an optional time in your plan.', icon: IconTasks },
  { value: 'explore', label: 'Give it a first step', hint: 'For an idea: the smallest thing that would show if it is worth more time.', icon: IconIdea },
  { value: 'decide', label: 'Decide', hint: 'Settle it now, or pick the day you will decide by.', icon: IconChoice },
  { value: 'later', label: 'Look again later', hint: 'It leaves your inbox and comes back on the day you pick.', icon: IconCalendarClock },
  { value: 'release', label: 'Let it go', hint: 'Not worth your attention. You can undo this straight after.', icon: IconRelease },
];

/**
 * Sorting the inbox, one thought at a time. Every thought leaves with a real outcome, and nothing is
 * created until the person confirms it. Opens from the inbox or from a Today suggestion.
 */
export function SortDialog({ open, onClose, startId }: { open: boolean; onClose: () => void; startId?: ID | null }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const uid = useId();
  const [queue, setQueue] = useState<ID[]>([]);
  const [pos, setPos] = useState(0);
  const [tally, setTally] = useState<Record<string, number>>({});

  // Freeze the list when the dialog opens, so thoughts do not shift under the person while sorting.
  useEffect(() => {
    if (!open) return;
    const waiting = thoughtsToSort(db);
    const first = startId ? db.thoughts.find((x) => x.id === startId && x.status === 'inbox') : undefined;
    const order = [...(first ? [first] : []), ...waiting.filter((x) => x.id !== first?.id)].map((x) => x.id);
    setQueue(order);
    setPos(0);
    setTally({});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const thought = db.thoughts.find((x) => x.id === queue[pos]);
  const finished = open && queue.length > 0 && pos >= queue.length;
  const empty = open && queue.length === 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={finished ? 'All sorted' : empty ? 'Nothing to sort' : 'Sort what you parked'}
      description={!finished && !empty ? `Thought ${Math.min(pos + 1, queue.length)} of ${queue.length}. Each one gets an outcome, or waits for later.` : undefined}
      size="wide"
      footer={finished || empty ? <Button variant="primary" onClick={onClose}>Done</Button> : undefined}
    >
      {empty && <p className="muted">Your inbox is clear. Park a thought whenever something comes up.</p>}
      {finished && <Summary tally={tally} />}
      {thought && !finished && (
        <SortCard
          key={thought.id}
          idPrefix={uid}
          thought={thought}
          onSkip={() => setPos((p) => p + 1)}
          onClose={onClose}
          onApply={(action, label) => {
            // One pure call gives both the new state and the exact reversal, so Undo only undoes this change.
            const res = sortThought(store.get(), thought.id, action);
            store.update(() => res.db);
            const undo = res.undo;
            toast.show(label, { action: { label: 'Undo', run: () => store.update((d) => undo(d)) } });
            setTally((t) => ({ ...t, [action.kind]: (t[action.kind] ?? 0) + 1 }));
            setPos((p) => p + 1);
          }}
        />
      )}
      {!empty && !finished && <div className="mt-4"><Progress value={queue.length ? pos / queue.length : 0} label="Sorting progress" /></div>}
    </Dialog>
  );
}

function Summary({ tally }: { tally: Record<string, number> }) {
  const lines: string[] = [];
  const n = (k: string, one: string, many: string) => tally[k] && lines.push(`${tally[k]} ${tally[k] === 1 ? one : many}`);
  n('task', 'made a task', 'made tasks');
  n('explore', 'given a first step', 'given a first step');
  n('decide', 'decided', 'decided');
  n('decideBy', 'given a decide-by day', 'given a decide-by day');
  n('later', 'set to come back later', 'set to come back later');
  n('release', 'let go', 'let go');
  return (
    <div className="stack gap-3">
      <p>Your inbox is as clear as it can be today.</p>
      {lines.length > 0 && <ul className="list-plain small">{lines.map((l) => <li key={l}><IconCheck size={14} aria-hidden="true" /> {l}</li>)}</ul>}
      <p className="small muted">Today now reflects what you decided.</p>
    </div>
  );
}

function SortCard({ thought, idPrefix, onSkip, onApply, onClose }: { thought: Thought; idPrefix: string; onSkip: () => void; onApply: (a: SortAction, toast: string) => void; onClose: () => void }) {
  const db = useDb();
  const suggestion = useMemo(() => suggestOutcome(thought), [thought]);
  const wsSuggestion = useMemo(() => suggestWorkspace(db, thought), [db, thought]);
  const [outcome, setOutcome] = useState<Outcome>(suggestion.outcome);
  const [workspaceId, setWorkspaceId] = useState<string>(thought.workspaceId ?? wsSuggestion?.workspaceId ?? '');
  const [title, setTitle] = useState(thought.title);
  const [minutes, setMinutes] = useState(30);
  const [due, setDue] = useState(thought.dueDate ?? '');
  const [plan, setPlan] = useState(false);
  const [step, setStep] = useState('');
  const [decideMode, setDecideMode] = useState<DecideMode>('now');
  const [decision, setDecision] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [decideBy, setDecideBy] = useState(thought.decideBy ?? addDays(today(), 2));
  const [later, setLater] = useState(thought.reviewOn && thought.reviewOn > today() ? thought.reviewOn : addDays(today(), 7));
  const [error, setError] = useState('');

  const workspaces = db.workspaces.filter((w) => !w.archived);
  const slotMinutes = outcome === 'explore' ? 30 : minutes;
  const slot = suggestSlot(db.schedule, db.preferences.availability, slotMinutes, today(), 14);
  const age = ageInDays(thought);
  const ws = workspaces.find((w) => w.id === workspaceId);

  const slotPart = (t: string) => (slot ? { date: slot.date, start: slot.start, durationMinutes: slotMinutes, title: t, workspaceId: workspaceId || null, topicId: null, importance: 'medium' as const, status: 'planned' as const, sessionId: null, origin: 'manual' as const, replacedById: null } : null);

  const apply = () => {
    setError('');
    const wsId = workspaceId || null;
    if (outcome === 'task') {
      if (!title.trim()) return setError('Give the task a name.');
      onApply({ kind: 'task', task: { title: title.trim(), description: thought.description, workspaceId: wsId, topicId: null, importance: thought.dueDate || due ? 'high' : 'medium', estimateMinutes: minutes, dueDate: due || null }, slot: plan ? slotPart(title.trim()) : null }, plan && slot ? `Task made and planned for ${formatRelativeDay(slot.date).toLowerCase()} at ${slot.start}` : 'Made a task');
    } else if (outcome === 'explore') {
      if (!step.trim()) return setError('Write the first step, even a small one.');
      onApply({ kind: 'explore', step: step.trim(), dueDate: null, slot: plan ? slotPart(step.trim()) : null }, plan && slot ? `First step planned for ${formatRelativeDay(slot.date).toLowerCase()} at ${slot.start}` : 'First step added as a task');
    } else if (outcome === 'decide') {
      if (decideMode === 'now') {
        if (!decision.trim()) return setError('Write what you decided.');
        onApply({ kind: 'decide', decision: decision.trim(), followUp: followUp.trim() ? { title: followUp.trim(), dueDate: null } : null }, 'Decision recorded');
      } else {
        if (!decideBy || decideBy < today()) return setError('Pick a day from today onwards.');
        onApply({ kind: 'decideBy', date: decideBy }, `You will decide by ${formatDay(decideBy)}`);
      }
    } else if (outcome === 'later') {
      if (!later || later <= today()) return setError('Pick a day after today.');
      onApply({ kind: 'later', date: later }, `It will come back on ${formatDay(later)}`);
    } else {
      onApply({ kind: 'release' }, 'Let go');
    }
  };

  const labels: Record<Outcome, string> = { task: 'Make task', explore: 'Add first step', decide: decideMode === 'now' ? 'Record decision' : 'Set the day', later: 'Park until then', release: 'Let it go' };

  return (
    <div className="stack gap-4 sort">
      <div>
        <p className="sort__title">{thought.title}</p>
        {thought.description && <p className="small muted">{thought.description}</p>}
        <p className="xs muted mt-1">{age === 0 ? 'Captured today' : `Captured ${age} day${age === 1 ? '' : 's'} ago`}{thought.dueDate ? `, ${formatRelativeDay(thought.dueDate).toLowerCase()} is its date` : ''}</p>
      </div>

      <div className="sort__why" role="note">
        <span className="strong">Suggested: {OUTCOMES.find((o) => o.value === suggestion.outcome)?.label}.</span> {suggestion.why}
      </div>

      <div className="sort__options" role="radiogroup" aria-label="What should happen to this thought?">
        {OUTCOMES.map((o) => (
          <label key={o.value} className="sort__option" data-selected={outcome === o.value}>
            <input type="radio" name={`${idPrefix}-o`} value={o.value} checked={outcome === o.value} onChange={() => { setOutcome(o.value); setError(''); }} />
            <o.icon size={16} aria-hidden="true" />
            <span className="grow">
              <span className="strong">{o.label}</span>
              <span className="small muted sort__hint">{o.hint}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="stack gap-3">
        {outcome === 'task' && (
          <>
            <Field label="Task" htmlFor={`${idPrefix}-title`}>
              <input id={`${idPrefix}-title`} className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <div className="form-grid">
              <Field label="Due date" optional htmlFor={`${idPrefix}-due`}>
                <input id={`${idPrefix}-due`} type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} />
              </Field>
              <Field label="How long" htmlFor={`${idPrefix}-min`}>
                <select id={`${idPrefix}-min`} className="select" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                  {[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </Field>
            </div>
          </>
        )}

        {outcome === 'explore' && (
          <Field label="What is the smallest first step?" hint="Something you could do in half an hour that would show if this is worth more." htmlFor={`${idPrefix}-step`}>
            <input id={`${idPrefix}-step`} className="input" value={step} onChange={(e) => setStep(e.target.value)} placeholder="e.g. List three customers who might want this" />
          </Field>
        )}

        {outcome === 'decide' && (
          <>
            <div className="chips" role="group" aria-label="Decide now or pick a day">
              <button type="button" className="chip" aria-pressed={decideMode === 'now'} onClick={() => setDecideMode('now')}>I have decided</button>
              <button type="button" className="chip" aria-pressed={decideMode === 'day'} onClick={() => setDecideMode('day')}>Pick a day to decide by</button>
            </div>
            {decideMode === 'now' ? (
              <>
                <Field label="What did you decide?" htmlFor={`${idPrefix}-dec`}>
                  <textarea id={`${idPrefix}-dec`} className="textarea" rows={3} value={decision} onChange={(e) => setDecision(e.target.value)} />
                </Field>
                <Field label="First step after deciding" optional htmlFor={`${idPrefix}-fu`}>
                  <input id={`${idPrefix}-fu`} className="input" value={followUp} onChange={(e) => setFollowUp(e.target.value)} placeholder="e.g. Email the client the new rates" />
                </Field>
              </>
            ) : (
              <Field label="Decide by" hint="It comes back to you then, and Today reminds you when it is close." htmlFor={`${idPrefix}-by`}>
                <input id={`${idPrefix}-by`} type="date" className="input" value={decideBy} min={today()} onChange={(e) => setDecideBy(e.target.value)} />
              </Field>
            )}
          </>
        )}

        {outcome === 'later' && (
          <>
            <div className="chips" role="group" aria-label="Quick dates">
              {[{ l: 'Tomorrow', d: 1 }, { l: 'Next week', d: 7 }, { l: 'In two weeks', d: 14 }, { l: 'Next month', d: 30 }].map((o) => (
                <button key={o.l} type="button" className="chip" aria-pressed={later === addDays(today(), o.d)} onClick={() => setLater(addDays(today(), o.d))}>{o.l}</button>
              ))}
            </div>
            <Field label="Bring it back on" htmlFor={`${idPrefix}-later`}>
              <input id={`${idPrefix}-later`} type="date" className="input" value={later} min={addDays(today(), 1)} onChange={(e) => setLater(e.target.value)} />
            </Field>
          </>
        )}

        {(outcome === 'task' || outcome === 'explore') && (
          <label className="check">
            <input type="checkbox" checked={plan} disabled={!slot} onChange={(e) => setPlan(e.target.checked)} />
            <span>
              {slot ? `Put it in my plan: ${formatRelativeDay(slot.date)} at ${slot.start}, ${slotMinutes} minutes` : 'No free time found in your availability for the next two weeks'}
            </span>
          </label>
        )}

        {outcome !== 'release' && workspaces.length > 0 && (
          <Field label="Workspace" optional hint={!thought.workspaceId && wsSuggestion && workspaceId === wsSuggestion.workspaceId ? wsSuggestion.why : undefined} htmlFor={`${idPrefix}-ws`}>
            <select id={`${idPrefix}-ws`} className="select" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
              <option value="">No workspace</option>
              {workspaces.map((w) => <option key={w.id} value={w.id}>{w.title}</option>)}
            </select>
          </Field>
        )}
        {ws && outcome === 'later' && <p className="xs muted">It stays linked to {ws.title}.</p>}
        {error && <p className="field__error" role="alert">{error}</p>}
      </div>

      <div className="row gap-2 sort__foot">
        <Button variant="ghost" onClick={onSkip}>Skip for now</Button>
        <span className="grow" />
        <Button variant="outline" onClick={onClose}>Stop sorting</Button>
        <Button variant="primary" onClick={apply}>
          {labels[outcome]} <IconArrowRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
