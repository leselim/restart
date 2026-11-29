import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link, navigate, useLocation } from '../lib/router';
import { Page } from '../components/Shell';
import { CheckpointCard } from '../components/CheckpointCard';
import { CATEGORY_LABEL } from '../components/QuickCapture';
import { Button, Field, IconButton, Menu, Segmented, STATUS_LABEL, UNDERSTANDING_LABEL, cx, useConfirm, useToast } from '../components/ui';
import {
  IconAlert,
  IconArrowLeft,
  IconCheckCircle,
  IconClose,
  IconExternal,
  IconPause,
  IconPlay,
  IconPlus,
  IconResumeAt,
  IconStop,
  IconThoughts,
  IconTimer,
  IconTrash,
} from '../components/icons';
import { addThought, discardSession, finishSession, startSession, suggestedStatus, updateActiveSession, updateTask, type FinishInput } from '../lib/data/mutations';
import { elapsedMs, endSession, isUnattended, pauseSession, reopenSession, resumeSession, timerState, touch, trimToLastActivity } from '../lib/logic/session';
import { latestCheckpoint, nextAction, placeTitle } from '../lib/logic/insights';
import { topicQueue } from '../lib/logic/schedule';
import { formatDuration, formatMinutes } from '../lib/dates';
import { useNow } from '../lib/hooks';
import { uid } from '../lib/id';
import type { ActiveSession, Checkpoint, ConceptLevel, ThoughtCategory, TopicStatus, Understanding } from '../lib/types';

interface Finished {
  checkpoint: Checkpoint | null;
  minutes: number;
  followUp: boolean;
  workspaceId: string | null;
  topicId: string | null;
  taskId: string | null;
  label: string;
}

export function Session() {
  const db = useDb();
  const [finished, setFinished] = useState<Finished | null>(null);

  if (finished) return <SessionDone {...finished} onAgain={() => setFinished(null)} />;
  if (!db.activeSession) return <SessionSetup />;
  if (db.activeSession.phase === 'wrapping') return <CheckpointStep session={db.activeSession} onDone={setFinished} />;
  return <FocusWorkspace session={db.activeSession} />;
}

// ---------------------------------------------------------------------------
// Setup

const TIMER_PRESETS = ['0', '25', '45', '60'];

function SessionSetup() {
  const db = useDb();
  const store = useStore();
  const { query } = useLocation();
  const id = useId();
  const activeWorkspaces = db.workspaces.filter((c) => !c.archived).sort((a, b) => a.order - b.order);

  // Where to start: an explicit link wins, otherwise the thing the rules suggest next. Nothing is required.
  const initial = useMemo(() => {
    const qTopic = db.topics.find((t) => t.id === query.get('topic'));
    const qTask = db.tasks.find((t) => t.id === query.get('task') && t.status === 'open');
    const qWorkspace = db.workspaces.find((w) => w.id === query.get('workspace'));
    if (qTopic) return { workspaceId: qTopic.workspaceId, target: `topic:${qTopic.id}` };
    if (qTask) return { workspaceId: qTask.workspaceId ?? '', target: `task:${qTask.id}` };
    if (qWorkspace) return { workspaceId: qWorkspace.id, target: '' };
    if (query.get('entry') || query.get('label')) return { workspaceId: '', target: '' };
    const a = nextAction(db);
    if (a.topicId) return { workspaceId: db.topics.find((t) => t.id === a.topicId)?.workspaceId ?? '', target: `topic:${a.topicId}` };
    if (a.taskId) return { workspaceId: a.workspaceId ?? '', target: `task:${a.taskId}` };
    return { workspaceId: a.workspaceId ?? '', target: '' };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [workspaceId, setWorkspaceId] = useState(initial.workspaceId);
  const [target, setTarget] = useState(initial.target);
  const [label, setLabel] = useState(query.get('label') ?? '');
  const [objective, setObjective] = useState('');
  const pref = String(db.preferences.focusTimerMinutes || 0);
  const [timer, setTimer] = useState(TIMER_PRESETS.includes(pref) ? pref : 'custom');
  const [custom, setCustom] = useState(TIMER_PRESETS.includes(pref) ? '30' : pref);
  const [error, setError] = useState('');
  const entryId = query.get('entry');
  const entry = entryId ? db.schedule.find((e) => e.id === entryId) : undefined;

  const workspace = db.workspaces.find((w) => w.id === workspaceId);
  const openTasks = db.tasks.filter((t) => t.status === 'open' && (workspaceId ? t.workspaceId === workspaceId : !t.workspaceId));
  const topics = workspace?.kind === 'learning'
    ? db.topics.filter((t) => t.workspaceId === workspaceId).sort((a, b) => (db.sections.find((m) => m.id === a.sectionId)?.order ?? 0) - (db.sections.find((m) => m.id === b.sectionId)?.order ?? 0) || a.order - b.order)
    : [];
  const [kind, targetId] = target.split(':') as ['task' | 'topic' | undefined, string | undefined];
  const topic = kind === 'topic' ? db.topics.find((t) => t.id === targetId) : undefined;
  const task = kind === 'task' ? db.tasks.find((t) => t.id === targetId) : undefined;
  const cp =
    (topic && latestCheckpoint(db, { topicId: topic.id })) ||
    (task && latestCheckpoint(db, { taskId: task.id })) ||
    (workspaceId ? latestCheckpoint(db, { workspaceId }) : null);

  // Changing the workspace clears a target that no longer belongs to it.
  useEffect(() => {
    const valid = !target || openTasks.some((t) => `task:${t.id}` === target) || topics.some((t) => `topic:${t.id}` === target);
    if (!valid) setTarget('');
  }, [workspaceId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (cp?.nextAction && !objective) setObjective(cp.nextAction);
  }, [cp?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const derivedLabel = label.trim() || topic?.title || task?.title || entry?.title || 'Focus session';

  const start = (e: React.FormEvent) => {
    e.preventDefault();
    const minutes = timer === 'custom' ? Number(custom) : Number(timer);
    if (timer === 'custom' && (!Number.isFinite(minutes) || minutes < 1 || minutes > 240)) return setError('Enter a length between 1 and 240 minutes');
    store.update((d) =>
      startSession(d, {
        workspaceId: (topic?.workspaceId ?? workspaceId) || null,
        topicId: topic?.id ?? null,
        taskId: task?.id ?? null,
        label: derivedLabel,
        objective: objective.trim(),
        timerMinutes: minutes > 0 ? Math.round(minutes) : null,
        scheduleEntryId: entry?.id ?? null,
      }),
    );
  };

  return (
    <Page title="Start a focus session" lead="Choose what you are working on, or just start. When you finish, you can save your place.">
      <div className="split split--wide-aside">
        <form className="stack gap-5" onSubmit={start} noValidate>
          {entry && (
            <div className="notice notice--info">
              <IconTimer aria-hidden="true" />
              <div className="notice__body">
                Planned session: <strong>{entry.title}</strong> at {entry.start} for {formatMinutes(entry.durationMinutes)}. It is ticked off when you finish.
              </div>
            </div>
          )}
          <div className="form-grid">
            <Field label="Workspace" optional htmlFor={`${id}-c`}>
              <select id={`${id}-c`} className="select" value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
                <option value="">No workspace</option>
                {activeWorkspaces.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </Field>
            <Field label="Working on" optional htmlFor={`${id}-t`}>
              <select id={`${id}-t`} className="select" value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">{workspaceId ? 'The workspace in general' : 'Something else'}</option>
                {openTasks.length > 0 && (
                  <optgroup label="Tasks">
                    {openTasks.map((t) => <option key={t.id} value={`task:${t.id}`}>{t.title}</option>)}
                  </optgroup>
                )}
                {topics.length > 0 && (
                  <optgroup label="Topics">
                    {topics.map((t) => <option key={t.id} value={`topic:${t.id}`}>{t.title} ({STATUS_LABEL[t.status]})</option>)}
                  </optgroup>
                )}
              </select>
            </Field>
          </div>
          <Field label="What will you do?" optional htmlFor={`${id}-task`} hint="Shown while you focus and kept in your history.">
            <input id={`${id}-task`} className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={derivedLabel} maxLength={140} />
          </Field>
          <Field label="Goal for this session" optional htmlFor={`${id}-o`} hint="One concrete outcome.">
            <input id={`${id}-o`} className="input" value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="e.g. Fix the mobile menu and test it on a phone" />
          </Field>
          <fieldset>
            <legend className="field__label" style={{ marginBottom: 8 }}>Length</legend>
            <Segmented
              name={`${id}-timer`}
              label="Session length"
              value={timer}
              onChange={(v) => { setTimer(v); setError(''); }}
              options={[
                { value: '0', label: 'No timer' },
                { value: '25', label: '25 min' },
                { value: '45', label: '45 min' },
                { value: '60', label: '60 min' },
                { value: 'custom', label: 'Custom' },
              ]}
            />
            {timer === 'custom' && (
              <div className="row gap-2 mt-3" style={{ maxWidth: 200 }}>
                <label className="sr-only" htmlFor={`${id}-custom`}>Minutes</label>
                <input id={`${id}-custom`} className="input num" type="number" min={1} max={240} value={custom} onChange={(e) => { setCustom(e.target.value); setError(''); }} aria-invalid={!!error} />
                <span className="small muted">minutes</span>
              </div>
            )}
            {error && <p className="field__error mt-2" role="alert">{error}</p>}
            <p className="field__hint mt-2">The clock always runs. A timer is only a gentle marker, and nothing stops when it ends.</p>
          </fieldset>
          <div className="row gap-3 wrap">
            <Button type="submit" variant="primary" size="lg">
              <IconPlay aria-hidden="true" /> Start focusing
            </Button>
          </div>
        </form>

        <aside className="stack gap-4">
          <h2 className="h-label">Where you left off</h2>
          {cp ? (
            <CheckpointCard cp={cp} topicTitle={placeTitle(db, cp)} />
          ) : (
            <div className="empty empty--sm"><p className="small muted">{topic?.position ? `Recorded position: ${topic.position}` : 'Nothing saved for this yet. Your first session starts the history.'}</p></div>
          )}
        </aside>
      </div>
    </Page>
  );
}

// ---------------------------------------------------------------------------
// Live session

function FocusWorkspace({ session }: { session: ActiveSession }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const { query } = useLocation();
  const paused = !!session.pausedAt;
  const now = useNow(1000, !paused);
  const topic = session.topicId ? db.topics.find((t) => t.id === session.topicId) : undefined;
  const task = session.taskId ? db.tasks.find((t) => t.id === session.taskId) : undefined;
  const workspace = session.workspaceId ? db.workspaces.find((c) => c.id === session.workspaceId) : undefined;
  const heading = topic?.title ?? task?.title ?? (session.label || 'Focus session');
  const cp =
    (topic && latestCheckpoint(db, { topicId: topic.id })) ||
    (task && latestCheckpoint(db, { taskId: task.id })) ||
    (workspace ? latestCheckpoint(db, { workspaceId: workspace.id }) : null);
  const [unattended] = useState(() => isUnattended(session));
  const [showUnattended, setShowUnattended] = useState(unattended);
  const elapsed = elapsedMs(session, now);
  const timer = timerState(session, now);
  const timerAnnounced = useRef(false);
  const asked = query.get('topic') ?? query.get('task');
  const otherTitle = asked && asked !== session.topicId && asked !== session.taskId ? (db.topics.find((t) => t.id === asked) ?? db.tasks.find((t) => t.id === asked))?.title : undefined;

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
      toast.show('Your timer is up. Keep going, take a break, or save your place.');
    }
  }, [timer?.done, toast]);

  useEffect(() => {
    document.title = `${paused ? 'Paused' : formatDuration(elapsed)}, ${heading}`;
  });

  const togglePause = () => store.update((d) => updateActiveSession(d, (s) => (s.pausedAt ? resumeSession(s) : pauseSession(s))));
  const wrapUp = () => store.update((d) => updateActiveSession(d, (s) => endSession(s)));
  const discard = async () => {
    const ok = await confirm({ title: 'Discard this session?', body: 'The time and notes from this session will not be saved. Everything you saved earlier is unaffected.', confirmLabel: 'Discard session', danger: true });
    if (!ok) return;
    store.update(discardSession);
    toast.show('Session discarded');
    navigate('/');
  };

  const crumbs = workspace ? [{ label: workspace.title, to: `/workspaces/${workspace.id}` }, ...(topic ? [{ label: topic.title, to: `/workspaces/${workspace.id}/topics/${topic.id}` }] : []), { label: 'Focus' }] : undefined;

  return (
    <Page
      title={heading}
      breadcrumbs={crumbs}
      actions={
        <Menu
          label="Session options"
          items={[{ label: 'Discard session…', icon: <IconTrash />, danger: true, onSelect: discard }]}
        />
      }
    >
      {otherTitle && (
        <div className="notice notice--info mt-2" style={{ marginBottom: 20 }}>
          <IconAlert aria-hidden="true" />
          <div className="notice__body">
            You asked to focus on <strong>{otherTitle}</strong>, but this session is still open. Finish it first so your place is saved. Nothing is overwritten.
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
                <span className="badge__dot" aria-hidden="true" /> {paused ? 'Paused' : 'Focusing'}
              </span>
              <span className="xs">{session.label}</span>
            </div>
            <div className="timer-card__body">
              {timer ? <TimerRing progress={timer.progress} done={timer.done} /> : null}
              <div>
                <div className="timer-card__time num" aria-hidden="true">{formatDuration(elapsed)}</div>
                <p className="small timer-card__sub">
                  {timer ? (timer.done ? `Timer done, +${formatDuration(timer.overtimeMs)}` : `${formatDuration(timer.remainingMs)} left on your timer`) : 'Time spent'}
                </p>
                <span className="sr-only" role="timer" aria-live="off">{Math.floor(elapsed / 60000)} minutes elapsed</span>
              </div>
            </div>
            {session.objective && (
              <p className="timer-card__objective">
                <IconResumeAt size={15} aria-hidden="true" /> <span><span className="xs">Goal</span><br />{session.objective}</span>
              </p>
            )}
            <div className="timer-card__actions">
              <Button variant={paused ? 'accent' : 'outline'} onClick={togglePause} className="timer-btn">
                {paused ? <IconPlay aria-hidden="true" /> : <IconPause aria-hidden="true" />} {paused ? 'Continue' : 'Pause'}
              </Button>
              <Button variant="primary" onClick={wrapUp}>
                <IconStop aria-hidden="true" /> End and save your place
              </Button>
            </div>
          </section>

          <SessionNotes session={session} />
          {topic && <Concepts session={session} />}
        </div>

        <aside className="stack gap-6">
          <ParkThought sessionId={session.id} />
          <section className="card" aria-labelledby="ws-last">
            <h2 id="ws-last" className="h-label">Where you started</h2>
            {cp ? (
              <div className="stack gap-2 mt-3 small">
                {cp.position && <p><span className="muted">Where I stopped:</span> <strong>{cp.position}</strong></p>}
                {cp.unresolved && <p><span className="muted">Still unresolved:</span> {cp.unresolved}</p>}
                {cp.nextAction && <p><span className="muted">Planned next:</span> {cp.nextAction}</p>}
              </div>
            ) : (
              <p className="small muted mt-3">{topic?.position ? `Recorded position: ${topic.position}` : 'Nothing saved for this yet.'}</p>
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
// Save your place

function CheckpointStep({ session, onDone }: { session: ActiveSession; onDone: (v: Finished) => void }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const id = useId();
  const topic = session.topicId ? db.topics.find((t) => t.id === session.topicId) : undefined;
  const workspace = session.workspaceId ? db.workspaces.find((c) => c.id === session.workspaceId) : undefined;
  const [draft, setDraft] = useState(session.draft);
  const needsWork = session.concepts.filter((c) => c.level === 'needs_work');
  const initialUnderstanding: Understanding = needsWork.length ? 'shaky' : session.concepts.length && session.concepts.every((c) => c.level === 'understood') ? 'solid' : topic?.understanding && topic.understanding !== 'unrated' ? topic.understanding : 'partial';
  const [understanding, setUnderstanding] = useState<Understanding>(topic ? initialUnderstanding : 'unrated');
  const suggestion = suggestedStatus(topic, { unresolved: draft.unresolved, understanding }, session.concepts);
  const [status, setStatus] = useState<TopicStatus>(suggestion);
  const [statusTouched, setStatusTouched] = useState(false);
  const [followUp, setFollowUp] = useState(true);
  const minutes = Math.round(elapsedMs(session) / 60000);

  useEffect(() => {
    if (!statusTouched) setStatus(suggestion);
  }, [suggestion, statusTouched]);

  // Prefill "unresolved" with concepts marked needs-work, once.
  useEffect(() => {
    if (needsWork.length && !draft.unresolved) setDraft((d) => ({ ...d, unresolved: needsWork.map((c) => c.label).join(', ') }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Autosave the draft so an accidental close loses nothing.
  useEffect(() => {
    const t = window.setTimeout(() => store.update((d) => updateActiveSession(d, (s) => ({ ...s, draft, updatedAt: new Date().toISOString() }))), 400);
    return () => window.clearTimeout(t);
  }, [draft, store]);

  const finish = (saveText: boolean) => {
    const blank = { covered: '', completed: '', unresolved: '', position: '', nextAction: '' };
    const input: FinishInput = { ...(saveText ? draft : blank), understanding, status: topic ? status : 'not_started', createFollowUp: saveText && followUp && !!draft.unresolved.trim() };
    let result: ReturnType<typeof finishSession> = null;
    store.update((d) => {
      result = finishSession(d, input);
      return result ? result.db : d;
    });
    const r = result as ReturnType<typeof finishSession>;
    if (r) {
      toast.show(r.checkpoint ? 'Place saved' : 'Session saved');
      onDone({ checkpoint: r.checkpoint, minutes: r.session.activeMinutes, followUp: !!r.followUp, workspaceId: r.session.workspaceId, topicId: r.session.topicId, taskId: r.session.taskId, label: r.session.label });
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    finish(true);
  };

  const field = (k: Extract<keyof typeof draft, string>, label: string, hint: string, rows = 3, input = false) => (
    <Field label={label} optional htmlFor={`${id}-${k}`} hint={hint}>
      {input ? (
        <input id={`${id}-${k}`} className="input" value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
      ) : (
        <textarea id={`${id}-${k}`} className="textarea" rows={rows} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
      )}
    </Field>
  );

  return (
    <Page title="Save your place" eyebrow={[workspace?.title, topic?.title ?? session.label].filter(Boolean).join(', ')} lead={`You focused for ${minutes < 1 ? 'less than a minute' : formatMinutes(minutes)}. Everything here is optional. A line or two is enough to pick up easily next time.`}>
      <form className="checkpoint-form" onSubmit={save} noValidate>
        <div className="checkpoint-form__q">
          {field('covered', 'What I worked on', 'Sections, pages, files, calls.')}
          {field('completed', 'What I completed', topic ? 'In a sentence or two.' : 'A deliverable, a decision, a message sent. A sentence or two is plenty.')}
          {field('unresolved', 'What is still unresolved', topic ? 'Be specific. It stays visible until you resolve it.' : 'A decision to make, something you are waiting on, or a blocker. It stays visible until you resolve it.')}
          {field('position', 'Where I stopped', 'A page, timestamp, file or step.', 1, true)}
          {field('nextAction', 'What I should do next', 'The very first thing to do when you return.')}
        </div>
        <div className="checkpoint-form__side stack gap-5">
          {topic && (
            <>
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
              {status === 'completed' && (draft.unresolved.trim() || understanding !== 'solid') && (
                <div className="notice notice--warn" role="note">
                  <IconAlert aria-hidden="true" />
                  <div className="notice__body">Something is still unresolved. Consider Needs review so this topic comes back around.</div>
                </div>
              )}
            </>
          )}
          {draft.unresolved.trim() && (
            <label className="check small">
              <input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} />
              <span>Add a task for what is unresolved</span>
            </label>
          )}
          {session.concepts.length > 0 && (
            <div className="small">
              <p className="field__label">Concepts this session</p>
              <ul className="stack gap-1 mt-2">
                {session.concepts.map((c) => (
                  <li key={c.id} className="row gap-2"><span className={cx('lvl-dot', `lvl-${c.level}`)} aria-hidden="true" />{c.label} <span className="muted xs">({LEVELS.find((l) => l.value === c.level)?.label})</span></li>
                ))}
              </ul>
            </div>
          )}
          <div className="stack gap-2">
            <Button type="submit" variant="primary" size="lg" block>
              Save place
            </Button>
            <Button variant="outline" block onClick={() => finish(false)}>
              Finish without saving a place
            </Button>
            <Button variant="ghost" block onClick={() => store.update((d) => updateActiveSession(d, (s) => reopenSession({ ...s, draft })))}>
              <IconArrowLeft aria-hidden="true" /> Back to focusing
            </Button>
          </div>
          <p className="xs muted">What you write is saved as you type, even if you close the tab.</p>
        </div>
      </form>
    </Page>
  );
}

// ---------------------------------------------------------------------------
// Done

function SessionDone({ checkpoint, minutes, followUp, workspaceId, topicId, taskId, label, onAgain }: Finished & { onAgain: () => void }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const topic = topicId ? db.topics.find((t) => t.id === topicId) : undefined;
  const task = taskId ? db.tasks.find((t) => t.id === taskId) : undefined;
  const workspace = workspaceId ? db.workspaces.find((c) => c.id === workspaceId) : undefined;
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  const next = useMemo(() => topicQueue(db).find((t) => t.id !== topicId), [db, topicId]);
  const name = topic?.title ?? task?.title ?? label;
  return (
    <div className="page">
      <div className="done enter">
        <div className="done__badge" aria-hidden="true"><IconCheckCircle size={26} /></div>
        <h1 ref={headingRef} tabIndex={-1}>{checkpoint ? 'Place saved' : 'Session saved'}</h1>
        <p className="muted">
          {formatMinutes(minutes)} on {name}.{' '}
          {checkpoint ? <>Next time, start at <strong className="ink">{checkpoint.position || checkpoint.nextAction || 'where you stopped'}</strong>.</> : 'The time is in your history.'}
        </p>
        {followUp && <p className="small mt-2">A task was added for what is still unresolved.</p>}
        {checkpoint && (
          <div className="done__card mt-6">
            <CheckpointCard cp={checkpoint} topicTitle={name} workspaceTitle={workspace?.title} compact />
          </div>
        )}
        <div className="row gap-2 mt-6 wrap" style={{ justifyContent: 'center' }}>
          <Link to="/" className="btn btn--primary">Back to Today</Link>
          {task && task.status === 'open' && (
            <Button
              variant="outline"
              onClick={() => {
                store.update((d) => updateTask(d, task.id, { status: 'done' }));
                toast.show(`Done: ${task.title}`);
              }}
            >
              Mark “{task.title.length > 28 ? task.title.slice(0, 27) + '…' : task.title}” done
            </Button>
          )}
          {next && (
            <Link to={`/focus?topic=${next.id}`} className="btn btn--outline" onClick={onAgain}>
              Focus on {next.title}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
