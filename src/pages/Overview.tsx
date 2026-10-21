import { useMemo, useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link, navigate } from '../lib/router';
import { Page, useShell } from '../components/Shell';
import { AreaChart, type Point } from '../components/AreaChart';
import { Button, CourseTile, EmptyState, Menu, Progress, StatusBadge, cx, useToast } from '../components/ui';
import {
  IconArrowRight,
  IconCheck,
  IconHistory,
  IconInfo,
  IconLearning,
  IconPlay,
  IconPlus,
  IconResumeAt,
  IconSliders,
  IconArchive,
} from '../components/icons';
import { activityByDay, attentionItems, courseProgress, latestCheckpoint, nextAction, sessionLink, type AttentionItem } from '../lib/logic/insights';
import { missedEntries, studyQueue } from '../lib/logic/schedule';
import { addDays, formatMinutes, formatRelativeDay, parseLocalDate, timeOfDayGreeting, toLocalDate, today } from '../lib/dates';
import { updateCourse, updateTask } from '../lib/data/mutations';
import type { Course, Database } from '../lib/types';

const RANGES = [
  { key: '1W', days: 7 },
  { key: '2W', days: 14 },
  { key: '1M', days: 30 },
] as const;

export function Overview() {
  const db = useDb();
  const now = new Date();
  const name = db.preferences.displayName.trim().split(/\s+/)[0];
  const action = nextAction(db, now);
  const missed = missedEntries(db.schedule, now).filter((e) => !db.courses.find((c) => c.id === e.courseId)?.archived);

  return (
    <Page title="Overview" eyebrow={`${timeOfDayGreeting(now)}${name ? `, ${name}` : ''}`}>
      <div className="ov-grid">
        <section className="ov-left" aria-labelledby="ov-resume">
          <div className="section__head">
            <h2 id="ov-resume">Where you left off</h2>
          </div>
          <ResumeCard db={db} action={action} />
        </section>

        <section className="ov-right" aria-labelledby="ov-courses">
          <div className="section__head">
            <h2 id="ov-courses">Your courses</h2>
            <Link to="/learning" className="icon-btn icon-btn--plain icon-btn--sm" aria-label="Manage courses" title="Manage courses">
              <IconSliders aria-hidden="true" />
            </Link>
          </div>
          <CourseCards db={db} />
        </section>

        <section className="ov-table" aria-labelledby="ov-attention">
          <AttentionTable db={db} missedCount={missed.length} />
        </section>

        <aside className="ov-promo" aria-label={missed.length ? 'Catch-up' : 'Thought parking lot'}>
          <PromoCard db={db} missedCount={missed.length} />
        </aside>
      </div>
    </Page>
  );
}

// ---------------------------------------------------------------------------

function ResumeCard({ db, action }: { db: Database; action: ReturnType<typeof nextAction> }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>(RANGES[0]);
  const t = today();
  const topic = action.topicId ? db.topics.find((x) => x.id === action.topicId) : undefined;
  const course = topic ? db.courses.find((c) => c.id === topic.courseId) : undefined;
  const cp = topic ? latestCheckpoint(db, { topicId: topic.id }) : null;

  const data: Point[] = useMemo(() => {
    const from = addDays(t, -(range.days - 1));
    return activityByDay(db, from, range.days).map((d) => {
      const date = parseLocalDate(d.date);
      return {
        key: d.date,
        label: range.days <= 7 ? date.toLocaleDateString('en-GB', { weekday: 'narrow' }) : String(date.getDate()),
        longLabel: date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
        value: d.minutes,
      };
    });
  }, [db.sessions, range, t]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = data.reduce((s, d) => s + d.value, 0);
  const showAxisEvery = range.days > 14;

  return (
    <div className="card card--tint tint-sky resume-card">
      <div className="row gap-3" style={{ alignItems: 'flex-start' }}>
        <div className="grow">
          <p className="resume-card__eyebrow">
            <span>{course ? course.title : action.kind === 'catch_up' ? 'Catch-up' : 'Next step'}</span>
            <span className="resume-card__why" title="Why this is suggested">
              <IconInfo size={12} aria-hidden="true" />
              <span className="sr-only">Why this is suggested: </span>
              {action.reason}
            </span>
          </p>
          <h3 className="resume-card__title">{action.title}</h3>
        </div>
        {topic && (
          <Menu
            label="Checkpoint options"
            tone="on-tint"
            items={[
              { label: 'Open topic', icon: <IconLearning />, onSelect: () => navigate(`/learning/${topic.courseId}/topics/${topic.id}`) },
              { label: 'Checkpoint history', icon: <IconHistory />, onSelect: () => navigate(`/checkpoints?topic=${topic.id}`) },
            ]}
          />
        )}
      </div>

      <div className="resume-card__next">
        <IconResumeAt size={16} aria-hidden="true" />
        <div className="grow">
          <p className="strong">{action.detail}</p>
          {cp && cp.position && action.kind !== 'resume_session' && action.detail !== `Resume at ${cp.position}` && <p className="small">Resume at {cp.position}</p>}
          {cp && cp.covered && (
            <p className="small resume-card__recap truncate" title={cp.covered}>
              Last time · {formatRelativeDay(toLocalDate(new Date(cp.sessionDate))).toLowerCase()}, {formatMinutes(cp.durationMinutes)}: {cp.covered}
            </p>
          )}
        </div>
      </div>

      <div className="resume-card__chart">
        <AreaChart data={data} height={64} label={`Study time, last ${range.days} days`} showAxis={!showAxisEvery} />
      </div>

      <div className="resume-card__foot">
        <div className="range-tabs" role="group" aria-label="Chart range">
          {RANGES.map((r) => (
            <button key={r.key} type="button" aria-pressed={range.key === r.key} onClick={() => setRange(r)}>
              {r.key}
            </button>
          ))}
          <span className="xs muted num" style={{ alignSelf: 'center', marginLeft: 6 }}>
            {formatMinutes(total)} studied
          </span>
        </div>
        <Button variant="primary" onClick={() => navigate(action.cta.to)}>
          {action.kind === 'resume_session' || action.kind === 'start_planned' || action.kind === 'continue_checkpoint' ? <IconPlay aria-hidden="true" /> : null}
          {action.cta.label}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function CourseCards({ db }: { db: Database }) {
  const store = useStore();
  const toast = useToast();
  const active = db.courses.filter((c) => !c.archived);
  const lastActivity = (c: Course) => db.sessions.filter((s) => s.courseId === c.id).reduce((m, s) => (s.endedAt > m ? s.endedAt : m), c.updatedAt);
  const sorted = [...active].sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)));

  if (!active.length) {
    return (
      <EmptyState icon={<IconLearning />} title="No courses yet" action={<Button variant="primary" size="sm" onClick={() => navigate('/learning?new=1')}><IconPlus aria-hidden="true" /> Add a course</Button>}>
        Add what you are studying and its topics. RESTART keeps your place in each one separately.
      </EmptyState>
    );
  }

  return (
    <div className="course-cards" role="list">
      {sorted.map((c) => {
        const p = courseProgress(db, c);
        const next = studyQueue(db, c.id)[0];
        const delta = p.completedThisWeek > 0 ? `+${p.completedThisWeek} this week` : p.needsReview > 0 ? `${p.needsReview} to review` : p.inProgress ? `${p.inProgress} in progress` : '';
        return (
          <div key={c.id} role="listitem" className={cx('card card--tint course-card', `tint-${c.tint}`)}>
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <Link to={`/learning/${c.id}`} className="grow course-card__link">
                <span className="course-card__count num">
                  {p.completed}/{p.total}
                  <span className="course-card__unit"> topics</span>
                </span>
                <span className="course-card__title">{c.title}</span>
              </Link>
              <Menu
                label={`${c.title} options`}
                tone="on-tint"
                items={[
                  { label: 'Open course', icon: <IconLearning />, onSelect: () => navigate(`/learning/${c.id}`) },
                  ...(next ? [{ label: `Study “${next.title}”`, icon: <IconPlay />, onSelect: () => navigate(sessionLink(next.id)) }] : []),
                  {
                    label: 'Archive course',
                    icon: <IconArchive />,
                    separatorBefore: true,
                    onSelect: () => {
                      store.update((d) => updateCourse(d, c.id, { archived: true }));
                      toast.show(`Archived ${c.title}`, { action: { label: 'Undo', run: () => store.update((d) => updateCourse(d, c.id, { archived: false })) } });
                    },
                  },
                ]}
              />
            </div>
            {next && (
              <p className="course-card__next clamp-2">
                Next: <strong>{next.title}</strong>
              </p>
            )}
            <div className="course-card__mid">
              <Progress value={p.ratio} label={`${c.title}: ${p.completed} of ${p.total} topics completed`} tone="on-tint" />
            </div>
            <div className="row between course-card__foot">
              <CourseTile course={c} />
              {delta && <span className="delta tint-ink">{delta}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------

type Window = 'today' | 'week' | 'fortnight';
type Kind = 'all' | AttentionItem['kind'];

function AttentionTable({ db, missedCount }: { db: Database; missedCount: number }) {
  const store = useStore();
  const toast = useToast();
  const [win, setWin] = useState<Window>('week');
  const [kind, setKind] = useState<Kind>('all');
  const t = today();
  const all = attentionItems(db);
  const items = all.filter((i) => {
    if (kind !== 'all' && i.kind !== kind && !(kind === 'session' && i.kind === 'missed')) return false;
    if (win === 'today') return i.kind === 'session' || i.kind === 'missed' || i.kind === 'review' || (i.kind === 'task' && i.status === 'Overdue') || i.when === 'Due today';
    if (win === 'week' && i.kind === 'deadline') {
      const d = db.deadlines.find((x) => x.id === i.sourceId);
      return !!d && d.dueDate <= addDays(t, 7);
    }
    return true;
  });
  const todayCount = all.filter((i) => i.kind === 'session').length;
  const headline = missedCount > 0 ? `${missedCount} session${missedCount === 1 ? '' : 's'} slipped` : todayCount ? `${todayCount} session${todayCount === 1 ? '' : 's'} planned today` : 'Nothing urgent today';

  const complete = (taskId: string, title: string) => {
    store.update((d) => updateTask(d, taskId, { status: 'done' }));
    toast.show(`Done: ${title}`, { action: { label: 'Undo', run: () => store.update((d) => updateTask(d, taskId, { status: 'open' })) } });
  };

  return (
    <>
      <div className="section__head wrap">
        <h2 id="ov-attention">{headline}</h2>
        <div className="row gap-2">
          <label className="sr-only" htmlFor="att-window">Time window</label>
          <select id="att-window" className="select select--pill" value={win} onChange={(e) => setWin(e.target.value as Window)}>
            <option value="today">Today</option>
            <option value="week">7 days</option>
            <option value="fortnight">14 days</option>
          </select>
          <label className="sr-only" htmlFor="att-kind">Type</label>
          <select id="att-kind" className="select select--pill" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="all">Everything</option>
            <option value="session">Sessions</option>
            <option value="task">Tasks</option>
            <option value="review">Reviews</option>
            <option value="deadline">Deadlines</option>
          </select>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState icon={<IconCheck />} title="You’re clear for now">
          {db.courses.length ? 'Nothing is planned, due or waiting for review in this window.' : 'Once you add courses and plan sessions, what needs attention shows up here.'}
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
                <th scope="col">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.slice(0, 7).map((i) => {
                const course = db.courses.find((c) => c.id === i.courseId);
                return (
                  <tr key={i.id}>
                    <td>
                      <div className="name-cell">
                        <CourseTile course={course ?? { code: i.kind === 'task' ? '✓' : '·', title: '' }} dark size="sm" />
                        <div style={{ minWidth: 0 }}>
                          <strong className="truncate">{i.title}</strong>
                          <small>{course?.code ?? (i.kind === 'task' ? 'Personal' : '—')}<span className="show-sm"> · {i.when}</span></small>
                        </div>
                      </div>
                    </td>
                    <td>
                      {i.kind === 'review' ? (
                        <StatusBadge status="needs_review" />
                      ) : (
                        <span className={cx('badge', i.tone === 'warn' && 'badge--warn', i.tone === 'info' && 'badge--info', i.tone === 'good' && 'badge--good')}>
                          <span className="badge__dot" aria-hidden="true" />
                          {i.status}
                        </span>
                      )}
                    </td>
                    <td className="hide-sm num small">{i.when}</td>
                    <td className="hide-sm num small">{i.minutes ? formatMinutes(i.minutes) : '—'}</td>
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
          {items.length > 7 && (
            <p className="small muted mt-2">
              {items.length - 7} more · <Link to="/planner" className="link-btn">See the planner</Link>
            </p>
          )}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

function PromoCard({ db, missedCount }: { db: Database; missedCount: number }) {
  const { openCapture } = useShell();
  const overdue = db.tasks.filter((t) => t.status === 'open' && t.kind === 'study' && t.dueDate && t.dueDate < today()).length;
  const inbox = db.thoughts.filter((t) => t.status === 'inbox').length;
  const behind = missedCount > 0 || overdue > 0;

  return (
    <div className="dark-stack">
      <div className="dark-card promo">
        {behind ? (
          <>
            <h2 className="promo__title">
              Fell <span className="serif-pill">behind</span>? Your place is still saved
            </h2>
            <p className="small mt-3">
              {missedCount > 0 && `${missedCount} planned session${missedCount === 1 ? '' : 's'} didn’t happen${overdue ? ' and ' : '. '}`}
              {overdue > 0 && `${overdue} study task${overdue === 1 ? ' is' : 's are'} overdue. `}
              Choose what still matters and fit it into the time you actually have.
            </p>
            <div className="row gap-2 mt-6 wrap">
              <Button variant="accent" onClick={() => navigate('/catch-up')}>
                Start catch-up
              </Button>
            </div>
          </>
        ) : (
          <>
            <h2 className="promo__title">
              Park the <span className="serif-pill">noise</span>, keep your focus
            </h2>
            <p className="small mt-3">
              Something pops into your head mid-session? Park it in two seconds and get straight back.
              {inbox > 0 && ` ${inbox} thought${inbox === 1 ? '' : 's'} waiting to be sorted.`}
            </p>
            <div className="row gap-2 mt-6 wrap">
              <Button variant="accent" onClick={openCapture}>
                Park a thought
              </Button>
              {inbox > 0 && (
                <Button variant="ghost" className="btn--on-dark" onClick={() => navigate('/thoughts')}>
                  Sort {inbox}
                </Button>
              )}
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
