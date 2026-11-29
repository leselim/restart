import { useEffect, useRef, useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link } from '../lib/router';
import { Page } from '../components/Shell';
import { CheckpointCard } from '../components/CheckpointCard';
import { Button, EmptyState, IconButton, Segmented, StatusBadge, STATUS_LABEL, UNDERSTANDING_LABEL, useToast } from '../components/ui';
import { IconAlert, IconCheck, IconCheckpoint, IconExternal, IconLink, IconLock, IconPlay, IconPlus, IconResumeAt, IconTrash } from '../components/icons';
import { addTask, createsCycle, updateTask, updateTopic } from '../lib/data/mutations';
import { sessionLink } from '../lib/logic/insights';
import { prerequisitesMet } from '../lib/logic/schedule';
import { formatDue, formatMinutes } from '../lib/dates';
import { optionalUrl } from '../lib/forms';
import { uid } from '../lib/id';
import type { TopicStatus, Understanding } from '../lib/types';
import { NotFound } from './NotFound';

/** Debounced autosave for long text fields, with a visible saved state. */
function useAutosave(value: string, save: (v: string) => void, delay = 600) {
  const [state, setState] = useState<'idle' | 'pending' | 'saved'>('idle');
  const first = useRef(true);
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setState('pending');
    const t = window.setTimeout(() => {
      latest.current(value);
      setState('saved');
    }, delay);
    return () => window.clearTimeout(t);
  }, [value, delay]);
  return state;
}

export function TopicDetail({ workspaceId, topicId }: { workspaceId: string; topicId: string }) {
  const db = useDb();
  const topic = db.topics.find((t) => t.id === topicId && t.workspaceId === workspaceId);
  if (!topic) return <NotFound what="topic" />;
  return <TopicView key={topic.id} workspaceId={workspaceId} topicId={topicId} />;
}

function TopicView({ workspaceId, topicId }: { workspaceId: string; topicId: string }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const topic = db.topics.find((t) => t.id === topicId)!;
  const workspace = db.workspaces.find((c) => c.id === workspaceId)!;
  const mod = db.sections.find((m) => m.id === topic.sectionId);

  const [notes, setNotes] = useState(topic.notes);
  const [explanation, setExplanation] = useState(topic.explanation);
  const [position, setPosition] = useState(topic.position);
  const [res, setRes] = useState({ label: '', url: '' });
  const [resError, setResError] = useState('');
  const [taskTitle, setTaskTitle] = useState('');

  const notesState = useAutosave(notes, (v) => store.update((d) => updateTopic(d, topic.id, { notes: v })));
  const explState = useAutosave(explanation, (v) => store.update((d) => updateTopic(d, topic.id, { explanation: v })));

  const checkpoints = db.checkpoints.filter((c) => c.topicId === topic.id).sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
  const sessions = db.sessions.filter((s) => s.topicId === topic.id);
  const minutes = sessions.reduce((s, x) => s + x.activeMinutes, 0);
  const tasks = db.tasks.filter((t) => t.topicId === topic.id && t.status === 'open');
  const workspaceTopics = db.topics.filter((t) => t.workspaceId === workspace.id && t.id !== topic.id);
  const blocked = topic.status === 'not_started' && !prerequisitesMet(topic, db.topics);
  const firstOpen = checkpoints.find((c) => !c.resolved);

  const setStatus = (s: TopicStatus) => {
    store.update((d) => updateTopic(d, topic.id, { status: s }));
    toast.show(`Marked as ${STATUS_LABEL[s].toLowerCase()}`);
  };

  const savePosition = (e: React.FormEvent) => {
    e.preventDefault();
    store.update((d) => updateTopic(d, topic.id, { position: position.trim() }));
    toast.show('Resume position saved');
  };

  const addResource = (e: React.FormEvent) => {
    e.preventDefault();
    if (!res.url.trim()) return setResError('Paste a link');
    const u = optionalUrl.safeParse(res.url);
    if (!u.success) return setResError(u.error.issues[0].message);
    const label = res.label.trim() || res.url.replace(/^https?:\/\//, '').slice(0, 60);
    store.update((d) => updateTopic(d, topic.id, { resources: [...topic.resources, { id: uid('rs'), label, url: res.url.trim() }] }));
    setRes({ label: '', url: '' });
    setResError('');
  };

  const addFollowUp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    store.update((d) => addTask(d, { title: taskTitle, description: '', workspaceId: workspace.id, topicId: topic.id, importance: 'medium', estimateMinutes: 25, dueDate: null }).db);
    setTaskTitle('');
    toast.show('Task added');
  };

  const togglePrereq = (id: string, on: boolean) => {
    if (on && createsCycle(db.topics, topic.id, id)) {
      toast.show('That would create a loop: the other topic already depends on this one.', { tone: 'error' });
      return;
    }
    const next = on ? [...topic.prerequisiteIds, id] : topic.prerequisiteIds.filter((p) => p !== id);
    store.update((d) => updateTopic(d, topic.id, { prerequisiteIds: next }));
  };

  return (
    <Page
      title={topic.title}
      breadcrumbs={[
        { label: 'Workspaces', to: '/workspaces' },
        { label: workspace.title, to: `/workspaces/${workspace.id}` },
        { label: mod?.title ?? 'Topic' },
      ]}
      actions={
        <>
          <StatusBadge status={topic.status} />
          {topic.status !== 'completed' && !workspace.archived && (
            <Link to={sessionLink(topic.id)} className="btn btn--primary">
              <IconPlay aria-hidden="true" /> {topic.status === 'not_started' ? 'Start focusing' : 'Resume'}
            </Link>
          )}
        </>
      }
    >
      <div className="split split--wide-aside">
        <div className="stack gap-6">
          <section className="card card--tint tint-sky" aria-labelledby="t-resume">
            <h2 id="t-resume" className="sr-only">Resume position</h2>
            <form className="resume-form" onSubmit={savePosition}>
              <IconResumeAt size={18} aria-hidden="true" />
              <div className="grow">
                <label htmlFor="t-pos" className="xs strong">Resume at</label>
                <input id="t-pos" className="input input--bare" value={position} onChange={(e) => setPosition(e.target.value)} placeholder="e.g. Chapter 4, p. 63 or Video 2 at 12:40" />
              </div>
              <Button type="submit" size="sm" variant="primary" disabled={position.trim() === topic.position}>
                Save
              </Button>
            </form>
            {firstOpen?.nextAction && <p className="small mt-3"><span className="strong">Next action:</span> {firstOpen.nextAction}</p>}
            {blocked && (
              <p className="small mt-3 row gap-2"><IconLock size={14} aria-hidden="true" /> Suggested after: {topic.prerequisiteIds.map((id) => db.topics.find((t) => t.id === id)?.title).join(', ')}</p>
            )}
          </section>

          <section aria-labelledby="t-status">
            <h2 id="t-status" className="h-label">Status and understanding</h2>
            <div className="row gap-4 wrap mt-3">
              <Segmented<TopicStatus>
                name="t-status"
                label="Status"
                value={topic.status}
                onChange={setStatus}
                options={(Object.keys(STATUS_LABEL) as TopicStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
              />
              <Segmented<Understanding>
                name="t-und"
                label="How well you understand it"
                value={topic.understanding}
                onChange={(u) => store.update((d) => updateTopic(d, topic.id, { understanding: u }))}
                options={(['unrated', 'shaky', 'partial', 'solid'] as Understanding[]).map((u) => ({ value: u, label: UNDERSTANDING_LABEL[u] }))}
              />
            </div>
            {topic.status === 'completed' && (topic.understanding === 'shaky' || topic.understanding === 'partial') && (
              <div className="notice notice--warn mt-3" role="note">
                <IconAlert aria-hidden="true" />
                <div className="notice__body">
                  Finished isn’t the same as completed. You rated this “{UNDERSTANDING_LABEL[topic.understanding].toLowerCase()}”.{' '}
                  <button type="button" className="link-btn" onClick={() => setStatus('needs_review')}>Mark as needs review</button>
                </div>
              </div>
            )}
          </section>

          <section aria-labelledby="t-notes">
            <div className="row between">
              <h2 id="t-notes" className="h-label">Notes</h2>
              <SaveState state={notesState} />
            </div>
            <textarea className="textarea mt-3" rows={6} value={notes} onChange={(e) => setNotes(e.target.value)} aria-labelledby="t-notes" placeholder="Key points, formulas, things to remember…" />
          </section>

          <section aria-labelledby="t-expl">
            <div className="row between">
              <h2 id="t-expl" className="h-label">In my own words</h2>
              <SaveState state={explState} />
            </div>
            <p className="xs muted mt-1">Explaining it simply is a quick check of whether it has really landed.</p>
            <textarea className="textarea mt-3" rows={4} value={explanation} onChange={(e) => setExplanation(e.target.value)} aria-labelledby="t-expl" placeholder="If I had to explain this to a friend…" />
          </section>

          <section aria-labelledby="t-hist">
            <div className="section__head">
              <h2 id="t-hist">Checkpoint history</h2>
              <span className="xs muted num">{checkpoints.length} saved</span>
            </div>
            {checkpoints.length === 0 ? (
              <EmptyState icon={<IconCheckpoint />} title="No checkpoints yet">
                When you end a session, RESTART asks five quick questions and saves your place here.
              </EmptyState>
            ) : (
              <div className="stack gap-3">
                {checkpoints.map((c) => (
                  <CheckpointCard key={c.id} cp={c} latest={c.id === firstOpen?.id} />
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="stack gap-6">
          <section className="card" aria-labelledby="t-facts">
            <h2 id="t-facts" className="h-label">At a glance</h2>
            <dl className="meta mt-3">
              <dt>Workspace</dt>
              <dd><Link to={`/workspaces/${workspace.id}`} className="link-btn">{workspace.title}</Link></dd>
              <dt>Section</dt>
              <dd>{mod?.title}</dd>
              <dt>Estimate</dt>
              <dd className="num">{formatMinutes(topic.estimateMinutes)}</dd>
              <dt>Focus time</dt>
              <dd className="num">{formatMinutes(minutes)} over {sessions.length} session{sessions.length === 1 ? '' : 's'}</dd>
            </dl>
          </section>

          <section className="card" aria-labelledby="t-res">
            <h2 id="t-res" className="h-label">Resources</h2>
            <ul className="stack gap-2 mt-3">
              {topic.resources.length === 0 && <li className="small muted">No links yet.</li>}
              {topic.resources.map((r) => (
                <li key={r.id} className="row gap-2">
                  <IconLink size={14} className="muted" aria-hidden="true" />
                  <a href={r.url} target="_blank" rel="noreferrer noopener" className="grow small truncate link-btn" style={{ textDecoration: 'none' }}>
                    {r.label} <IconExternal size={11} style={{ display: 'inline' }} aria-label="(opens in a new tab)" />
                  </a>
                  <IconButton label={`Remove ${r.label}`} size="sm" tone="plain" onClick={() => store.update((d) => updateTopic(d, topic.id, { resources: topic.resources.filter((x) => x.id !== r.id) }))}>
                    <IconTrash aria-hidden="true" />
                  </IconButton>
                </li>
              ))}
            </ul>
            <form className="stack gap-2 mt-3" onSubmit={addResource} noValidate>
              <label className="sr-only" htmlFor="r-label">Link name</label>
              <input id="r-label" className="input" placeholder="Name (optional)" value={res.label} onChange={(e) => setRes({ ...res, label: e.target.value })} />
              <div className="row gap-2">
                <label className="sr-only" htmlFor="r-url">Link address</label>
                <input id="r-url" className="input" type="url" placeholder="https://" value={res.url} onChange={(e) => setRes({ ...res, url: e.target.value })} aria-invalid={!!resError} />
                <Button type="submit" variant="outline">Add</Button>
              </div>
              {resError && <span className="field__error" role="alert">{resError}</span>}
            </form>
          </section>

          <section className="card" aria-labelledby="t-tasks">
            <h2 id="t-tasks" className="h-label">Open tasks</h2>
            <ul className="stack gap-2 mt-3">
              {tasks.length === 0 && <li className="small muted">Nothing outstanding for this topic.</li>}
              {tasks.map((t) => (
                <li key={t.id} className="row gap-2" style={{ alignItems: 'flex-start' }}>
                  <button type="button" className="tick" aria-label={`Mark “${t.title}” done`} onClick={() => { store.update((d) => updateTask(d, t.id, { status: 'done' })); toast.show('Task done'); }}>
                    <IconCheck aria-hidden="true" />
                  </button>
                  <div className="grow">
                    <span className="small">{t.title}</span>
                    {t.dueDate && <span className="xs muted" style={{ display: 'block' }}>{formatDue(t.dueDate)}</span>}
                  </div>
                </li>
              ))}
            </ul>
            <form className="row gap-2 mt-3" onSubmit={addFollowUp}>
              <label className="sr-only" htmlFor="t-new-task">New task for this topic</label>
              <input id="t-new-task" className="input" placeholder="Add a follow-up task" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
              <IconButton label="Add task" type="submit" disabled={!taskTitle.trim()}>
                <IconPlus aria-hidden="true" />
              </IconButton>
            </form>
          </section>

          <section className="card" aria-labelledby="t-pre">
            <h2 id="t-pre" className="h-label">Do after</h2>
            <p className="xs muted mt-1">Topics that should be completed first. Used to order your plan.</p>
            {workspaceTopics.length === 0 ? (
              <p className="small muted mt-3">No other topics in this workspace yet.</p>
            ) : (
              <fieldset className="stack gap-2 mt-3 prereq-list">
                <legend className="sr-only">Prerequisites</legend>
                {workspaceTopics.map((t) => (
                  <label key={t.id} className="check small">
                    <input type="checkbox" checked={topic.prerequisiteIds.includes(t.id)} onChange={(e) => togglePrereq(t.id, e.target.checked)} />
                    <span>
                      {t.title}
                      {t.status === 'completed' && <span className="muted"> (done)</span>}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
          </section>
        </aside>
      </div>
    </Page>
  );
}

function SaveState({ state }: { state: 'idle' | 'pending' | 'saved' }) {
  return (
    <span className="xs muted" role="status" aria-live="polite">
      {state === 'pending' ? 'Saving…' : state === 'saved' ? 'Saved' : ''}
    </span>
  );
}
