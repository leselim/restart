import { useState } from 'react';
import { useDb } from '../lib/store';
import { Link, navigate, useLocation } from '../lib/router';
import { Page } from '../components/Shell';
import { CheckpointCard } from '../components/CheckpointCard';
import { CourseTile, EmptyState, cx } from '../components/ui';
import { IconCheckpoint, IconQuestion } from '../components/icons';
import { latestCheckpoint, outstandingQuestions, sessionLink } from '../lib/logic/insights';
import { studyQueue } from '../lib/logic/schedule';
import { formatRelativeDay, toLocalDate } from '../lib/dates';

export function Checkpoints() {
  const db = useDb();
  const { query } = useLocation();
  const topicFilter = query.get('topic') ?? '';
  const [courseFilter, setCourseFilter] = useState('');
  const [showResolved, setShowResolved] = useState(false);
  const courses = db.courses.filter((c) => !c.archived).sort((a, b) => a.order - b.order);
  const filterTopic = db.topics.find((t) => t.id === topicFilter);

  const history = db.checkpoints
    .filter((c) => (showResolved || !c.resolved) && (!courseFilter || c.courseId === courseFilter) && (!topicFilter || c.topicId === topicFilter))
    .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
  const questions = outstandingQuestions(db).slice(0, 6);

  return (
    <Page title="Where I left off" lead="Every course keeps its own place. Pick any of them up exactly where you stopped.">
      <section aria-labelledby="cp-current">
        <div className="section__head">
          <h2 id="cp-current">Current place in each course</h2>
        </div>
        {courses.length === 0 ? (
          <EmptyState icon={<IconCheckpoint />} title="No courses yet">Add a course to start keeping your place.</EmptyState>
        ) : (
          <div className="place-grid">
            {courses.map((c) => {
              const cp = latestCheckpoint(db, { courseId: c.id });
              const topic = cp ? db.topics.find((t) => t.id === cp.topicId) : studyQueue(db, c.id)[0];
              return (
                <article key={c.id} className={cx('card card--tint place-card', `tint-${c.tint}`)}>
                  <div className="row gap-3">
                    <CourseTile course={c} />
                    <div className="grow">
                      <p className="xs strong">{c.title}</p>
                      <h3 className="truncate">{topic?.title ?? 'All topics complete'}</h3>
                    </div>
                  </div>
                  {cp ? (
                    <div className="place-card__body">
                      <p className="small"><span className="place-card__label">Resume at</span> {cp.position || '—'}</p>
                      {cp.nextAction && <p className="small clamp-2"><span className="place-card__label">Next</span> {cp.nextAction}</p>}
                      <p className="xs place-card__when">{formatRelativeDay(toLocalDate(new Date(cp.sessionDate)))}</p>
                    </div>
                  ) : (
                    <p className="small place-card__body">{topic ? 'No checkpoint yet — this is next in course order.' : 'Nothing left to study here.'}</p>
                  )}
                  {topic && (
                    <Link to={sessionLink(topic.id)} className="btn btn--primary btn--sm place-card__cta">
                      {cp ? 'Resume' : 'Start'}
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
            <h2 id="cp-q">Open questions</h2>
            <span className="xs muted">From your checkpoints</span>
          </div>
          <ul className="list list--boxed">
            {questions.map((q) => {
              const t = db.topics.find((x) => x.id === q.topicId);
              return (
                <li key={q.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                  <span className="tile tile--sm" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }} aria-hidden="true"><IconQuestion size={15} /></span>
                  <div className="grow">
                    <p className="small strong">{q.confusing}</p>
                    <p className="xs muted">{t?.title} · {formatRelativeDay(toLocalDate(new Date(q.sessionDate)))}</p>
                  </div>
                  {t && <Link to={sessionLink(t.id, { task: 'Review' })} className="btn btn--ghost btn--sm">Review</Link>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="section" aria-labelledby="cp-hist">
        <div className="section__head wrap">
          <h2 id="cp-hist">{filterTopic ? `History · ${filterTopic.title}` : 'History'}</h2>
          {filterTopic ? (
            <button type="button" className="chip" onClick={() => navigate('/checkpoints')}>Show all topics</button>
          ) : (
            <>
              <label className="sr-only" htmlFor="cp-course">Filter by course</label>
              <select id="cp-course" className="select select--pill" value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)}>
                <option value="">All courses</option>
                {db.courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </>
          )}
          <button type="button" className="chip" aria-pressed={showResolved} onClick={() => setShowResolved((s) => !s)}>Include resolved</button>
        </div>
        {history.length === 0 ? (
          <EmptyState icon={<IconCheckpoint />} title="No checkpoints to show">Checkpoints appear here each time you end a session.</EmptyState>
        ) : (
          <div className="stack gap-3">
            {history.map((c, i) => {
              const t = db.topics.find((x) => x.id === c.topicId);
              const co = db.courses.find((x) => x.id === c.courseId);
              const isLatestForTopic = history.findIndex((h) => h.topicId === c.topicId && !h.resolved) === i;
              return <CheckpointCard key={c.id} cp={c} topicTitle={t?.title} courseTitle={co?.title} latest={isLatestForTopic && !c.resolved} />;
            })}
          </div>
        )}
      </section>
    </Page>
  );
}
