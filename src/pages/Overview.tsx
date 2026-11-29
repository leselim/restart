import { useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link, navigate } from '../lib/router';
import { Page } from '../components/Shell';
import { Button, EmptyState, Menu, WorkspaceTile, cx, useToast } from '../components/ui';
import { PlaceDialog } from '../components/forms/PlaceDialog';
import { IconArrowRight, IconCheck, IconHistory, IconInfo, IconPlay, IconPlus, IconResumeAt, IconWorkspace, IconClose } from '../components/icons';
import { attentionItems, dueOrder, focusLink, latestCheckpoint, nextAction, resumeLink, workload } from '../lib/logic/insights';
import { reviewState } from '../lib/logic/sorting';
import { missedEntries } from '../lib/logic/schedule';
import { formatMinutes, formatRelativeDay, timeOfDayGreeting, toLocalDate, today } from '../lib/dates';
import { MAX_PRIORITIES, prioritiesFor, setPriority, updateTask } from '../lib/data/mutations';
import type { Database, Task } from '../lib/types';

// "Not today" is remembered on this device for the rest of the day only. It changes nothing in the person's data.
const skipKey = () => `restart.skip.${today()}`;
function readSkips(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(skipKey()) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function Overview() {
  const db = useDb();
  const now = new Date();
  const name = db.preferences.displayName.trim().split(/\s+/)[0];
  const [skips, setSkips] = useState<string[]>(readSkips);
  const action = nextAction(db, now, { skip: skips });
  const load = workload(db, now);
  const review = reviewState(db, now);
  const setAside = (key: string) => {
    const next = [...skips, key];
    setSkips(next);
    try {
      window.localStorage.setItem(skipKey(), JSON.stringify(next));
    } catch {
      /* Storage can be unavailable. The suggestion simply returns next time. */
    }
  };
  const missed = missedEntries(db.schedule, now).filter((e) => !e.workspaceId || !db.workspaces.find((c) => c.id === e.workspaceId)?.archived);
  const overdue = db.tasks.filter((t) => t.status === 'open' && t.dueDate && t.dueDate < today(now)).length;

  return (
    <Page title="Today" eyebrow={`${timeOfDayGreeting(now)}${name ? `, ${name}` : ''}`} lead="You can fall behind without losing your place.">
      {review.due && action.kind !== 'sort_inbox' && action.kind !== 'decide_choice' && (
        <div className="notice notice--info" style={{ marginBottom: 16 }} role="note">
          <IconInfo aria-hidden="true" />
          <p className="grow">{review.reason} <Link to="/thoughts?sort=1" className="link-btn">Sort now</Link></p>
        </div>
      )}
      <div className="ov-grid">
        <section className="ov-left" aria-labelledby="ov-resume">
          <div className="section__head">
            <h2 id="ov-resume">{action.kind === 'resume_session' || action.kind === 'continue_checkpoint' ? 'Continue where you left off' : 'What to do next'}</h2>
          </div>
          <ResumeCard db={db} action={action} onSetAside={setAside} />
        </section>

        <section className="ov-right" aria-labelledby="ov-priorities">
          <Priorities db={db} />
        </section>

        <section className="ov-table" aria-labelledby="ov-plan">
          <PlanTable db={db} />
        </section>

        <aside className="ov-promo" aria-label={missed.length || overdue ? 'Need to catch up' : 'Mind reset'}>
          <PromoCard missedCount={missed.length} overdue={overdue} overload={load?.over ? load.message : ''} />
        </aside>
      </div>
    </Page>
  );
}

// ---------------------------------------------------------------------------

function ResumeCard({ db, action, onSetAside }: { db: Database; action: ReturnType<typeof nextAction>; onSetAside: (key: string) => void }) {
  const [placeOpen, setPlaceOpen] = useState(false);
  const cp =
    (action.topicId && latestCheckpoint(db, { topicId: action.topicId })) ||
    (action.taskId && latestCheckpoint(db, { taskId: action.taskId })) ||
    (action.workspaceId && latestCheckpoint(db, { workspaceId: action.workspaceId })) ||
    null;
  const workspace = db.workspaces.find((w) => w.id === (action.workspaceId ?? cp?.workspaceId));
  const showCp = !!cp && (['resume_session', 'start_planned', 'continue_checkpoint', 'start_topic', 'review_topic'].includes(action.kind) || (!!action.taskId && action.taskId === cp.taskId));
  const hasPlace = showCp && !!cp && action.kind !== 'resume_session' && action.kind !== 'start_planned';
  const pickUp = hasPlace && cp ? resumeLink(cp) : action.cta.to;
  const cta = hasPlace ? 'Pick up where you left off' : action.cta.label;

  return (
    <div className="card card--tint tint-sky resume-card">
      <div className="row gap-3" style={{ alignItems: 'flex-start' }}>
        <div className="grow">
          <p className="resume-card__eyebrow">
            <span>{workspace ? workspace.title : 'Next step'}</span>
            <span className="resume-card__why" title="Why this is suggested">
              <IconInfo size={12} aria-hidden="true" />
              <span className="sr-only">Why this is suggested: </span>
              Suggested
            </span>
          </p>
          <h3 className="resume-card__title">{action.title}</h3>
        </div>
        <Menu
          label="Place options"
          tone="on-tint"
          items={[
            { label: 'Saved places', icon: <IconHistory />, onSelect: () => navigate('/checkpoints') },
            ...(workspace ? [{ label: 'Open workspace', icon: <IconWorkspace />, onSelect: () => navigate(`/workspaces/${workspace.id}`) }] : []),
            ...(action.kind !== 'resume_session' && action.kind !== 'add_material' ? [{ label: 'Not today', icon: <IconClose />, onSelect: () => onSetAside(action.key) }] : []),
          ]}
        />
      </div>

      <div className="resume-card__next">
        <IconResumeAt size={16} aria-hidden="true" />
        <div className="grow stack gap-1">
          <p className="strong">{action.detail}</p>
          {action.because.length > 0 && (
            <ul className="because" aria-label="Why this is suggested">
              {action.because.slice(0, 3).map((b) => <li key={b}>{b}</li>)}
            </ul>
          )}
          {action.note && <p className="small warn-text">{action.note}</p>}
          {showCp && cp.position && <p className="small">Where I stopped: {cp.position}</p>}
          {showCp && cp.unresolved && <p className="small">Still unresolved: {cp.unresolved}</p>}
          {showCp && cp.covered && (
            <p className="small resume-card__recap truncate" title={cp.covered}>
              Last time, {formatRelativeDay(toLocalDate(new Date(cp.sessionDate))).toLowerCase()}
              {cp.durationMinutes ? `, ${formatMinutes(cp.durationMinutes)}` : ''}: {cp.covered}
            </p>
          )}
        </div>
      </div>

      {action.alternatives.length > 0 && (
        <div className="resume-card__alt">
          <p className="xs">Or:</p>
          <ul>
            {action.alternatives.map((a) => (
              <li key={a.key}>
                <button type="button" className="link-btn" onClick={() => navigate(a.cta.to)}>{a.title}</button>
                <span className="xs" style={{ display: 'block' }}>{a.because[0]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="resume-card__foot">
        {action.kind !== 'decide_choice' && action.kind !== 'sort_inbox' && action.kind !== 'catch_up' && action.kind !== 'add_material' ? (
          <Button variant="ghost" onClick={() => setPlaceOpen(true)}>
            Save your place
          </Button>
        ) : (
          <span />
        )}
        <Button variant="primary" onClick={() => navigate(pickUp)}>
          <IconPlay aria-hidden="true" /> {cta}
        </Button>
      </div>
      <PlaceDialog open={placeOpen} onClose={() => setPlaceOpen(false)} workspaceId={action.workspaceId ?? null} taskId={action.taskId ?? null} topicId={action.topicId ?? null} />
    </div>
  );
}

// ---------------------------------------------------------------------------

function Priorities({ db }: { db: Database }) {
  const store = useStore();
  const toast = useToast();
  const t = today();
  const chosen = prioritiesFor(db, t);
  const [choosing, setChoosing] = useState(false);
  const candidates = dueOrder(db.tasks.filter((x) => x.status === 'open' && x.priorityDate !== t));
  const full = chosen.length >= MAX_PRIORITIES;

  const done = (task: Task) => {
    store.update((d) => updateTask(d, task.id, { status: 'done' }));
    toast.show(`Done: ${task.title}`, { action: { label: 'Undo', run: () => store.update((d) => updateTask(d, task.id, { status: 'open' })) } });
  };
  const choose = (task: Task) => {
    let ok = true;
    store.update((d) => {
      const r = setPriority(d, task.id, t);
      ok = r.ok;
      return r.db;
    });
    if (!ok) toast.show(`Up to ${MAX_PRIORITIES} priorities a day. Release one to make room.`);
  };
  const release = (task: Task) => store.update((d) => setPriority(d, task.id, null).db);

  return (
    <>
      <div className="section__head">
        <h2 id="ov-priorities">Today’s priorities</h2>
        <span className="xs muted num">{chosen.length} of {MAX_PRIORITIES}</span>
      </div>
      <div className="card stack gap-3">
        {chosen.length === 0 && !choosing && (
          <p className="small muted">Choose up to three things that would make today a good day. Nothing is chosen for you.</p>
        )}
        {chosen.length > 0 && (
          <ul className="stack gap-2">
            {chosen.map((task) => {
              const ws = db.workspaces.find((w) => w.id === task.workspaceId);
              return (
                <li key={task.id} className="row gap-2" style={{ alignItems: 'center' }}>
                  <button type="button" className="tick" aria-label={`Mark “${task.title}” done`} title="Mark done" onClick={() => done(task)}>
                    <IconCheck aria-hidden="true" />
                  </button>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <strong className="truncate" style={{ display: 'block' }}>{task.title}</strong>
                    {ws && <small className="muted">{ws.title}</small>}
                  </div>
                  <Link to={focusLink({ workspaceId: task.workspaceId, taskId: task.id })} className="btn btn--ghost btn--sm" aria-label={`Focus on ${task.title}`}>
                    <IconPlay aria-hidden="true" /> <span className="hide-sm">Focus</span>
                  </Link>
                  <button type="button" className="icon-btn icon-btn--plain icon-btn--sm" aria-label={`Release “${task.title}” from today`} title="Release from today" onClick={() => release(task)}>
                    <IconClose aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {choosing && (
          <div className="stack gap-1" role="group" aria-label="Choose a priority">
            {candidates.length === 0 ? (
              <p className="small muted">No open tasks yet. Add one in a workspace.</p>
            ) : (
              candidates.slice(0, 6).map((task) => (
                <button key={task.id} type="button" className="menu-row" onClick={() => { choose(task); if (chosen.length + 1 >= MAX_PRIORITIES) setChoosing(false); }}>
                  <span className="truncate">{task.title}</span>
                  <IconPlus size={14} aria-hidden="true" />
                </button>
              ))
            )}
          </div>
        )}
        <div className="row gap-2">
          {!full && (
            <Button size="sm" variant="outline" onClick={() => setChoosing((v) => !v)} aria-expanded={choosing}>
              {choosing ? 'Done choosing' : chosen.length ? 'Add another' : 'Choose priorities'}
            </Button>
          )}
          {full && <p className="xs muted">That is enough for one day.</p>}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------

function PlanTable({ db }: { db: Database }) {
  const store = useStore();
  const toast = useToast();
  const items = attentionItems(db).filter((i) => i.kind !== 'missed').slice(0, 6);

  const complete = (taskId: string, title: string) => {
    store.update((d) => updateTask(d, taskId, { status: 'done' }));
    toast.show(`Done: ${title}`, { action: { label: 'Undo', run: () => store.update((d) => updateTask(d, taskId, { status: 'open' })) } });
  };

  return (
    <>
      <div className="section__head wrap">
        <h2 id="ov-plan">Your plan</h2>
        <Link to="/planner" className="link-btn small">Open planner</Link>
      </div>
      {items.length === 0 ? (
        <EmptyState icon={<IconCheck />} title="Nothing planned right now">
          {db.workspaces.length ? 'No blocks, due dates or reviews are coming up. Add time in the planner when you want it.' : 'Create a workspace and what is coming up shows here.'}
        </EmptyState>
      ) : (
        <div className="table-scroll">
          <table className="dtable attention">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Status</th>
                <th scope="col" className="hide-sm">When</th>
                <th scope="col" className="hide-sm">Time</th>
                <th scope="col"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => {
                const workspace = db.workspaces.find((c) => c.id === i.workspaceId);
                return (
                  <tr key={i.id}>
                    <td>
                      <div className="name-cell">
                        <WorkspaceTile workspace={workspace ?? { code: '', title: '' }} dark size="sm" />
                        <div style={{ minWidth: 0 }}>
                          <strong className="truncate">{i.title}</strong>
                          <small className="inline-meta"><span>{workspace?.title ?? 'No workspace'}</span><span className="show-sm">{i.when}</span></small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className={cx('badge', i.tone === 'warn' && 'badge--warn', i.tone === 'info' && 'badge--info', i.tone === 'good' && 'badge--good')}>
                        <span className="badge__dot" aria-hidden="true" />
                        {i.status}
                      </span>
                    </td>
                    <td className="hide-sm num small">{i.when}</td>
                    <td className="hide-sm num small">{i.minutes ? formatMinutes(i.minutes) : ''}</td>
                    <td>
                      <div className="row gap-1" style={{ justifyContent: 'flex-end' }}>
                        {i.kind === 'task' && (
                          <button type="button" className="tick" aria-label={`Mark “${i.title}” done`} title="Mark done" onClick={() => complete(i.sourceId, i.title)}>
                            <IconCheck aria-hidden="true" />
                          </button>
                        )}
                        {i.action && (
                          <Link to={i.action.to} className="btn btn--ghost btn--sm" aria-label={`${i.action.label}: ${i.title}`}>
                            <span className="hide-sm">{i.action.label}</span>
                            <IconArrowRight aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

function PromoCard({ missedCount, overdue, overload }: { missedCount: number; overdue: number; overload: string }) {
  const behind = missedCount > 0 || overdue > 0 || !!overload;
  return (
    <div className="dark-stack">
      <div className="dark-card promo">
        {behind ? (
          <>
            <h2 className="promo__title">
              Need to <span className="emphasis-pill">catch up</span>?
            </h2>
            <p className="small mt-3">
              {missedCount > 0 && `${missedCount} planned block${missedCount === 1 ? ' was' : 's were'} not used${overdue ? ' and ' : '. '}`}
              {overdue > 0 && `${overdue} task${overdue === 1 ? ' is' : 's are'} past due. `}
              {overload && !missedCount && !overdue ? `${overload} ` : ''}
              Your places are saved. Choose what still matters and nothing changes until you approve it.
            </p>
            <div className="row gap-2 mt-6 wrap">
              <Button variant="accent" onClick={() => navigate('/catch-up')}>Review what to do</Button>
            </div>
          </>
        ) : (
          <>
            <h2 className="promo__title">
              Ten minutes to <span className="emphasis-pill">clear</span> your head
            </h2>
            <p className="small mt-3">Four short steps, then a plan for what matters, what can wait and what to do next.</p>
            <div className="row gap-2 mt-6 wrap">
              <Button variant="accent" onClick={() => navigate('/reset')}>Start a mind reset</Button>
            </div>
          </>
        )}
        <svg className="dark-card__deco" viewBox="0 0 150 120" fill="none" aria-hidden="true">
          <rect x="44" y="30" width="96" height="74" rx="10" stroke="currentColor" strokeWidth="1.2" transform="rotate(-12 92 67)" />
          <rect x="58" y="38" width="96" height="74" rx="10" stroke="currentColor" strokeWidth="1.2" transform="rotate(-4 106 75)" />
          <rect x="72" y="48" width="96" height="74" rx="10" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </div>
    </div>
  );
}
