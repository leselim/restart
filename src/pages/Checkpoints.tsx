import { useState } from 'react';
import { useDb } from '../lib/store';
import { Link, navigate, useLocation } from '../lib/router';
import { Page } from '../components/Shell';
import { CheckpointCard } from '../components/CheckpointCard';
import { PlaceDialog } from '../components/forms/PlaceDialog';
import { Button, WorkspaceTile, EmptyState, cx } from '../components/ui';
import { IconCheckpoint, IconPlus, IconQuestion } from '../components/icons';
import { latestCheckpoint, outstandingQuestions, placeTitle, resumeLink, workspaceSummary } from '../lib/logic/insights';
import { placeKey } from '../lib/data/mutations';
import { formatRelativeDay, toLocalDate } from '../lib/dates';

export function Checkpoints() {
  const db = useDb();
  const { query } = useLocation();
  const topicFilter = query.get('topic') ?? '';
  const [workspaceFilter, setWorkspaceFilter] = useState('');
  const [showResolved, setShowResolved] = useState(false);
  const [placeOpen, setPlaceOpen] = useState(false);
  const workspaces = db.workspaces.filter((c) => !c.archived).sort((a, b) => a.order - b.order);
  const filterTopic = db.topics.find((t) => t.id === topicFilter);

  const history = db.checkpoints
    .filter((c) => (showResolved || !c.resolved) && (!workspaceFilter || c.workspaceId === workspaceFilter) && (!topicFilter || c.topicId === topicFilter))
    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
  const questions = outstandingQuestions(db).slice(0, 6);
  const latestKeys = new Set<string>();

  return (
    <Page
      title="Saved places"
      lead="Every workspace keeps its own place. Pick any of them up where you stopped."
      actions={<Button variant="primary" onClick={() => setPlaceOpen(true)}><IconPlus aria-hidden="true" /> Save your place</Button>}
    >
      <section aria-labelledby="cp-current">
        <div className="section__head">
          <h2 id="cp-current">Where you left off in each workspace</h2>
        </div>
        {workspaces.length === 0 ? (
          <EmptyState icon={<IconCheckpoint />} title="No workspaces yet">Make a workspace, or save your place without one.</EmptyState>
        ) : (
          <div className="place-grid">
            {workspaces.map((c) => {
              const cp = latestCheckpoint(db, { workspaceId: c.id });
              const sm = workspaceSummary(db, c);
              return (
                <article key={c.id} className={cx('card card--tint place-card', `tint-${c.tint}`)}>
                  <div className="row gap-3">
                    <WorkspaceTile workspace={c} />
                    <div className="grow">
                      <p className="xs strong">{c.title}</p>
                      <h3 className="truncate">{cp ? placeTitle(db, cp) : sm.next?.title ?? 'All done'}</h3>
                    </div>
                  </div>
                  {cp ? (
                    <div className="place-card__body">
                      {cp.position && <p className="small"><span className="place-card__label">Stopped</span> {cp.position}</p>}
                      {cp.unresolved && <p className="small clamp-2"><span className="place-card__label">Unresolved</span> {cp.unresolved}</p>}
                      {cp.nextAction && <p className="small clamp-2"><span className="place-card__label">Next</span> {cp.nextAction}</p>}
                      <p className="xs place-card__when">{formatRelativeDay(toLocalDate(new Date(cp.sessionDate)))}</p>
                    </div>
                  ) : (
                    <p className="small place-card__body">{sm.next ? 'Nothing saved yet. This is next in line.' : 'Nothing left to do here.'}</p>
                  )}
                  {(cp || sm.next) && (
                    <Link to={cp ? resumeLink(cp) : sm.next!.to} className="btn btn--primary btn--sm place-card__cta">
                      {cp ? 'Pick up' : 'Start'}
                    </Link>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {questions.length > 0 && (
        <section className="section" aria-labelledby="cp-q">
          <div className="section__head">
            <h2 id="cp-q">Still unresolved</h2>
            <span className="xs muted">From your saved places</span>
          </div>
          <ul className="list list--boxed">
            {questions.map((q) => (
              <li key={q.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                <span className="tile tile--sm" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }} aria-hidden="true"><IconQuestion size={15} /></span>
                <div className="grow">
                  <p className="small strong">{q.unresolved}</p>
                  <p className="xs muted inline-meta"><span>{placeTitle(db, q)}</span><span>{formatRelativeDay(toLocalDate(new Date(q.sessionDate)))}</span></p>
                </div>
                <Link to={resumeLink(q)} className="btn btn--ghost btn--sm">Pick up</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="section" aria-labelledby="cp-hist">
        <div className="section__head wrap">
          <h2 id="cp-hist">{filterTopic ? `History: ${filterTopic.title}` : 'History'}</h2>
          {filterTopic ? (
            <button type="button" className="chip" onClick={() => navigate('/checkpoints')}>Show everything</button>
          ) : (
            <>
              <label className="sr-only" htmlFor="cp-workspace">Filter by workspace</label>
              <select id="cp-workspace" className="select select--pill" value={workspaceFilter} onChange={(e) => setWorkspaceFilter(e.target.value)}>
                <option value="">All workspaces</option>
                {db.workspaces.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </>
          )}
          <button type="button" className="chip" aria-pressed={showResolved} onClick={() => setShowResolved((s) => !s)}>Include resolved</button>
        </div>
        {history.length === 0 ? (
          <EmptyState icon={<IconCheckpoint />} title="Nothing saved yet" action={<Button variant="outline" onClick={() => setPlaceOpen(true)}>Save your place</Button>}>
            Saved places appear here each time you end a focus session, or whenever you save one yourself.
          </EmptyState>
        ) : (
          <div className="stack gap-3">
            {history.map((c) => {
              const co = db.workspaces.find((x) => x.id === c.workspaceId);
              const key = placeKey(c);
              const isLatest = !c.resolved && !latestKeys.has(key);
              if (!c.resolved) latestKeys.add(key);
              return <CheckpointCard key={c.id} cp={c} topicTitle={placeTitle(db, c)} workspaceTitle={c.topicId || c.taskId ? co?.title : undefined} latest={isLatest} />;
            })}
          </div>
        )}
      </section>
      <PlaceDialog open={placeOpen} onClose={() => setPlaceOpen(false)} />
    </Page>
  );
}
