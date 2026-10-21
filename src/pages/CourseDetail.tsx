import { useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link, navigate } from '../lib/router';
import { Page } from '../components/Shell';
import { Button, CourseTile, EmptyState, IconButton, IMPORTANCE_LABEL, Menu, Progress, StatusBadge, UnderstandingMeter, cx, useConfirm, useToast } from '../components/ui';
import {
  IconArchive,
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconEdit,
  IconLayers,
  IconLock,
  IconPlay,
  IconPlus,
  IconResumeAt,
  IconTrash,
  IconUnarchive,
} from '../components/icons';
import { CourseFormDialog } from '../components/forms/CourseForm';
import { TopicFormDialog, type TopicFormValues } from '../components/forms/TopicForm';
import { PromptDialog } from '../components/PromptDialog';
import {
  addDeadline,
  addModule,
  addTopic,
  deleteCourse,
  deleteDeadline,
  deleteModule,
  deleteTopic,
  moveModule,
  moveTopic,
  renameModule,
  updateCourse,
  updateDeadline,
  updateTopic,
} from '../lib/data/mutations';
import { courseProgress, latestCheckpoint, sessionLink } from '../lib/logic/insights';
import { prerequisitesMet, studyQueue } from '../lib/logic/schedule';
import { formatDue, formatMinutes, formatRelativeDay, toLocalDate, today } from '../lib/dates';
import type { Importance, Module, Topic } from '../lib/types';
import { NotFound } from './NotFound';

export function CourseDetail({ courseId }: { courseId: string }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const course = db.courses.find((c) => c.id === courseId);
  const [editCourse, setEditCourse] = useState(false);
  const [topicDialog, setTopicDialog] = useState<{ moduleId?: string; topic?: Topic } | null>(null);
  const [moduleDialog, setModuleDialog] = useState<{ module?: Module } | null>(null);
  const [dl, setDl] = useState({ title: '', dueDate: '', importance: 'medium' as Importance });
  const [dlError, setDlError] = useState('');

  if (!course) return <NotFound what="course" />;

  const modules = db.modules.filter((m) => m.courseId === course.id).sort((a, b) => a.order - b.order);
  const topicsOf = (m: Module) => db.topics.filter((t) => t.moduleId === m.id).sort((a, b) => a.order - b.order);
  const p = courseProgress(db, course);
  const next = studyQueue(db, course.id)[0];
  const cp = latestCheckpoint(db, { courseId: course.id });
  const cpTopic = cp ? db.topics.find((t) => t.id === cp.topicId) : undefined;
  const deadlines = db.deadlines.filter((d) => d.courseId === course.id).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const allTopics = modules.flatMap(topicsOf);

  const saveTopic = (v: TopicFormValues) => {
    if (topicDialog?.topic) {
      store.update((d) => updateTopic(d, topicDialog.topic!.id, { title: v.title, moduleId: v.moduleId, position: v.position, estimateMinutes: v.estimateMinutes, status: v.status }));
      toast.show('Topic saved');
    } else {
      store.update((d) => addTopic(d, course.id, { title: v.title, moduleId: v.moduleId, position: v.position, estimateMinutes: v.estimateMinutes, status: v.status }).db);
      toast.show(`Added “${v.title}”`);
    }
    setTopicDialog(null);
  };

  const removeTopic = async (t: Topic) => {
    const ok = await confirm({ title: `Delete “${t.title}”?`, body: 'Its notes, checkpoints and session history will be removed. Planned sessions stay on your calendar without a topic.', confirmLabel: 'Delete topic', danger: true });
    if (ok) {
      store.update((d) => deleteTopic(d, t.id));
      toast.show('Topic deleted');
    }
  };

  const removeModule = async (m: Module) => {
    if (modules.length <= 1) {
      toast.show('A course needs at least one module. Rename it instead.', { tone: 'error' });
      return;
    }
    const n = topicsOf(m).length;
    const ok = await confirm({ title: `Delete module “${m.title}”?`, body: n ? `Its ${n} topic${n === 1 ? '' : 's'} will move to “${modules.find((x) => x.id !== m.id)?.title}”. Nothing is lost.` : 'This module is empty.', confirmLabel: 'Delete module', danger: true });
    if (ok) store.update((d) => deleteModule(d, m.id));
  };

  const removeCourse = async () => {
    const ok = await confirm({ title: `Delete ${course.title}?`, body: 'This permanently removes the course, its topics, checkpoints and history. Archive it instead to keep everything.', confirmLabel: 'Delete course', danger: true });
    if (!ok) return;
    store.update((d) => deleteCourse(d, course.id));
    toast.show(`Deleted ${course.title}`);
    navigate('/learning');
  };

  const submitDeadline = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dl.title.trim()) return setDlError('Give the deadline a name');
    if (!dl.dueDate) return setDlError('Choose a date');
    store.update((d) => addDeadline(d, { title: dl.title, dueDate: dl.dueDate, importance: dl.importance, courseId: course.id }));
    setDl({ title: '', dueDate: '', importance: 'medium' });
    setDlError('');
    toast.show('Deadline added');
  };

  return (
    <Page
      title={course.title}
      breadcrumbs={[{ label: 'My learning', to: '/learning' }, { label: course.title }]}
      lead={course.description || undefined}
      actions={
        <>
          {course.archived && <span className="badge badge--outline"><IconArchive aria-hidden="true" /> Archived</span>}
          <Menu
            label="Course options"
            items={[
              { label: 'Edit details', icon: <IconEdit />, onSelect: () => setEditCourse(true) },
              { label: 'Add module', icon: <IconLayers />, onSelect: () => setModuleDialog({}) },
              course.archived
                ? { label: 'Restore course', icon: <IconUnarchive />, onSelect: () => store.update((d) => updateCourse(d, course.id, { archived: false })) }
                : { label: 'Archive course', icon: <IconArchive />, onSelect: () => { store.update((d) => updateCourse(d, course.id, { archived: true })); toast.show('Course archived'); } },
              { label: 'Delete course…', icon: <IconTrash />, danger: true, separatorBefore: true, onSelect: removeCourse },
            ]}
          />
          <Button variant="outline" onClick={() => setTopicDialog({})}>
            <IconPlus aria-hidden="true" /> Add topic
          </Button>
        </>
      }
    >
      <div className="course-summary">
        <div className={cx('card card--tint course-summary__progress', `tint-${course.tint}`)}>
          <div className="row gap-3">
            <CourseTile course={course} size="lg" />
            <div className="grow">
              <div className="stat__value num">{p.completed}/{p.total}</div>
              <div className="small">topics completed</div>
            </div>
          </div>
          <Progress value={p.ratio} label="Course progress" tone="on-tint" />
          <p className="xs">{p.inProgress} in progress · {p.needsReview} need review · {p.notStarted} not started</p>
        </div>

        <div className="card course-summary__resume">
          <p className="xs muted strong">Where you left off</p>
          {cp && cpTopic ? (
            <>
              <Link to={`/learning/${course.id}/topics/${cpTopic.id}`} className="strong">{cpTopic.title}</Link>
              <p className="small row gap-2"><IconResumeAt size={14} aria-hidden="true" /> {cp.position || 'No position recorded'}</p>
              {cp.nextAction && <p className="small muted clamp-2">Next: {cp.nextAction}</p>}
              <p className="xs muted">{formatRelativeDay(toLocalDate(new Date(cp.sessionDate)))} · {formatMinutes(cp.durationMinutes)}</p>
              <div className="mt-2">
                <Link to={sessionLink(cpTopic.id)} className="btn btn--primary btn--sm"><IconPlay aria-hidden="true" /> Continue</Link>
              </div>
            </>
          ) : next ? (
            <>
              <p className="strong">{next.title}</p>
              <p className="small muted">No checkpoint yet. This is the next topic in order.</p>
              <div className="mt-2">
                <Link to={sessionLink(next.id)} className="btn btn--primary btn--sm"><IconPlay aria-hidden="true" /> Start</Link>
              </div>
            </>
          ) : (
            <p className="small muted">{p.total ? 'Every topic is complete.' : 'Add a topic to begin.'}</p>
          )}
        </div>

        <div className="card course-summary__deadlines">
          <p className="xs muted strong">Deadlines</p>
          {deadlines.length === 0 && <p className="small muted">No deadlines for this course.</p>}
          <ul className="stack gap-2">
            {deadlines.map((d) => (
              <li key={d.id} className="row gap-2">
                <button type="button" className="tick" aria-pressed={d.done} aria-label={d.done ? `Mark “${d.title}” not done` : `Mark “${d.title}” done`} onClick={() => store.update((db2) => updateDeadline(db2, d.id, { done: !d.done }))}>
                  <IconCheck aria-hidden="true" />
                </button>
                <div className="grow">
                  <span className={cx('small strong', d.done && 'muted')} style={d.done ? { textDecoration: 'line-through' } : undefined}>{d.title}</span>
                  <span className={cx('xs', d.dueDate < today() && !d.done ? 'warn-text' : 'muted')} style={{ display: 'block' }}>
                    {formatDue(d.dueDate)} · {IMPORTANCE_LABEL[d.importance]} importance
                  </span>
                </div>
                <IconButton label={`Remove deadline ${d.title}`} size="sm" tone="plain" onClick={() => store.update((db2) => deleteDeadline(db2, d.id))}>
                  <IconTrash aria-hidden="true" />
                </IconButton>
              </li>
            ))}
          </ul>
          <form className="deadline-form" onSubmit={submitDeadline} noValidate>
            <label className="sr-only" htmlFor="dl-title">Deadline name</label>
            <input id="dl-title" className="input" placeholder="Add a deadline" value={dl.title} onChange={(e) => setDl({ ...dl, title: e.target.value })} />
            <label className="sr-only" htmlFor="dl-date">Due date</label>
            <input id="dl-date" className="input" type="date" value={dl.dueDate} onChange={(e) => setDl({ ...dl, dueDate: e.target.value })} />
            <label className="sr-only" htmlFor="dl-imp">Importance</label>
            <select id="dl-imp" className="select" value={dl.importance} onChange={(e) => setDl({ ...dl, importance: e.target.value as Importance })}>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <Button type="submit" size="sm" variant="outline">Add</Button>
            {dlError && <span className="field__error" role="alert">{dlError}</span>}
          </form>
        </div>
      </div>

      {modules.map((m, mi) => {
        const topics = topicsOf(m);
        return (
          <section key={m.id} className="section module" aria-labelledby={`mod-${m.id}`}>
            <div className="section__head">
              <h2 id={`mod-${m.id}`}>
                <span className="module__index num">{String(mi + 1).padStart(2, '0')}</span> {m.title}
              </h2>
              <span className="xs muted num hide-sm">{topics.filter((t) => t.status === 'completed').length}/{topics.length} done</span>
              <Button size="sm" variant="ghost" onClick={() => setTopicDialog({ moduleId: m.id })}>
                <IconPlus aria-hidden="true" /> Topic
              </Button>
              <Menu
                label={`Module ${m.title} options`}
                items={[
                  { label: 'Rename', icon: <IconEdit />, onSelect: () => setModuleDialog({ module: m }) },
                  { label: 'Move up', icon: <IconArrowUp />, disabled: mi === 0, onSelect: () => store.update((d) => moveModule(d, m.id, -1)) },
                  { label: 'Move down', icon: <IconArrowDown />, disabled: mi === modules.length - 1, onSelect: () => store.update((d) => moveModule(d, m.id, 1)) },
                  { label: 'Delete module…', icon: <IconTrash />, danger: true, separatorBefore: true, onSelect: () => removeModule(m) },
                ]}
              />
            </div>
            {topics.length === 0 ? (
              <EmptyState title="No topics in this module">Add topics to track what you have covered and what remains.</EmptyState>
            ) : (
              <ol className="topic-list">
                {topics.map((t, ti) => {
                  const blocked = t.status === 'not_started' && !prerequisitesMet(t, db.topics);
                  const globalIdx = allTopics.findIndex((x) => x.id === t.id);
                  return (
                    <li key={t.id} className={cx('topic-row', t.status === 'completed' && 'is-done')}>
                      <div className="topic-row__order" aria-label="Reorder">
                        <IconButton label={`Move ${t.title} up`} size="sm" tone="plain" disabled={globalIdx === 0} onClick={() => store.update((d) => moveTopic(d, t.id, -1))}>
                          <IconArrowUp aria-hidden="true" />
                        </IconButton>
                        <IconButton label={`Move ${t.title} down`} size="sm" tone="plain" disabled={globalIdx === allTopics.length - 1} onClick={() => store.update((d) => moveTopic(d, t.id, 1))}>
                          <IconArrowDown aria-hidden="true" />
                        </IconButton>
                      </div>
                      <span className="topic-row__num num" aria-hidden="true">{ti + 1}</span>
                      <div className="grow topic-row__main">
                        <Link to={`/learning/${course.id}/topics/${t.id}`} className="topic-row__title">{t.title}</Link>
                        <span className="xs muted topic-row__meta">
                          {t.position && <span><IconResumeAt size={12} aria-hidden="true" /> {t.position}</span>}
                          {blocked && (
                            <span className="row gap-1"><IconLock size={12} aria-hidden="true" /> After {t.prerequisiteIds.map((id) => db.topics.find((x) => x.id === id)?.title).filter(Boolean).join(', ')}</span>
                          )}
                          <span className="num">{formatMinutes(t.estimateMinutes)}</span>
                        </span>
                      </div>
                      <span className="hide-md"><UnderstandingMeter value={t.understanding} /></span>
                      <StatusBadge status={t.status} />
                      <div className="row gap-1">
                        {t.status !== 'completed' && !course.archived && (
                          <Link to={sessionLink(t.id)} className="icon-btn icon-btn--sm" aria-label={`Study ${t.title}`} title="Study">
                            <IconPlay aria-hidden="true" />
                          </Link>
                        )}
                        <Menu
                          label={`${t.title} options`}
                          items={[
                            { label: 'Edit', icon: <IconEdit />, onSelect: () => setTopicDialog({ topic: t }) },
                            { label: 'Delete…', icon: <IconTrash />, danger: true, separatorBefore: true, onSelect: () => removeTopic(t) },
                          ]}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        );
      })}

      <div className="section">
        <Button variant="ghost" onClick={() => setModuleDialog({})}>
          <IconLayers aria-hidden="true" /> Add a module
        </Button>
      </div>

      <CourseFormDialog
        open={editCourse}
        initial={course}
        onClose={() => setEditCourse(false)}
        onSubmit={(v) => {
          store.update((d) => updateCourse(d, course.id, { title: v.title, code: v.code || course.code, description: v.description, tint: v.tint }));
          setEditCourse(false);
          toast.show('Course updated');
        }}
      />
      <TopicFormDialog
        open={!!topicDialog}
        onClose={() => setTopicDialog(null)}
        onSubmit={saveTopic}
        modules={modules}
        defaultModuleId={topicDialog?.moduleId}
        initial={topicDialog?.topic}
        defaultMinutes={db.preferences.sessionMinutes}
      />
      <PromptDialog
        open={!!moduleDialog}
        onClose={() => setModuleDialog(null)}
        title={moduleDialog?.module ? 'Rename module' : 'Add a module'}
        label="Module name"
        initial={moduleDialog?.module?.title ?? ''}
        submitLabel={moduleDialog?.module ? 'Rename' : 'Add module'}
        placeholder="e.g. Week 3: Networking"
        onSubmit={(v) => {
          if (moduleDialog?.module) store.update((d) => renameModule(d, moduleDialog.module!.id, v));
          else store.update((d) => addModule(d, course.id, v).db);
          setModuleDialog(null);
        }}
      />
    </Page>
  );
}
