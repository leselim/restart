import { useEffect, useMemo, useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link, navigate, useLocation } from '../lib/router';
import { Page } from '../components/Shell';
import { Button, CourseTile, EmptyState, Menu, Progress, StatusBadge, STATUS_LABEL, UnderstandingMeter, cx, useConfirm, useToast } from '../components/ui';
import { IconArchive, IconEdit, IconLearning, IconPlay, IconPlus, IconSearch, IconTrash, IconUnarchive } from '../components/icons';
import { CourseFormDialog, parseTopicLines, TINTS, type CourseFormValues } from '../components/forms/CourseForm';
import { addTopic, createCourse, deleteCourse, updateCourse } from '../lib/data/mutations';
import { courseProgress, sessionLink } from '../lib/logic/insights';
import { studyQueue } from '../lib/logic/schedule';
import type { Course, TopicStatus } from '../lib/types';

export function Learning() {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const { query } = useLocation();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | TopicStatus>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Course | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (query.get('new') === '1') {
      setCreating(true);
      navigate('/learning', { replace: true });
    }
  }, [query]);

  const courses = db.courses.filter((c) => c.archived === showArchived).sort((a, b) => a.order - b.order);
  const archivedCount = db.courses.filter((c) => c.archived).length;
  const filtering = q.trim() !== '' || status !== 'all';

  const topicResults = useMemo(() => {
    if (!filtering) return [];
    const needle = q.trim().toLowerCase();
    return db.topics
      .filter((t) => (status === 'all' || t.status === status) && (!needle || [t.title, t.notes, t.position, t.explanation].some((x) => x.toLowerCase().includes(needle))))
      .filter((t) => db.courses.find((c) => c.id === t.courseId)?.archived === showArchived);
  }, [db, q, status, filtering, showArchived]);

  const nextTint = TINTS[db.courses.length % TINTS.length].value;

  const create = (v: CourseFormValues) => {
    let createdId = '';
    store.update((d) => {
      const { db: withCourse, course, module } = createCourse(d, v);
      createdId = course.id;
      return parseTopicLines(v.topics).reduce((acc, t) => addTopic(acc, course.id, { title: t.title, position: t.position, moduleId: module.id }).db, withCourse);
    });
    setCreating(false);
    toast.show(`Created ${v.title}`);
    navigate(`/learning/${createdId}`);
  };

  const remove = async (c: Course) => {
    const n = db.topics.filter((t) => t.courseId === c.id).length;
    const ok = await confirm({
      title: `Delete ${c.title}?`,
      body: `This permanently removes the course, its ${n} topic${n === 1 ? '' : 's'}, checkpoints, session history and planned sessions. Archive it instead if you might come back to it.`,
      confirmLabel: 'Delete course',
      danger: true,
    });
    if (!ok) return;
    store.update((d) => deleteCourse(d, c.id));
    toast.show(`Deleted ${c.title}`);
  };

  return (
    <Page
      title="My learning"
      lead="Courses, modules and topics — each keeps its own place, notes and progress."
      actions={
        <Button variant="primary" onClick={() => setCreating(true)}>
          <IconPlus aria-hidden="true" /> New course
        </Button>
      }
    >
      <div className="toolbar">
        <div className="input-group grow" style={{ maxWidth: 420 }}>
          <IconSearch aria-hidden="true" />
          <input className="input" type="search" placeholder="Search topics, notes and positions" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search topics" />
        </div>
        <label className="sr-only" htmlFor="lf-status">Filter by status</label>
        <select id="lf-status" className="select select--pill" value={status} onChange={(e) => setStatus(e.target.value as 'all' | TopicStatus)}>
          <option value="all">All statuses</option>
          {(Object.keys(STATUS_LABEL) as TopicStatus[]).map((s) => (
            <option key={s} value={s}>{STATUS_LABEL[s]}</option>
          ))}
        </select>
        {(archivedCount > 0 || showArchived) && (
          <button type="button" className="chip" aria-pressed={showArchived} onClick={() => setShowArchived((s) => !s)}>
            <IconArchive aria-hidden="true" /> Archived ({archivedCount})
          </button>
        )}
      </div>

      {filtering ? (
        <section className="section" aria-label="Matching topics">
          <p className="small muted" role="status">{topicResults.length} topic{topicResults.length === 1 ? '' : 's'} found</p>
          {topicResults.length > 0 && (
            <ul className="list list--boxed mt-3">
              {topicResults.map((t) => {
                const c = db.courses.find((x) => x.id === t.courseId);
                return (
                  <li key={t.id} className="list-item">
                    <CourseTile course={c} size="sm" dark />
                    <Link to={`/learning/${t.courseId}/topics/${t.id}`} className="grow">
                      <span className="strong truncate" style={{ display: 'block' }}>{t.title}</span>
                      <span className="xs muted">{c?.title}{t.position ? ` · at ${t.position}` : ''}</span>
                    </Link>
                    <span className="hide-sm"><UnderstandingMeter value={t.understanding} /></span>
                    <StatusBadge status={t.status} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : courses.length === 0 ? (
        <div className="section">
          <EmptyState
            icon={<IconLearning />}
            title={showArchived ? 'No archived courses' : 'Start with one course'}
            action={!showArchived && <Button variant="primary" onClick={() => setCreating(true)}><IconPlus aria-hidden="true" /> New course</Button>}
          >
            {showArchived ? 'Courses you archive will wait here, with all their progress intact.' : 'Add the course or subject you’re working through. You can paste a list of topics in one go.'}
          </EmptyState>
        </div>
      ) : (
        <div className="course-grid section">
          {courses.map((c) => {
            const p = courseProgress(db, c);
            const next = studyQueue(db, c.id)[0];
            return (
              <article key={c.id} className={cx('card card--tint course-panel', `tint-${c.tint}`)}>
                <div className="row gap-3" style={{ alignItems: 'flex-start' }}>
                  <CourseTile course={c} size="lg" />
                  <div className="grow">
                    <h2 className="course-panel__title">
                      <Link to={`/learning/${c.id}`} className="stretched">{c.title}</Link>
                    </h2>
                    {c.description && <p className="small course-panel__desc clamp-2">{c.description}</p>}
                  </div>
                  <div className="raise">
                    <Menu
                      label={`${c.title} options`}
                      tone="on-tint"
                      items={[
                        { label: 'Edit details', icon: <IconEdit />, onSelect: () => setEditing(c) },
                        c.archived
                          ? { label: 'Restore course', icon: <IconUnarchive />, onSelect: () => store.update((d) => updateCourse(d, c.id, { archived: false })) }
                          : {
                              label: 'Archive',
                              icon: <IconArchive />,
                              onSelect: () => {
                                store.update((d) => updateCourse(d, c.id, { archived: true }));
                                toast.show(`Archived ${c.title}`, { action: { label: 'Undo', run: () => store.update((d) => updateCourse(d, c.id, { archived: false })) } });
                              },
                            },
                        { label: 'Delete…', icon: <IconTrash />, danger: true, separatorBefore: true, onSelect: () => remove(c) },
                      ]}
                    />
                  </div>
                </div>
                <div className="course-panel__stats">
                  <div className="row between small">
                    <span className="strong num">{p.completed} of {p.total} topics done</span>
                    <span className="num">{Math.round(p.ratio * 100)}%</span>
                  </div>
                  <Progress value={p.ratio} label={`${c.title} progress`} tone="on-tint" />
                  <p className="xs course-panel__counts">
                    {p.inProgress} in progress · {p.needsReview} to review · {p.notStarted} not started
                  </p>
                </div>
                {next && !c.archived && (
                  <div className="course-panel__next raise">
                    <span className="xs">Next: <strong>{next.title}</strong>{next.position ? ` · ${next.position}` : ''}</span>
                    <Link to={sessionLink(next.id)} className="btn btn--sm btn--primary" aria-label={`Study ${next.title}`}>
                      <IconPlay aria-hidden="true" /> Study
                    </Link>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <CourseFormDialog open={creating} onClose={() => setCreating(false)} onSubmit={create} suggestedTint={nextTint} />
      <CourseFormDialog
        open={!!editing}
        initial={editing ?? undefined}
        onClose={() => setEditing(null)}
        onSubmit={(v) => {
          if (!editing) return;
          store.update((d) => updateCourse(d, editing.id, { title: v.title, code: v.code || editing.code, description: v.description, tint: v.tint }));
          setEditing(null);
          toast.show('Course updated');
        }}
      />
    </Page>
  );
}
