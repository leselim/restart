import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link, navigate, useLocation } from '../lib/router';
import { Page } from '../components/Shell';
import { CheckpointCard } from '../components/CheckpointCard';
import { CATEGORY_LABEL } from '../components/QuickCapture';
import { Button, EmptyState, Field, IconButton, Menu, Segmented, STATUS_LABEL, UNDERSTANDING_LABEL, cx, useConfirm, useToast } from '../components/ui';
import {
  IconAlert,
  IconArrowLeft,
  IconCheckCircle,
  IconClose,
  IconExternal,
  IconLearning,
  IconPause,
  IconPlay,
  IconPlus,
  IconResumeAt,
  IconStop,
  IconThoughts,
  IconTimer,
  IconTrash,
} from '../components/icons';
import { addThought, discardSession, finishSession, startSession, suggestedStatus, updateActiveSession, type FinishInput } from '../lib/data/mutations';
import { elapsedMs, endSession, isUnattended, pauseSession, reopenSession, resumeSession, timerState, touch, trimToLastActivity } from '../lib/logic/session';
import { latestCheckpoint } from '../lib/logic/insights';
import { studyQueue } from '../lib/logic/schedule';
import { formatDuration, formatMinutes } from '../lib/dates';
import { useNow } from '../lib/hooks';
import { uid } from '../lib/id';
import type { ActiveSession, Checkpoint, ConceptLevel, ThoughtCategory, TopicStatus, Understanding } from '../lib/types';

export function Session() {
  const db = useDb();
  const [finished, setFinished] = useState<{ checkpoint: Checkpoint; minutes: number; followUp: boolean } | null>(null);

  if (finished) return <SessionDone {...finished} onAgain={() => setFinished(null)} />;
  if (!db.activeSession) return <SessionSetup />;
  if (db.activeSession.phase === 'wrapping') return <CheckpointStep session={db.activeSession} onDone={setFinished} />;
  return <Workspace session={db.activeSession} />;
}

// ---------------------------------------------------------------------------
// Setup

const TASK_PRESETS = ['Learn new material', 'Review', 'Practice exercises', 'Read', 'Revise notes'];

function SessionSetup() {
  const db = useDb();
  const store = useStore();
  const { query } = useLocation();
  const id = useId();
  const activeCourses = db.courses.filter((c) => !c.archived).sort((a, b) => a.order - b.order);
  const queryTopic = db.topics.find((t) => t.id === query.get('topic'));
  const fallback = studyQueue(db)[0];
  const initialTopic = queryTopic ?? fallback;
  const [courseId, setCourseId] = useState(initialTopic?.courseId ?? activeCourses[0]?.id ?? '');
  const [topicId, setTopicId] = useState(initialTopic?.id ?? '');
  const [task, setTask] = useState(query.get('task') ?? (initialTopic?.status === 'needs_review' ? 'Review' : initialTopic?.status === 'in_progress' ? 'Learn new material' : 'Learn new material'));
  const [objective, setObjective] = useState('');
  const [timer, setTimer] = useState<string>(String(db.preferences.focusTimerMinutes || 0));
  const [error, setError] = useState('');
  const entryId = query.get('entry');
  const entry = entryId ? db.schedule.find((e) => e.id === entryId) : undefined;

  const topics = db.topics.filter((t) => t.courseId === courseId).sort((a, b) => {
    const ma = db.modules.find((m) => m.id === a.moduleId)?.order ?? 0;
    const mb = db.modules.find((m) => m.id === b.moduleId)?.order ?? 0;
    return ma - mb || a.order - b.order;
  });
  const topic = db.topics.find((t) => t.id === topicId);
  const cp = topic ? latestCheckpoint(db, { topicId: topic.id }) : null;

  useEffect(() => {
    if (!topics.find((t) => t.id === topicId)) setTopicId(topics.find((t) => t.status !== 'completed')?.id ?? topics[0]?.id ?? '');
  }, [courseId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (cp?.nextAction && !objective) setObjective(cp.nextAction);
  }, [cp?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!activeCourses.length) {
    return (
      <Page title="Study session">
        <EmptyState icon={<IconLearning />} title="Add something to study first" action={<Button variant="primary" onClick={() => navigate('/learning?new=1')}><IconPlus aria-hidden="true" /> Add a course</Button>}>
          A session is always tied to a topic, so your place can be saved when you finish.
        </EmptyState>
      </Page>
    );
  }

  const start = (e: React.FormEvent) => {
    e.preventDefault();
    if (!topicId) return setError('Choose a topic to study');
    const minutes = Number(timer);
    store.update((d) => startSession(d, { courseId, topicId, task: task.trim() || 'Study', objective: objective.trim(), timerMinutes: minutes > 0 ? minutes : null, scheduleEntryId: entry?.id ?? null }));
  };

  return (
    <Page title="Start a session" lead="Pick what you’re studying. When you finish, RESTART saves exactly where you stopped.">
      <div className="split split--wide-aside">
        <form className="stack gap-5" onSubmit={start} noValidate>
          {entry && (
            <div className="notice notice--info">
              <IconTimer aria-hidden="true" />
              <div className="notice__body">
                Planned session: <strong>{entry.title}</strong> at {entry.start} for {formatMinutes(entry.durationMinutes)}. It will be ticked off when you save your checkpoint.
              </div>
            </div>
          )}
          <div className="form-grid">
            <Field label="Course" htmlFor={`${id}-c`}>
              <select id={`${id}-c`} className="select" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                {activeCourses.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </Field>
            <Field label="Topic" htmlFor={`${id}-t`} error={error}>
              <select id={`${id}-t`} className="select" value={topicId} onChange={(e) => { setTopicId(e.target.value); setError(''); }} aria-invalid={!!error}>
                {topics.length === 0 && <option value="">No topics in this course</option>}
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} — {STATUS_LABEL[t.status]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="What kind of session?" htmlFor={`${id}-task`}>
            <input id={`${id}-task`} className="input" value={task} onChange={(e) => setTask(e.target.value)} list={`${id}-presets`} />
            <datalist id={`${id}-presets`}>
              {TASK_PRESETS.map((p) => <option key={p} value={p} />)}
            </datalist>
            <div className="chips mt-1">
              {TASK_PRESETS.map((p) => (
                <button key={p} type="button" className="chip" aria-pressed={task === p} onClick={() => setTask(p)}>{p}</button>
              ))}
            </div>
          </Field>
          <Field label="Objective for this session" optional htmlFor={`${id}-o`} hint="One concrete outcome. It is shown while you study.">
            <input id={`${id}-o`} className="input" value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="e.g. Finish video 3 and fill in the comparison table" />
          </Field>
          <fieldset>
            <legend className="field__label" style={{ marginBottom: 8 }}>Focus timer</legend>
            <Segmented
              name={`${id}-timer`}
              label="Focus timer"
              value={timer}
              onChange={setTimer}
              options={[
                { value: '0', label: 'Off' },
                { value: '25', label: '25 min' },
                { value: '45', label: '45 min' },
                { value: '60', label: '60 min' },
                ...(['0', '25', '45', '60'].includes(String(db.preferences.focusTimerMinutes)) ? [] : [{ value: String(db.preferences.focusTimerMinutes), label: `${db.preferences.focusTimerMinutes} min` }]),
              ]}
            />
            <p className="field__hint mt-2">The session clock always runs. The timer is just a gentle marker — nothing stops when it ends.</p>
          </fieldset>
          <div className="row gap-3 wrap">
            <Button type="submit" variant="primary" size="lg" disabled={!topicId}>
              <IconPlay aria-hidden="true" /> Start session
            </Button>
          </div>
        </form>

        <aside className="stack gap-4">
          <h2 className="h-label">Last time on this topic</h2>
          {cp ? (
            <CheckpointCard cp={cp} />
          ) : topic ? (
            <EmptyState title="No checkpoint yet">{topic.position ? `Recorded position: ${topic.position}` : 'This will be your first session on this topic.'}</EmptyState>
          ) : null}
        </aside>
      </div>
    </Page>
  );
}

// ---------------------------------------------------------------------------
// Workspace

function Workspace({ session }: { session: ActiveSession }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const { query } = useLocation();
  const paused = !!session.pausedAt;
  const now = useNow(1000, !paused);
  const topic = db.topics.find((t) => t.id === session.topicId);
  const course = db.courses.find((c) => c.id === session.courseId);
  const cp = topic ? latestCheckpoint(db, { topicId: topic.id }) : null;
  const [unattended] = useState(() => isUnattended(session));
  const [showUnattended, setShowUnattended] = useState(unattended);
  const elapsed = elapsedMs(session, now);
  const timer = timerState(session, now);
  const timerAnnounced = useRef(false);
  const otherTopic = query.get('topic') && query.get('topic') !== session.topicId ? db.topics.find((t) => t.id === query.get('topic')) : undefined;

  // Heartbeat: records "last seen" once a minute so a forgotten session can be trimmed later.
  useEffect(() => {
    if (paused) return;
    const beat = () => {
      if (document.visibilityState === 'visible') store.update((d) => updateActiveSession(d, (s) => touch(s)));
    };
    const id = window.setInterval(beat, 60_000);
    document.addEventListener('visibilitychange', beat);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', beat);
    };
  }, [paused, store]);

  useEffect(() => {
    if (timer?.done && !timerAnnounced.current) {
      timerAnnounced.current = true;
      toast.show('Focus block complete. Keep going, take a break, or wrap up.');
    }
  }, [timer?.done, toast]);

  useEffect(() => {
    document.title = `${paused ? 'Paused' : formatDuration(elapsed)} · ${topic?.title ?? 'Session'}`;
  });

  const togglePause = () => store.update((d) => updateActiveSession(d, (s) => (s.pausedAt ? resumeSession(s) : pauseSession(s))));
  const wrapUp = () => store.update((d) => updateActiveSession(d, (s) => endSession(s)));
  const discard = async () => {
    const ok = await confirm({ title: 'Discard this session?', body: 'The time, notes and concepts from this session will not be saved. Your topic and earlier checkpoints are unaffected.', confirmLabel: 'Discard session', danger: true });
    if (!ok) return;
    store.update(discardSession);
    toast.show('Session discarded');
    navigate('/');
  };

  return (
    <Page
      title={topic?.title ?? 'Session'}
      breadcrumbs={course && topic ? [{ label: course.title, to: `/learning/${course.id}` }, { label: topic.title, to: `/learning/${course.id}/topics/${topic.id}` }, { label: 'Session' }] : undefined}
      actions={
        <Menu
          label="Session options"
          items={[{ label: 'Discard session…', icon: <IconTrash />, danger: true, onSelect: discard }]}
        />
      }
    >
      {otherTopic && (
        <div className="notice notice--info mt-2" style={{ marginBottom: 20 }}>
          <IconAlert aria-hidden="true" />
          <div className="notice__body">
            You asked to study <strong>{otherTopic.title}</strong>, but this session is still open. Wrap it up first so its checkpoint is saved — nothing will be overwritten.
          </div>
        </div>
      )}
      {showUnattended && (
        <div className="notice notice--warn" role="alert" style={{ marginBottom: 20 }}>
          <IconAlert aria-hidden="true" />
          <div className="notice__body">
            <p className="notice__title">Welcome back. This session kept running while you were away.</p>
            <p>Your last activity was at {new Date(session.updatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. Count time only until then?</p>
            <div className="row gap-2 mt-2 wrap">
              <Button size="sm" variant="primary" onClick={() => { store.update((d) => updateActiveSession(d, trimToLastActivity)); setShowUnattended(false); toast.show('Paused at your last activity. Resume when ready.'); }}>
                Count until I left
              </Button>
              <Button size="sm" variant="outline" onClick={() => { store.update((d) => updateActiveSession(d, (s) => touch(s))); setShowUnattended(false); }}>
                Keep all the time
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="session-grid">
        <div className="stack gap-6">
          <section className={cx('timer-card', paused && 'is-paused')} aria-label="Session timer">
            <div className="timer-card__top">
              <span className={cx('badge', paused ? 'badge--warn' : 'badge--good')}>
                <span className="badge__dot" aria-hidden="true" /> {paused ? 'Paused' : 'Studying'}
              </span>
              <span className="xs">{session.task}</span>
            </div>
            <div className="timer-card__body">
              {timer ? <TimerRing progress={timer.progress} done={timer.done} /> : null}
              <div>
                <div className="timer-card__time num" aria-hidden="true">{formatDuration(elapsed)}</div>
                <p className="small timer-card__sub">
                  {timer ? (timer.done ? `Focus block done · +${formatDuration(timer.overtimeMs)}` : `${formatDuration(timer.remainingMs)} left in focus block`) : 'Session time'}
                </p>
                <span className="sr-only" role="timer" aria-live="off">{Math.floor(elapsed / 60000)} minutes elapsed</span>
              </div>
            </div>
            {session.objective && (
              <p className="timer-card__objective">
                <IconResumeAt size={15} aria-hidden="true" /> <span><span className="xs">Objective</span><br />{session.objective}</span>
              </p>
            )}
            <div className="timer-card__actions">
              <Button variant={paused ? 'accent' : 'outline'} onClick={togglePause} className="timer-btn">
                {paused ? <IconPlay aria-hidden="true" /> : <IconPause aria-hidden="true" />} {paused ? 'Resume' : 'Pause'}
              </Button>
              <Button variant="primary" onClick={wrapUp}>
                <IconStop aria-hidden="true" /> End & save checkpoint
              </Button>
            </div>
          </section>

          <SessionNotes session={session} />
          <Concepts session={session} />
        </div>

        <aside className="stack gap-6">
          <ParkThought sessionId={session.id} />
          <section className="card" aria-labelledby="ws-last">
            <h2 id="ws-last" className="h-label">Where you started</h2>
            {cp ? (
              <div className="stack gap-2 mt-3 small">
                <p><span className="muted">Resume at:</span> <strong>{cp.position || '—'}</strong></p>
                {cp.confusing && <p><span className="muted">Open question:</span> {cp.confusing}</p>}
                {cp.nextAction && <p><span className="muted">Planned next:</span> {cp.nextAction}</p>}
              </div>
            ) : (
              <p className="small muted mt-3">{topic?.position ? `Recorded position: ${topic.position}` : 'First session on this topic.'}</p>
            )}
            {topic && topic.resources.length > 0 && (
              <ul className="stack gap-1 mt-3">
                {topic.resources.map((r) => (
                  <li key={r.id}>
                    <a href={r.url} target="_blank" rel="noreferrer noopener" className="link-btn xs row gap-1" style={{ display: 'inline-flex' }}>
                      <IconExternal size={12} aria-hidden="true" /> {r.label}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </Page>
  );
}

function TimerRing({ progress, done }: { progress: number; done: boolean }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <svg className={cx('timer-ring', done && 'is-done')} width="76" height="76" viewBox="0 0 76 76" aria-hidden="true">
      <circle cx="38" cy="38" r={r} fill="none" stroke="currentColor" strokeOpacity="0.15" strokeWidth="6" />
      <circle cx="38" cy="38" r={r} fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - progress)} transform="rotate(-90 38 38)" />
    </svg>
  );
}

function SessionNotes({ session }: { session: ActiveSession }) {
  const store = useStore();
  const [notes, setNotes] = useState(session.notes);
  const [saved, setSaved] = useState(true);
  useEffect(() => {
    if (notes === session.notes) return;
    setSaved(false);
    const t = window.setTimeout(() => {
      store.update((d) => updateActiveSession(d, (s) => ({ ...touch(s), notes })));
      setSaved(true);
    }, 400);
    return () => window.clearTimeout(t);
  }, [notes]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section aria-labelledby="ws-notes">
      <div className="row between">
        <h2 id="ws-notes" className="h-label">Session notes</h2>
        <span className="xs muted" role="status" aria-live="polite">{saved ? 'Saved' : 'Saving…'}</span>
      </div>
      <textarea className="textarea mt-3" rows={7} value={notes} onChange={(e) => setNotes(e.target.value)} aria-labelledby="ws-notes" placeholder="Jot down anything worth keeping. These save as you type." />
    </section>
  );
}

const LEVELS: Array<{ value: ConceptLevel; label: string }> = [
  { value: 'understood', label: 'Understood' },
  { value: 'partial', label: 'Partly' },
  { value: 'needs_work', label: 'Needs work' },
];

function Concepts({ session }: { session: ActiveSession }) {
  const store = useStore();
  const [label, setLabel] = useState('');
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    store.update((d) => updateActiveSession(d, (s) => ({ ...touch(s), concepts: [...s.concepts, { id: uid('cn'), label: label.trim().slice(0, 120), level: 'partial' }] })));
    setLabel('');
  };
  return (
    <section aria-labelledby="ws-concepts">
      <h2 id="ws-concepts" className="h-label">Concepts</h2>
      <p className="xs muted mt-1">Note the ideas you met and how well each one landed. Anything marked “Needs work” flags the topic for review.</p>
      <ul className="stack gap-2 mt-3">
        {session.concepts.map((c) => (
          <li key={c.id} className="concept-row">
            <span className="grow small strong">{c.label}</span>
            <Segmented<ConceptLevel>
              name={`lvl-${c.id}`}
              label={`How well you understand ${c.label}`}
              value={c.level}
              onChange={(level) => store.update((d) => updateActiveSession(d, (s) => ({ ...touch(s), concepts: s.concepts.map((x) => (x.id === c.id ? { ...x, level } : x)) })))}
              options={LEVELS}
            />
            <IconButton label={`Remove ${c.label}`} size="sm" tone="plain" onClick={() => store.update((d) => updateActiveSession(d, (s) => ({ ...s, concepts: s.concepts.filter((x) => x.id !== c.id) })))}>
              <IconClose aria-hidden="true" />
            </IconButton>
          </li>
        ))}
      </ul>
      <form className="row gap-2 mt-3" onSubmit={add}>
        <label className="sr-only" htmlFor="ws-concept">New concept</label>
        <input id="ws-concept" className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Snapshots" />
        <Button type="submit" variant="outline" disabled={!label.trim()}>
          <IconPlus aria-hidden="true" /> Add
        </Button>
      </form>
    </section>
  );
}

function ParkThought({ sessionId }: { sessionId: string }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [cat, setCat] = useState<ThoughtCategory>('personal');
  const inputRef = useRef<HTMLInputElement>(null);
  const parked = db.thoughts.filter((t) => t.capturedInSessionId === sessionId);
  const park = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    store.update((d) => addThought(d, { title, description: '', category: cat, dueDate: null }).db);
    setTitle('');
    toast.show('Parked. Back to it.');
    inputRef.current?.focus();
  };
  return (
    <section className="card card--tint tint-butter" aria-labelledby="ws-park">
      <div className="row gap-2">
        <IconThoughts size={16} aria-hidden="true" />
        <h2 id="ws-park" className="h-label">Park a thought</h2>
      </div>
      <p className="xs mt-1">Remembered something unrelated? Drop it here and keep going.</p>
      <form className="stack gap-2 mt-3" onSubmit={park}>
        <label className="sr-only" htmlFor="ws-park-input">Thought</label>
        <input ref={inputRef} id="ws-park-input" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Pay the electricity bill" autoComplete="off" />
        <div className="row gap-2">
          <label className="sr-only" htmlFor="ws-park-cat">Type</label>
          <select id="ws-park-cat" className="select" value={cat} onChange={(e) => setCat(e.target.value as ThoughtCategory)}>
            {(Object.keys(CATEGORY_LABEL) as ThoughtCategory[]).map((k) => <option key={k} value={k}>{CATEGORY_LABEL[k]}</option>)}
          </select>
          <Button type="submit" variant="primary" disabled={!title.trim()}>Park</Button>
        </div>
      </form>
      {parked.length > 0 && (
        <ul className="stack gap-1 mt-3 parked-list" aria-label="Parked this session">
          {parked.map((t) => (
            <li key={t.id} className="xs row gap-2"><IconCheckCircle size={12} aria-hidden="true" /> {t.title}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Checkpoint

function CheckpointStep({ session, onDone }: { session: ActiveSession; onDone: (v: { checkpoint: Checkpoint; minutes: number; followUp: boolean }) => void }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const id = useId();
  const topic = db.topics.find((t) => t.id === session.topicId);
  const course = db.courses.find((c) => c.id === session.courseId);
  const [draft, setDraft] = useState(session.draft);
  const needsWork = session.concepts.filter((c) => c.level === 'needs_work');
  const initialUnderstanding: Understanding = needsWork.length ? 'shaky' : session.concepts.length && session.concepts.every((c) => c.level === 'understood') ? 'solid' : topic?.understanding && topic.understanding !== 'unrated' ? topic.understanding : 'partial';
  const [understanding, setUnderstanding] = useState<Understanding>(initialUnderstanding);
  const suggestion = suggestedStatus(topic, { confusing: draft.confusing, understanding }, session.concepts);
  const [status, setStatus] = useState<TopicStatus>(suggestion);
  const [statusTouched, setStatusTouched] = useState(false);
  const [followUp, setFollowUp] = useState(true);
  const [error, setError] = useState('');
  const minutes = Math.round(elapsedMs(session) / 60000);

  useEffect(() => {
    if (!statusTouched) setStatus(suggestion);
  }, [suggestion, statusTouched]);

  // Prefill "still unclear" with concepts marked needs-work, once.
  useEffect(() => {
    if (needsWork.length && !draft.confusing) setDraft((d) => ({ ...d, confusing: needsWork.map((c) => c.label).join(', ') }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Autosave the draft so an accidental close loses nothing.
  useEffect(() => {
    const t = window.setTimeout(() => store.update((d) => updateActiveSession(d, (s) => ({ ...s, draft, updatedAt: new Date().toISOString() }))), 400);
    return () => window.clearTimeout(t);
  }, [draft, store]);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.position.trim() && !draft.nextAction.trim()) {
      setError('Add where to resume or your next action, so future you knows where to start.');
      return;
    }
    const input: FinishInput = { ...draft, understanding, status, createFollowUp: followUp && !!draft.confusing.trim() };
    let result: ReturnType<typeof finishSession> = null;
    store.update((d) => {
      result = finishSession(d, input);
      return result ? result.db : d;
    });
    const r = result as ReturnType<typeof finishSession>;
    if (r) {
      toast.show('Checkpoint saved');
      onDone({ checkpoint: r.checkpoint, minutes: r.session.activeMinutes, followUp: !!r.followUp });
    }
  };

  const field = (k: keyof typeof draft, label: string, hint: string, rows = 3, input = false) => (
    <Field label={label} htmlFor={`${id}-${k}`} hint={hint} error={k === 'position' ? error : undefined}>
      {input ? (
        <input id={`${id}-${k}`} className="input" value={draft[k]} onChange={(e) => { setDraft({ ...draft, [k]: e.target.value }); setError(''); }} aria-invalid={k === 'position' && !!error} />
      ) : (
        <textarea id={`${id}-${k}`} className="textarea" rows={rows} value={draft[k]} onChange={(e) => { setDraft({ ...draft, [k]: e.target.value }); setError(''); }} />
      )}
    </Field>
  );

  return (
    <Page title="Save your place" eyebrow={`${course?.title ?? ''} · ${topic?.title ?? ''}`} lead={`You studied for ${minutes < 1 ? 'less than a minute' : formatMinutes(minutes)}. Five quick answers and you’ll know exactly where to pick up next time.`}>
      <form className="checkpoint-form" onSubmit={save} noValidate>
        <div className="checkpoint-form__q">
          {field('covered', '1. What did I cover?', 'Sections, pages, videos, exercises.')}
          {field('understood', '2. What did I understand?', 'In a sentence or two.')}
          {field('confusing', '3. What still confuses me?', 'Be specific — it becomes a review note.')}
          {field('position', '4. Where exactly should I resume?', 'Page, timestamp, exercise number…', 1, true)}
          {field('nextAction', '5. What is my next action?', 'The very first thing to do next time.')}
        </div>
        <div className="checkpoint-form__side stack gap-5">
          <fieldset>
            <legend className="field__label" style={{ marginBottom: 8 }}>How well do you understand it now?</legend>
            <Segmented<Understanding>
              name={`${id}-u`}
              label="Understanding"
              block
              value={understanding}
              onChange={setUnderstanding}
              options={(['shaky', 'partial', 'solid'] as Understanding[]).map((u) => ({ value: u, label: UNDERSTANDING_LABEL[u] }))}
            />
          </fieldset>
          <Field label="Topic status" htmlFor={`${id}-st`} hint={statusTouched ? undefined : status === 'needs_review' ? 'Suggested because something is still unclear.' : 'Suggested from your answers. Completed is only ever your call.'}>
            <select id={`${id}-st`} className="select" value={status} onChange={(e) => { setStatus(e.target.value as TopicStatus); setStatusTouched(true); }}>
              {(Object.keys(STATUS_LABEL) as TopicStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </Field>
          {status === 'completed' && (draft.confusing.trim() || understanding !== 'solid') && (
            <div className="notice notice--warn" role="note">
              <IconAlert aria-hidden="true" />
              <div className="notice__body">You still have open questions. Consider “Needs review” so this topic comes back around.</div>
            </div>
          )}
          {draft.confusing.trim() && (
            <label className="check small">
              <input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} />
              <span>Create a follow-up task for what’s unclear</span>
            </label>
          )}
          {session.concepts.length > 0 && (
            <div className="small">
              <p className="field__label">Concepts this session</p>
              <ul className="stack gap-1 mt-2">
                {session.concepts.map((c) => (
                  <li key={c.id} className="row gap-2"><span className={cx('lvl-dot', `lvl-${c.level}`)} aria-hidden="true" />{c.label} <span className="muted xs">· {LEVELS.find((l) => l.value === c.level)?.label}</span></li>
                ))}
              </ul>
            </div>
          )}
          <div className="stack gap-2">
            <Button type="submit" variant="primary" size="lg" block>
              Save checkpoint
            </Button>
            <Button variant="ghost" block onClick={() => store.update((d) => updateActiveSession(d, (s) => reopenSession({ ...s, draft })))}>
              <IconArrowLeft aria-hidden="true" /> Back to studying
            </Button>
          </div>
          <p className="xs muted">Your answers are saved as you type, even if you close the tab.</p>
        </div>
      </form>
    </Page>
  );
}

// ---------------------------------------------------------------------------
// Done

function SessionDone({ checkpoint, minutes, followUp, onAgain }: { checkpoint: Checkpoint; minutes: number; followUp: boolean; onAgain: () => void }) {
  const db = useDb();
  const topic = db.topics.find((t) => t.id === checkpoint.topicId);
  const course = db.courses.find((c) => c.id === checkpoint.courseId);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  const next = useMemo(() => studyQueue(db).find((t) => t.id !== checkpoint.topicId), [db, checkpoint.topicId]);
  return (
    <div className="page">
      <div className="done enter">
        <div className="done__badge" aria-hidden="true"><IconCheckCircle size={26} /></div>
        <h1 ref={headingRef} tabIndex={-1}>Place saved</h1>
        <p className="muted">
          {formatMinutes(minutes)} on {topic?.title}. Next time, start at <strong className="ink">{checkpoint.position || 'your next action'}</strong>.
        </p>
        {followUp && <p className="small mt-2">A follow-up task was added for what’s still unclear.</p>}
        <div className="done__card mt-6">
          <CheckpointCard cp={checkpoint} topicTitle={topic?.title} courseTitle={course?.title} compact />
        </div>
        <div className="row gap-2 mt-6 wrap" style={{ justifyContent: 'center' }}>
          <Link to="/" className="btn btn--primary">Back to overview</Link>
          {next && (
            <Link to={`/session?topic=${next.id}`} className="btn btn--outline" onClick={onAgain}>
              Study {next.title}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
