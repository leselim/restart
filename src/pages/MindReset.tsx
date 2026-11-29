import { useEffect, useId, useMemo, useRef, useState, type ClipboardEvent, type FormEvent, type ReactNode } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link, navigate } from '../lib/router';
import { Page } from '../components/Shell';
import { Button, Field, cx, useToast } from '../components/ui';
import { IconArrowLeft, IconArrowRight, IconCheck, IconChoice, IconClose, IconIdea, IconPlus, IconRelease, IconStar, IconTasks } from '../components/icons';
import { addScheduleEntries, completeMindReset, sortThought, type ResetCreated } from '../lib/data/mutations';
import { buildResetPlan, entriesForBlocks } from '../lib/logic/resetPlan';
import { findConflicts, suggestSlot } from '../lib/logic/schedule';
import { addDays, formatRelativeDay, startOfWeek, toLocalDate, today } from '../lib/dates';
import { uid } from '../lib/id';
import type { MindReset as MindResetRecord, Tint } from '../lib/types';

// ---------------------------------------------------------------------------
// The 10-minute mind reset: four boxes (tasks, choices, ideas, release), one at a time.
// Lists autosave on this device while you work. What you release is kept in memory only.
// ---------------------------------------------------------------------------

const DRAFT_KEY = 'restart.mind-reset';
const MAX_ITEMS = 25;

type BoxKey = 'tasks' | 'choices' | 'ideas' | 'release';

interface Item {
  id: string;
  text: string;
}

interface Draft {
  step: number;
  tasks: Item[];
  today: string[];
  choices: Item[];
  settleId: string | null;
  settleStep: string;
  settleDue: string;
  ideas: Item[];
  beginId: string | null;
  beginDate: string;
  beginStart: string;
}

const BOXES: Record<BoxKey, { label: string; tint: Tint; icon: typeof IconTasks; purpose: string }> = {
  tasks: { label: 'Tasks', tint: 'sky', icon: IconTasks, purpose: 'Small jobs and errands you keep remembering.' },
  choices: { label: 'Choices', tint: 'lavender', icon: IconChoice, purpose: 'Decisions you haven’t made yet.' },
  ideas: { label: 'Ideas', tint: 'butter', icon: IconIdea, purpose: 'Sparks and plans you want to keep.' },
  release: { label: 'Release', tint: 'mint', icon: IconRelease, purpose: 'Worries you can’t control.' },
};

const STEP_LABELS = ['Set up', 'Tasks', 'Choices', 'Ideas', 'Release'];
const DONE = 5;

function defaults(db: ReturnType<typeof useDb>): Draft {
  const t = today();
  const tomorrow = addDays(t, 1);
  const slot = suggestSlot(db.schedule, db.preferences.availability, 30, tomorrow, 14);
  return {
    step: 0,
    tasks: [],
    today: [],
    choices: [],
    settleId: null,
    settleStep: '',
    settleDue: addDays(startOfWeek(t, db.preferences.weekStartsOn), 6),
    ideas: [],
    beginId: null,
    beginDate: slot?.date ?? tomorrow,
    beginStart: slot?.start ?? '18:30',
  };
}

function readDraft(fallback: Draft): Draft {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return fallback;
    const d = JSON.parse(raw) as Partial<Draft>;
    const items = (x: unknown): Item[] =>
      Array.isArray(x) ? x.filter((i): i is Item => !!i && typeof i.id === 'string' && typeof i.text === 'string').slice(0, MAX_ITEMS) : [];
    const tasks = items(d.tasks);
    const choices = items(d.choices);
    const ideas = items(d.ideas);
    return {
      step: typeof d.step === 'number' && d.step >= 0 && d.step < DONE ? Math.floor(d.step) : 0,
      tasks,
      today: Array.isArray(d.today) ? d.today.filter((id) => tasks.some((t) => t.id === id)).slice(0, 3) : [],
      choices,
      settleId: choices.some((c) => c.id === d.settleId) ? (d.settleId as string) : null,
      settleStep: typeof d.settleStep === 'string' ? d.settleStep : '',
      settleDue: typeof d.settleDue === 'string' && d.settleDue ? d.settleDue : fallback.settleDue,
      ideas,
      beginId: ideas.some((i) => i.id === d.beginId) ? (d.beginId as string) : null,
      beginDate: typeof d.beginDate === 'string' && d.beginDate ? d.beginDate : fallback.beginDate,
      beginStart: typeof d.beginStart === 'string' && d.beginStart ? d.beginStart : fallback.beginStart,
    };
  } catch {
    return fallback;
  }
}

function saveDraft(d: Draft | null) {
  try {
    if (d) window.localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    else window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* Storage can be unavailable (private mode). The reset still works for this visit. */
  }
}

const cleanLine = (s: string) => s.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim().slice(0, 160);

export function MindReset() {
  const db = useDb();
  const store = useStore();
  const [draft, setDraft] = useState<Draft>(() => readDraft(defaults(db)));
  const [release, setRelease] = useState<Item[]>([]);
  const [result, setResult] = useState<{ record: MindResetRecord; created: ResetCreated } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  const step = result ? DONE : draft.step;
  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

  useEffect(() => {
    if (!result) saveDraft(draft);
  }, [draft, result]);

  // Move focus to the step heading when the step changes, so screen readers announce it.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    headingRef.current?.focus({ preventScroll: true });
    document.querySelector('.canvas__scroll')?.scrollTo({ top: 0 });
  }, [step]);

  const goTo = (n: number) => patch({ step: Math.min(Math.max(n, 0), DONE - 1) });

  const finish = () => {
    const tasks = draft.tasks.map((t) => ({ title: t.text, today: draft.today.includes(t.id) }));
    const choices = draft.choices.map((c) => ({
      title: c.text,
      settle: c.id === draft.settleId && draft.settleStep.trim() ? { step: draft.settleStep, dueDate: draft.settleDue || today() } : undefined,
    }));
    const ideas = draft.ideas.map((i) => ({
      title: i.text,
      begin: i.id === draft.beginId ? { date: draft.beginDate, start: draft.beginStart, durationMinutes: 30 } : undefined,
    }));
    const done = completeMindReset(store.get(), { tasks, choices, ideas, releasedCount: release.length });
    store.update(() => done.db);
    saveDraft(null);
    setRelease([]);
    setResult({ record: done.reset, created: done.created });
  };

  const startAgain = () => {
    setResult(null);
    setDraft(defaults(db));
  };

  const counts: Record<BoxKey, number> = { tasks: draft.tasks.length, choices: draft.choices.length, ideas: draft.ideas.length, release: release.length };
  const lastReset = db.resets[0];
  const activeBox: BoxKey | null = step >= 1 && step <= 4 ? (['tasks', 'choices', 'ideas', 'release'] as const)[step - 1] : null;

  return (
    <Page title="Mind reset" lead="Ten minutes to move what’s looping in your head onto the page, then a plan for what matters.">
      <div className="reset">
        {step < DONE && <Stepper step={step} onGo={goTo} />}

        <div className={cx('reset__layout', step === DONE && 'reset__layout--done')}>
          <section className="reset__main" aria-labelledby="reset-title">
            {step === 0 && <SetUp headingRef={headingRef} onStart={() => goTo(1)} hasDraft={counts.tasks + counts.choices + counts.ideas > 0} />}

            {step === 1 && (
              <StepFrame
                headingRef={headingRef}
                n={1}
                box="tasks"
                title="Dump every task."
                lead="All the little jobs and nagging errands looping in your head. Move them from your mind to the page."
                move="Choose the one to three you’ll finish today. They’ll wait for you on your overview."
                onBack={() => goTo(0)}
                onNext={() => goTo(2)}
                nextLabel="Continue to choices"
                canSkip={counts.tasks === 0}
              >
                <AddRow label="Add a task" placeholder="e.g. Call the bank back" full={draft.tasks.length >= MAX_ITEMS} onAdd={(lines) => patch({ tasks: [...draft.tasks, ...lines.map((text) => ({ id: uid('ri'), text }))].slice(0, MAX_ITEMS) })} />
                <ItemList
                  empty="Nothing yet. Start with whatever nags you most."
                  items={draft.tasks}
                  onRemove={(id) => patch({ tasks: draft.tasks.filter((t) => t.id !== id), today: draft.today.filter((x) => x !== id) })}
                  lead={(item) => {
                    const on = draft.today.includes(item.id);
                    const blocked = !on && draft.today.length >= 3;
                    return (
                      <button
                        type="button"
                        className="tick"
                        aria-pressed={on}
                        aria-label={`Finish “${item.text}” today`}
                        title={blocked ? 'Three is plenty for one day' : on ? 'Finishing today' : 'Finish today'}
                        disabled={blocked}
                        onClick={() => patch({ today: on ? draft.today.filter((x) => x !== item.id) : [...draft.today, item.id] })}
                      >
                        <IconCheck aria-hidden="true" />
                      </button>
                    );
                  }}
                  trail={(item) => draft.today.includes(item.id) && <span className="badge badge--info">Today</span>}
                />
                {draft.tasks.length > 0 && (
                  <p className="reset__count small muted" aria-live="polite">
                    {draft.today.length === 0 ? 'Tap a circle to choose up to three for today.' : `${draft.today.length} of 3 chosen for today.`}
                  </p>
                )}
              </StepFrame>
            )}

            {step === 2 && (
              <StepFrame
                headingRef={headingRef}
                n={2}
                box="choices"
                title="Write down the choices you keep avoiding."
                lead="Every decision you haven’t made stays open in the background, slowly using up your energy."
                move="Choose one to settle this week, and write the smallest step toward it."
                onBack={() => goTo(1)}
                onNext={() => goTo(3)}
                nextLabel="Continue to ideas"
                canSkip={draft.choices.length === 0}
              >
                <AddRow label="Add a choice" placeholder="e.g. Should I ask for a raise?" full={draft.choices.length >= MAX_ITEMS} onAdd={(lines) => patch({ choices: [...draft.choices, ...lines.map((text) => ({ id: uid('ri'), text }))].slice(0, MAX_ITEMS) })} />
                <ItemList
                  empty="Nothing yet. What have you been putting off deciding?"
                  items={draft.choices}
                  onRemove={(id) => patch({ choices: draft.choices.filter((c) => c.id !== id), ...(draft.settleId === id ? { settleId: null } : {}) })}
                  lead={(item) => {
                    const on = draft.settleId === item.id;
                    return (
                      <button type="button" className="tick" aria-pressed={on} aria-label={`Settle “${item.text}” this week`} title={on ? 'Settling this week' : 'Settle this week'} onClick={() => patch({ settleId: on ? null : item.id })}>
                        <IconCheck aria-hidden="true" />
                      </button>
                    );
                  }}
                  trail={(item) => draft.settleId === item.id && <span className="badge badge--info">This week</span>}
                />
                {draft.settleId && (
                  <div className="reset__plan enter">
                    <div className="form-grid">
                      <Field label="Smallest step toward it" htmlFor="rs-step" className="span-2" hint="Something you could do in 15 minutes or less.">
                        <input id="rs-step" className="input" value={draft.settleStep} onChange={(e) => patch({ settleStep: e.target.value })} placeholder="e.g. Check what the renewal date is" maxLength={160} autoComplete="off" />
                      </Field>
                      <Field label="Do it by" htmlFor="rs-due">
                        <input id="rs-due" className="input" type="date" min={today()} value={draft.settleDue} onChange={(e) => patch({ settleDue: e.target.value })} />
                      </Field>
                    </div>
                  </div>
                )}
              </StepFrame>
            )}

            {step === 3 && (
              <StepFrame
                headingRef={headingRef}
                n={3}
                box="ideas"
                title="Park your ideas somewhere safe."
                lead="Unfinished plans and random sparks keep circling when they have nowhere to go."
                move="Mark the one that excites you most, then block 30 minutes to begin."
                onBack={() => goTo(2)}
                onNext={() => goTo(4)}
                nextLabel="Continue to release"
                canSkip={draft.ideas.length === 0}
              >
                <AddRow label="Add an idea" placeholder="e.g. Start a weekend photo walk" full={draft.ideas.length >= MAX_ITEMS} onAdd={(lines) => patch({ ideas: [...draft.ideas, ...lines.map((text) => ({ id: uid('ri'), text }))].slice(0, MAX_ITEMS) })} />
                <ItemList
                  empty="Nothing yet. What have you been meaning to try?"
                  items={draft.ideas}
                  onRemove={(id) => patch({ ideas: draft.ideas.filter((i) => i.id !== id), ...(draft.beginId === id ? { beginId: null } : {}) })}
                  lead={(item) => {
                    const on = draft.beginId === item.id;
                    return (
                      <button type="button" className={cx('star', on && 'is-on')} aria-pressed={on} aria-label={`Begin “${item.text}” first`} title={on ? 'Beginning this first' : 'Begin this first'} onClick={() => patch({ beginId: on ? null : item.id })}>
                        <IconStar aria-hidden="true" />
                      </button>
                    );
                  }}
                  trail={(item) => draft.beginId === item.id && <span className="badge badge--warn">Begin first</span>}
                />
                {draft.beginId && <BeginPlan draft={draft} onChange={patch} />}
              </StepFrame>
            )}

            {step === 4 && (
              <StepFrame
                headingRef={headingRef}
                n={4}
                box="release"
                title="Write what you’re ready to release."
                lead="The worries you can’t control, but keep playing on repeat anyway."
                move={<>Read each one slowly, then tell yourself: “This isn’t mine to hold anymore.”</>}
                note="Nothing you write in this box is saved. It disappears when you let it go."
                onBack={() => goTo(3)}
                onNext={finish}
                nextLabel={release.length ? 'Let them go' : 'Finish reset'}
                nextIcon="done"
              >
                <AddRow label="Add something to release" placeholder="e.g. The awkward thing I said last week" full={release.length >= MAX_ITEMS} onAdd={(lines) => setRelease((r) => [...r, ...lines.map((text) => ({ id: uid('ri'), text }))].slice(0, MAX_ITEMS))} />
                <ItemList muted empty="Nothing yet. Name what keeps replaying." items={release} onRemove={(id) => setRelease((r) => r.filter((x) => x.id !== id))} />
              </StepFrame>
            )}

            {step === DONE && result && <Done record={result.record} created={result.created} onAgain={startAgain} headingRef={headingRef} />}
          </section>

          {step < DONE && (
            <aside className="reset__aside" aria-label="Your four boxes">
              <h2 className="h-label">Your four boxes</h2>
              <ul className="reset-boxes">
                {(Object.keys(BOXES) as BoxKey[]).map((k) => {
                  const b = BOXES[k];
                  return (
                    <li key={k} className={cx('reset-box', `tint-${b.tint}`, activeBox === k && 'is-active')} aria-current={activeBox === k ? 'step' : undefined}>
                      <b.icon aria-hidden="true" />
                      <span className="reset-box__name">{b.label}</span>
                      <span className="reset-box__count num">{counts[k]}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="small muted">
                {lastReset ? `Last reset: ${formatRelativeDay(toLocalDate(new Date(lastReset.createdAt))).toLowerCase()}.` : 'About two minutes a box. Your lists save as you go.'}
              </p>
            </aside>
          )}
        </div>
      </div>
    </Page>
  );
}

// ---------- Pieces ----------

function Stepper({ step, onGo }: { step: number; onGo: (n: number) => void }) {
  return (
    <nav aria-label="Mind reset progress" className="reset-steps">
      <ol>
        {STEP_LABELS.map((label, i) => (
          <li key={label} className={cx(i < step && 'is-done', i === step && 'is-current')}>
            <button type="button" onClick={() => onGo(i)} aria-current={i === step ? 'step' : undefined}>
              <span className="reset-steps__bar" aria-hidden="true" />
              <span className="reset-steps__label">
                <span className="num">{String(i + 1).padStart(2, '0')}</span> {label}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function SetUp({ onStart, hasDraft, headingRef }: { onStart: () => void; hasDraft: boolean; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  return (
    <div className="reset__panel enter">
      <p className="reset__eyebrow"><span>Step 1 of 5</span><span className="reset__tag">Set up</span></p>
      <h2 id="reset-title" ref={headingRef} tabIndex={-1} className="reset__title">
        Declutter your <span className="emphasis-pill">mind</span> in under 10 minutes.
      </h2>
      <p className="reset__lead">Everything looping in your head belongs in one of four boxes. Take them one at a time and keep what matters.</p>
      <ul className="reset-grid">
        {(Object.keys(BOXES) as BoxKey[]).map((k) => {
          const b = BOXES[k];
          return (
            <li key={k} className={cx('reset-grid__box', `tint-${b.tint}`)}>
              <span className="reset-grid__icon" aria-hidden="true"><b.icon /></span>
              <h3>{b.label}</h3>
              <p className="small">{b.purpose}</p>
            </li>
          );
        })}
      </ul>
      <div className="reset__foot">
        <Button variant="primary" size="lg" onClick={onStart}>
          {hasDraft ? 'Pick up where you left off' : 'Start with tasks'} <IconArrowRight aria-hidden="true" />
        </Button>
        <span className="small muted">Everything is skippable. Nothing is saved until you finish.</span>
      </div>
    </div>
  );
}

function StepFrame({
  n,
  box,
  title,
  lead,
  move,
  note,
  children,
  onBack,
  onNext,
  nextLabel,
  nextIcon,
  canSkip,
  headingRef,
}: {
  n: number;
  box: BoxKey;
  title: string;
  lead: string;
  move: ReactNode;
  note?: string;
  children: ReactNode;
  onBack: () => void;
  onNext: () => void;
  nextLabel: string;
  nextIcon?: 'done';
  canSkip?: boolean;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const b = BOXES[box];
  return (
    <div className="reset__panel enter" key={n}>
      <p className="reset__eyebrow">
        <span>Step {n + 1} of 5</span>
        <span className="reset__tag">{b.label}</span>
      </p>
      <h2 id="reset-title" ref={headingRef} tabIndex={-1} className="reset__title">
        {title}
      </h2>
      <p className="reset__lead">{lead}</p>

      <div className="reset__work">{children}</div>

      <div className="reset__move">
        <p className="reset__move-label">Your next move</p>
        <p className="reset__move-text">{move}</p>
        {note && <p className="reset__move-note small">{note}</p>}
      </div>

      <div className="reset__foot reset__foot--split">
        <Button variant="ghost" onClick={onBack}>
          <IconArrowLeft aria-hidden="true" /> Back
        </Button>
        <Button variant="primary" onClick={onNext}>
          {canSkip && !nextIcon ? 'Skip this box' : nextLabel} {nextIcon === 'done' ? <IconCheck aria-hidden="true" /> : <IconArrowRight aria-hidden="true" />}
        </Button>
      </div>
    </div>
  );
}

function AddRow({ label, placeholder, onAdd, full }: { label: string; placeholder: string; onAdd: (lines: string[]) => void; full: boolean }) {
  const [value, setValue] = useState('');
  const id = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const line = cleanLine(value);
    if (!line || full) return;
    onAdd([line]);
    setValue('');
  };
  // Pasting a list adds one item per line.
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!/\r?\n/.test(text.trim())) return;
    e.preventDefault();
    const lines = text.split(/\r?\n/).map(cleanLine).filter(Boolean);
    if (lines.length) onAdd(lines);
  };
  return (
    <form className="reset-add" onSubmit={submit} noValidate>
      <label className="sr-only" htmlFor={id}>{label}</label>
      <input id={id} className="input" value={value} onChange={(e) => setValue(e.target.value)} onPaste={paste} placeholder={full ? 'That’s plenty for one reset' : placeholder} maxLength={160} autoComplete="off" disabled={full} data-autofocus />
      <Button type="submit" variant="outline" disabled={full || !value.trim()}>
        <IconPlus aria-hidden="true" /> Add
      </Button>
    </form>
  );
}

function ItemList({
  items,
  empty,
  onRemove,
  lead,
  trail,
  muted,
}: {
  items: Item[];
  empty: string;
  onRemove: (id: string) => void;
  lead?: (item: Item) => ReactNode;
  trail?: (item: Item) => ReactNode;
  muted?: boolean;
}) {
  if (!items.length) return <p className="reset-empty small muted">{empty}</p>;
  return (
    <ul className={cx('reset-list', muted && 'reset-list--muted')}>
      {items.map((item) => (
        <li key={item.id} className="reset-list__item enter">
          {lead?.(item)}
          <span className="reset-list__text">{item.text}</span>
          {trail?.(item)}
          <button type="button" className="reset-list__remove" aria-label={`Remove “${item.text}”`} onClick={() => onRemove(item.id)}>
            <IconClose aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function BeginPlan({ draft, onChange }: { draft: Draft; onChange: (p: Partial<Draft>) => void }) {
  const db = useDb();
  const conflicts = useMemo(
    () => (draft.beginDate && draft.beginStart ? findConflicts(db.schedule, { date: draft.beginDate, start: draft.beginStart, durationMinutes: 30 }) : []),
    [db.schedule, draft.beginDate, draft.beginStart],
  );
  return (
    <div className="reset__plan enter">
      <div className="form-grid">
        <Field label="Block 30 minutes on" htmlFor="rb-date">
          <input id="rb-date" className="input" type="date" min={today()} value={draft.beginDate} onChange={(e) => onChange({ beginDate: e.target.value })} />
        </Field>
        <Field label="At" htmlFor="rb-time">
          <input id="rb-time" className="input" type="time" step={900} value={draft.beginStart} onChange={(e) => onChange({ beginStart: e.target.value })} />
        </Field>
      </div>
      {conflicts.length > 0 && (
        <p className="small warn-text mt-3" role="status">
          This overlaps “{conflicts[0].title}” on your planner. It will be added alongside it, nothing is replaced.
        </p>
      )}
    </div>
  );
}

function Done({ record, created, onAgain, headingRef }: { record: MindResetRecord; created: ResetCreated; onAgain: () => void; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const [approved, setApproved] = useState(false);
  // Computed once from what the reset just produced, so the proposal does not shift while the person reads it.
  const plan = useMemo(() => buildResetPlan(store.get(), created), []); // eslint-disable-line react-hooks/exhaustive-deps
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const thoughtOf = (id: string) => db.thoughts.find((x) => x.id === id);
  const approve = () => {
    store.update((d) => addScheduleEntries(d, entriesForBlocks(plan.blocks)));
    setApproved(true);
    toast.show(`Added ${plural(plan.blocks.length, 'block')} to your plan`);
  };
  const setDay = (id: string, kind: 'decideBy' | 'later', days: number) => store.update((d) => sortThought(d, id, { kind, date: addDays(today(), days) }).db);
  const next = plan.next;
  const nothing = record.tasks + record.choices + record.ideas + record.released === 0;
  const dayLabel = (date: string) => (date === today() ? 'today' : formatRelativeDay(date).toLowerCase());

  return (
    <div className="reset__panel enter rplan">
      <p className="reset__eyebrow">Reset complete</p>
      <h2 id="reset-title" ref={headingRef} tabIndex={-1} className="reset__title">
        Here is what <span className="emphasis-pill">matters</span> now.
      </h2>
      {nothing ? (
        <p className="reset__lead">You did not add anything this time. Come back whenever your head gets busy.</p>
      ) : (
        <p className="reset__lead">Nothing goes on your calendar until you approve it below.</p>
      )}

      {next.kind !== 'add_material' && (
        <section className="rplan__block" aria-labelledby="rp-next">
          <h3 id="rp-next" className="h-label">Start with</h3>
          <p className="rplan__big">{next.title}</p>
          <ul className="because">{next.because.slice(0, 3).map((b) => <li key={b}>{b}</li>)}</ul>
          <div className="row gap-2 mt-3">
            <Button variant="primary" onClick={() => navigate(next.cta.to)}><IconArrowRight aria-hidden="true" /> {next.cta.label}</Button>
          </div>
        </section>
      )}

      {(created.focusTasks.length > 0 || record.focusTasks > 0) && (
        <section className="rplan__block" aria-labelledby="rp-today">
          <h3 id="rp-today" className="h-label">Today, fitted to your time</h3>
          <p className="small">{plan.fit}</p>
          {plan.blocks.length > 0 && (
            <ul className="rplan__list">
              {plan.blocks.map((b) => (
                <li key={b.task.id}>
                  <span className="strong">{b.task.title}</span>
                  <span className="muted small">{dayLabel(b.date)} at {b.start}, {b.minutes} minutes</span>
                </li>
              ))}
            </ul>
          )}
          {plan.unplaced.length > 0 && <p className="small muted">No free time found for: {plan.unplaced.map((x) => x.title).join(', ')}.</p>}
          {plan.blocks.length > 0 && (
            <div className="row gap-2 mt-3">
              {approved ? <span className="badge badge--good"><IconCheck size={12} aria-hidden="true" /> Added to your plan</span> : <Button variant="outline" onClick={approve}>Add {plan.blocks.length === 1 ? 'this' : 'these'} to my plan</Button>}
              {approved && <Link to="/planner" className="link-btn">Open planner</Link>}
            </div>
          )}
        </section>
      )}

      {plan.canWait.length > 0 && (
        <section className="rplan__block" aria-labelledby="rp-wait">
          <h3 id="rp-wait" className="h-label">Can wait</h3>
          <p className="small">{plural(plan.canWait.length, 'task')} saved without a date, so nothing is pressing you.{' '}
            <Link to="/thoughts?tab=tasks" className="link-btn">See tasks</Link></p>
        </section>
      )}

      {created.choices.length > 0 && (
        <section className="rplan__block" aria-labelledby="rp-dec">
          <h3 id="rp-dec" className="h-label">Decisions that need attention</h3>
          <ul className="rplan__list">
            {created.choices.map((c) => {
              const th = thoughtOf(c.thoughtId);
              return (
                <li key={c.thoughtId}>
                  <span className="strong">{c.title}</span>
                  {c.step ? (
                    <span className="muted small">First step: {c.step.title}{c.step.dueDate ? `, by ${dayLabel(c.step.dueDate)}` : ''}</span>
                  ) : th?.decideBy ? (
                    <span className="muted small">Decide by {dayLabel(th.decideBy)}. Today will remind you.</span>
                  ) : (
                    <span className="chips" role="group" aria-label={`Decide “${c.title}” by`}>
                      <span className="small muted">Decide by</span>
                      {[{ l: 'Tomorrow', d: 1 }, { l: 'In 3 days', d: 3 }, { l: 'Next week', d: 7 }].map((o) => (
                        <button key={o.l} type="button" className="chip" onClick={() => setDay(c.thoughtId, 'decideBy', o.d)}>{o.l}</button>
                      ))}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {created.ideas.length > 0 && (
        <section className="rplan__block" aria-labelledby="rp-idea">
          <h3 id="rp-idea" className="h-label">Ideas</h3>
          <ul className="rplan__list">
            {created.ideas.map((i) => {
              const th = thoughtOf(i.thoughtId);
              return (
                <li key={i.thoughtId}>
                  <span className="strong">{i.title}</span>
                  {i.step && i.date ? (
                    <span className="muted small">First step planned for {dayLabel(i.date)} at {i.start}</span>
                  ) : th?.reviewOn && th.reviewOn > today() ? (
                    <span className="muted small">You will look at it again {dayLabel(th.reviewOn)}.</span>
                  ) : (
                    <span className="chips" role="group" aria-label={`Look at “${i.title}” again`}>
                      <span className="small muted">Look again</span>
                      {[{ l: 'Next week', d: 7 }, { l: 'In a month', d: 30 }].map((o) => (
                        <button key={o.l} type="button" className="chip" onClick={() => setDay(i.thoughtId, 'later', o.d)}>{o.l}</button>
                      ))}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {record.released > 0 && (
        <section className="rplan__block" aria-labelledby="rp-rel">
          <h3 id="rp-rel" className="h-label">Released</h3>
          <p className="small">{plural(record.released, 'worry', 'worries')} let go. They were never saved.</p>
        </section>
      )}

      <div className="reset__foot">
        <Button variant="primary" onClick={() => navigate('/')}>Back to Today</Button>
        <Button variant="ghost" onClick={onAgain}>Start another</Button>
      </div>
    </div>
  );
}
