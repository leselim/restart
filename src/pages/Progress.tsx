import { useEffect, useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link } from '../lib/router';
import { Page } from '../components/Shell';
import { Button, WorkspaceTile, EmptyState, Field, IconButton, Progress as ProgressBar, StatusBadge, cx, useToast } from '../components/ui';
import { IconChevronLeft, IconChevronRight, IconInfo, IconQuestion } from '../components/icons';
import { workspaceProgress, workspaceSummary, outstandingQuestions, sessionLink, weekSummary, weeklyOutcomes } from '../lib/logic/insights';
import { addDays, formatDay, formatMinutes, parseLocalDate, startOfWeek, today } from '../lib/dates';
import { saveReflection } from '../lib/data/mutations';

export function Progress() {
  const db = useDb();
  const thisWeek = startOfWeek(today(), db.preferences.weekStartsOn);
  const [week, setWeek] = useState(thisWeek);
  const s = weekSummary(db, week);
  const o = weeklyOutcomes(db, week);
  const workspaces = db.workspaces.filter((c) => !c.archived);
  const review = db.topics.filter((t) => t.status === 'needs_review' && !db.workspaces.find((c) => c.id === t.workspaceId)?.archived);
  const learning = workspaces.filter((c) => c.kind === 'learning');
  const questions = outstandingQuestions(db);
  const maxDay = Math.max(60, ...s.days.map((d) => Math.max(d.minutes, d.plannedMinutes)));

  return (
    <Page title="Progress" lead="What actually moved forward, and what is still waiting on you.">
      <div className="planner-bar">
        <div className="row gap-2">
          <IconButton label="Previous week" onClick={() => setWeek((w) => addDays(w, -7))}><IconChevronLeft aria-hidden="true" /></IconButton>
          <IconButton label="Next week" onClick={() => setWeek((w) => addDays(w, 7))} disabled={week >= thisWeek}><IconChevronRight aria-hidden="true" /></IconButton>
          <h2 className="planner-bar__title" aria-live="polite">{week === thisWeek ? 'This week' : `Week of ${formatDay(week, { withWeekday: false })}`}</h2>
          {week !== thisWeek && <Button size="sm" variant="outline" onClick={() => setWeek(thisWeek)}>This week</Button>}
        </div>
      </div>

      <section aria-labelledby="pg-out" className="section">
        <div className="section__head">
          <h2 id="pg-out">What moved forward</h2>
          <span className="xs muted">Outcomes, not hours</span>
        </div>
        <div className="stat-row">
          <div className="card card--tint tint-mint stat"><span className="stat__value num">{o.commitmentsCompleted}</span><span className="stat__label">commitments completed</span></div>
          <div className="card card--tint tint-lavender stat"><span className="stat__value num">{o.decisionsResolved}</span><span className="stat__label">decisions made</span></div>
          <div className="card card--tint tint-sky stat"><span className="stat__value num">{o.workResumed}</span><span className="stat__label">interrupted pieces of work picked up again</span></div>
          <div className="card card--tint tint-butter stat"><span className="stat__value num">{o.ideasExplored}</span><span className="stat__label">ideas explored</span></div>
        </div>
        <p className="small muted mt-3">
          {o.thoughtsSorted} thought{o.thoughtsSorted === 1 ? '' : 's'} sorted into an outcome
          {o.plansRecovered > 0 ? `, and ${o.plansRecovered} plan${o.plansRecovered === 1 ? '' : 's'} recovered after a slip` : ''}.
          A commitment is a task with a date, or one you chose as a priority.
        </p>
        {week === thisWeek && (o.waiting.toSort > 0 || o.waiting.decisionsOpen > 0) && (
          <p className="small mt-2">
            Waiting on you: {o.waiting.toSort} thought{o.waiting.toSort === 1 ? '' : 's'} to sort
            {o.waiting.toSort > 0 && o.waiting.oldestDays >= 3 ? `, the oldest ${o.waiting.oldestDays} days` : ''}
            {o.waiting.decisionsOpen > 0 ? `, ${o.waiting.decisionsOpen} open decision${o.waiting.decisionsOpen === 1 ? '' : 's'}` : ''}.{' '}
            <Link to="/thoughts?sort=1" className="link-btn">Sort now</Link>
          </p>
        )}
      </section>

      <section aria-labelledby="pg-act" className="section">
        <div className="section__head">
          <h2 id="pg-act">Time and effort</h2>
          <span className="xs muted">Context, not a score</span>
        </div>
        <p className="small">{formatMinutes(s.minutes)} focused across {s.sessions} session{s.sessions === 1 ? '' : 's'}. {s.plannedCompleted} of {s.planned} planned sessions completed.</p>

        <div className="card mt-3">
          <div className="row between wrap gap-2">
            <h3>Planned vs focused, by day</h3>
            <div className="legend xs">
              <span><i className="legend__swatch legend__swatch--plan" /> Planned</span>
              <span><i className="legend__swatch legend__swatch--done" /> Focused</span>
            </div>
          </div>
          <div className="bars mt-4" role="img" aria-label={`Minutes planned and focused each day: ${s.days.map((d) => `${parseLocalDate(d.date).toLocaleDateString('en-GB', { weekday: 'long' })} ${d.plannedMinutes} planned, ${d.minutes} focused`).join('; ')}`}>
            {s.days.map((d) => (
              <div key={d.date} className={cx('bars__col', d.date === today() && 'is-today')}>
                <div className="bars__track">
                  <span className="bars__plan" style={{ height: `${(d.plannedMinutes / maxDay) * 100}%` }} />
                  <span className="bars__done" style={{ height: `${(d.minutes / maxDay) * 100}%` }} />
                </div>
                <span className="bars__val num">{d.minutes ? formatMinutes(d.minutes) : '–'}</span>
                <span className="bars__day">{parseLocalDate(d.date).toLocaleDateString('en-GB', { weekday: 'short' })}</span>
              </div>
            ))}
          </div>
          {s.plannedMissed > 0 && <p className="xs muted mt-3">{s.plannedMissed} planned session{s.plannedMissed === 1 ? '' : 's'} didn’t happen this week. That’s information, not a verdict. <Link to="/catch-up" className="link-btn">Re-plan</Link></p>}
        </div>
      </section>

      <section aria-labelledby="pg-und" className="section">
        <div className="section__head">
          <h2 id="pg-und">Workspaces</h2>
          <span className="xs muted">Where each one stands</span>
        </div>
        {learning.length > 0 && (
          <div className="notice mt-1" style={{ marginBottom: 16 }}>
            <IconInfo aria-hidden="true" />
            <div className="notice__body">For workspaces where you are learning something, a finished session doesn’t mean a topic is understood. Those ratings come only from what you record in saved places and topic pages.</div>
          </div>
        )}
        {workspaces.length === 0 ? (
          <EmptyState title="No workspaces yet">Add a workspace to see where each one stands.</EmptyState>
        ) : (
          <div className="stack gap-3">
            {workspaces.map((c) => {
              if (c.kind !== 'learning') {
                const sm = workspaceSummary(db, c);
                return (
                  <div key={c.id} className="card understanding-row">
                    <div className="row gap-3" style={{ minWidth: 0 }}>
                      <WorkspaceTile workspace={c} />
                      <div className="grow">
                        <Link to={`/workspaces/${c.id}`} className="strong small">{c.title}</Link>
                        <p className="xs muted num inline-meta"><span>{sm.done}/{sm.total} tasks done</span><span>{sm.open} open</span></p>
                      </div>
                    </div>
                    <div className="understanding-row__bar">
                      <ProgressBar value={sm.ratio} label={`${c.title} progress`} />
                      {sm.next && <p className="xs muted mt-2 truncate">Next: {sm.next.title}</p>}
                    </div>
                  </div>
                );
              }
              const p = workspaceProgress(db, c);
              const u = p.understanding;
              const total = Math.max(1, p.total);
              return (
                <div key={c.id} className="card understanding-row">
                  <div className="row gap-3" style={{ minWidth: 0 }}>
                    <WorkspaceTile workspace={c} />
                    <div className="grow">
                      <Link to={`/workspaces/${c.id}`} className="strong small">{c.title}</Link>
                      <p className="xs muted num inline-meta"><span>{p.completed}/{p.total} topics complete</span><span>{p.needsReview} to review</span></p>
                    </div>
                  </div>
                  <div className="understanding-row__bar">
                    <div className="stacked-bar" aria-hidden="true">
                      <span style={{ width: `${(u.solid / total) * 100}%`, background: 'var(--good)' }} />
                      <span style={{ width: `${(u.partial / total) * 100}%`, background: 'var(--sky-line)' }} />
                      <span style={{ width: `${(u.shaky / total) * 100}%`, background: '#e2a35a' }} />
                    </div>
                    <p className="legend xs mt-2">
                      <span><i className="legend__swatch" style={{ background: 'var(--good)' }} /> Solid {u.solid}</span>
                      <span><i className="legend__swatch" style={{ background: 'var(--sky-line)' }} /> Partly clear {u.partial}</span>
                      <span><i className="legend__swatch" style={{ background: '#e2a35a' }} /> Shaky {u.shaky}</span>
                      <span><i className="legend__swatch" style={{ background: 'var(--surface-3)' }} /> Not rated {u.unrated}</span>
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {(review.length > 0 || questions.length > 0) && (
          <div className={cx('mt-4', review.length > 0 && questions.length > 0 ? 'two-col' : undefined)}>
            {review.length > 0 && (
              <div className="card">
                <h3>Needs review <span className="muted num">({review.length})</span></h3>
                <ul className="stack gap-2 mt-3">
                  {review.map((t) => (
                    <li key={t.id} className="row gap-2">
                      <Link to={`/workspaces/${t.workspaceId}/topics/${t.id}`} className="grow small truncate">{t.title}</Link>
                      <StatusBadge status={t.status} />
                      <Link to={sessionLink(t.id, { task: 'Review' })} className="btn btn--ghost btn--sm">Review</Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="card">
              <h3>Still unresolved <span className="muted num">({questions.length})</span></h3>
              <ul className="stack gap-2 mt-3">
                {questions.length === 0 && <li className="small muted">Nothing unresolved.</li>}
                {questions.slice(0, 5).map((q) => (
                  <li key={q.id} className="row gap-2 small" style={{ alignItems: 'flex-start' }}>
                    <IconQuestion size={14} className="muted" style={{ marginTop: 3 }} aria-hidden="true" />
                    <span className="grow clamp-2">{q.unresolved}</span>
                  </li>
                ))}
              </ul>
              {questions.length > 5 && <Link to="/checkpoints" className="link-btn xs mt-2" style={{ display: 'inline-block' }}>See all</Link>}
            </div>
          </div>
        )}
      </section>

      <Reflection week={week} />
    </Page>
  );
}

function Reflection({ week }: { week: string }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const existing = db.reflections.find((r) => r.weekStart === week);
  const [v, setV] = useState({ wentWell: '', gotInTheWay: '', nextWeek: '' });
  useEffect(() => {
    setV({ wentWell: existing?.wentWell ?? '', gotInTheWay: existing?.gotInTheWay ?? '', nextWeek: existing?.nextWeek ?? '' });
  }, [week, existing?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = v.wentWell !== (existing?.wentWell ?? '') || v.gotInTheWay !== (existing?.gotInTheWay ?? '') || v.nextWeek !== (existing?.nextWeek ?? '');
  const empty = !v.wentWell.trim() && !v.gotInTheWay.trim() && !v.nextWeek.trim();
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    store.update((d) => saveReflection(d, week, v));
    toast.show('Reflection saved');
  };
  const past = db.reflections.filter((r) => r.weekStart !== week).sort((a, b) => b.weekStart.localeCompare(a.weekStart)).slice(0, 4);
  return (
    <section aria-labelledby="pg-ref" className="section">
      <div className="section__head">
        <h2 id="pg-ref">Weekly reflection</h2>
        {existing && <span className="xs muted">Last saved {formatDay(existing.updatedAt.slice(0, 10))}</span>}
      </div>
      <form className="card stack gap-4" onSubmit={save}>
        <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <Field label="What went well?" htmlFor="rf-1"><textarea id="rf-1" className="textarea" rows={3} value={v.wentWell} onChange={(e) => setV({ ...v, wentWell: e.target.value })} /></Field>
          <Field label="What got in the way?" htmlFor="rf-2"><textarea id="rf-2" className="textarea" rows={3} value={v.gotInTheWay} onChange={(e) => setV({ ...v, gotInTheWay: e.target.value })} /></Field>
          <Field label="One thing to try next week" htmlFor="rf-3"><textarea id="rf-3" className="textarea" rows={3} value={v.nextWeek} onChange={(e) => setV({ ...v, nextWeek: e.target.value })} /></Field>
        </div>
        <div className="row gap-2">
          <Button type="submit" variant="primary" disabled={!dirty || empty}>Save reflection</Button>
          {dirty && <span className="xs muted">Unsaved changes</span>}
        </div>
      </form>
      {past.length > 0 && (
        <div className="stack gap-3 mt-4">
          <h3 className="h-label">Earlier weeks</h3>
          {past.map((r) => (
            <div key={r.id} className="card card--flat small reflection-past">
              <p className="xs strong">Week of {formatDay(r.weekStart, { withWeekday: false })}</p>
              {r.wentWell && <p className="mt-2"><span className="muted">Went well:</span> {r.wentWell}</p>}
              {r.gotInTheWay && <p className="mt-1"><span className="muted">In the way:</span> {r.gotInTheWay}</p>}
              {r.nextWeek && <p className="mt-1"><span className="muted">Try next:</span> {r.nextWeek}</p>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
