import { useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link, navigate } from '../lib/router';
import { Page } from '../components/Shell';
import { CheckpointCard } from '../components/CheckpointCard';
import { PlaceDialog } from '../components/forms/PlaceDialog';
import { TaskDialog } from '../components/forms/TaskDialog';
import { Button, WorkspaceTile, EmptyState, IconButton, IMPORTANCE_LABEL, Menu, Progress, StatusBadge, UnderstandingMeter, cx, useConfirm, useToast } from '../components/ui';
import {
  IconArchive,
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconCheckpoint,
  IconEdit,
  IconHistory,
  IconLayers,
  IconLock,
  IconNotes,
  IconPlay,
  IconPlus,
  IconResumeAt,
  IconStar,
  IconTrash,
  IconUnarchive,
} from '../components/icons';
import { WorkspaceFormDialog } from '../components/forms/WorkspaceForm';
import { TopicFormDialog, type TopicFormValues } from '../components/forms/TopicForm';
import { PromptDialog } from '../components/PromptDialog';
import {
  addDeadline,
  addSection,
  addTask,
  addTopic,
  deleteWorkspace,
  deleteDeadline,
  deleteSection,
  deleteTask,
  deleteTopic,
  MAX_PRIORITIES,
  moveSection,
  moveTopic,
  prioritiesFor,
  renameSection,
  setPriority,
  updateWorkspace,
  updateDeadline,
  updateTask,
  updateTopic,
} from '../lib/data/mutations';
import { workspaceProgress, workspaceSummary, latestCheckpoint, sessionLink, focusLink, resumeLink, placeTitle, dueOrder } from '../lib/logic/insights';
import { prerequisitesMet } from '../lib/logic/schedule';
import { formatDue, formatMinutes, formatRelativeDay, toLocalDate, today } from '../lib/dates';
import type { Importance, Section, Task, Topic } from '../lib/types';
import { NotFound } from './NotFound';

export function WorkspaceDetail({ workspaceId }: { workspaceId: string }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const workspace = db.workspaces.find((c) => c.id === workspaceId);
  const [editWorkspace, setEditWorkspace] = useState(false);
  const [topicDialog, setTopicDialog] = useState<{ sectionId?: string; topic?: Topic } | null>(null);
  const [taskDialog, setTaskDialog] = useState<{ sectionId?: string; task?: Task } | null>(null);
  const [sectionDialog, setSectionDialog] = useState<{ section?: Section } | null>(null);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [quick, setQuick] = useState('');
  const [dl, setDl] = useState({ title: '', dueDate: '', importance: 'medium' as Importance });
  const [dlError, setDlError] = useState('');
  const [notes, setNotes] = useState<string | null>(null);

  if (!workspace) return <NotFound what="workspace" />;

  const learning = workspace.kind === 'learning';
  const sections = db.sections.filter((m) => m.workspaceId === workspace.id).sort((a, b) => a.order - b.order);
  const topicsOf = (m: Section) => db.topics.filter((t) => t.sectionId === m.id).sort((a, b) => a.order - b.order);
  const tasks = db.tasks.filter((t) => t.workspaceId === workspace.id && t.status !== 'archived');
  const tasksIn = (sectionId: string | null) => {
    const list = tasks.filter((t) => (t.sectionId ?? null) === sectionId);
    return [...dueOrder(list.filter((t) => t.status === 'open')), ...list.filter((t) => t.status === 'done')];
  };
  const sm = workspaceSummary(db, workspace);
  const p = workspaceProgress(db, workspace);
  const cp = latestCheckpoint(db, { workspaceId: workspace.id });
  const deadlines = db.deadlines.filter((d) => d.workspaceId === workspace.id).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const allTopics = sections.flatMap(topicsOf);
  const history = db.checkpoints.filter((c) => c.workspaceId === workspace.id).sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
  const sessions = db.sessions.filter((s) => s.workspaceId === workspace.id).sort((a, b) => b.endedAt.localeCompare(a.endedAt));
  const todayKey = today();
  const prioritiesFull = prioritiesFor(db, todayKey).length >= MAX_PRIORITIES;

  const saveTopic = (v: TopicFormValues) => {
    if (topicDialog?.topic) {
      store.update((d) => updateTopic(d, topicDialog.topic!.id, { title: v.title, sectionId: v.sectionId, position: v.position, estimateMinutes: v.estimateMinutes, status: v.status }));
      toast.show('Topic saved');
    } else {
      store.update((d) => addTopic(d, workspace.id, { title: v.title, sectionId: v.sectionId, position: v.position, estimateMinutes: v.estimateMinutes, status: v.status }).db);
      toast.show(`Added “${v.title}”`);
    }
    setTopicDialog(null);
  };

  const removeTopic = async (t: Topic) => {
    const ok = await confirm({ title: `Delete “${t.title}”?`, body: 'Its notes are removed. Saved places and focus history are kept without the topic. Planned sessions stay on your planner.', confirmLabel: 'Delete topic', danger: true });
    if (ok) {
      store.update((d) => deleteTopic(d, t.id));
      toast.show('Topic deleted');
    }
  };

  const removeSection = async (m: Section) => {
    const n = topicsOf(m).length;
    const tn = tasks.filter((t) => t.sectionId === m.id).length;
    const other = sections.find((x) => x.id !== m.id);
    if (n && !other) {
      toast.show('A workspace with topics needs at least one section. Rename it instead.', { tone: 'error' });
      return;
    }
    const parts = [n ? `its ${n} topic${n === 1 ? '' : 's'} move to “${other?.title}”` : '', tn ? `its ${tn} task${tn === 1 ? '' : 's'} stay in the workspace without a section` : ''].filter(Boolean);
    const ok = await confirm({ title: `Delete section “${m.title}”?`, body: parts.length ? `Nothing is lost: ${parts.join(' and ')}.` : 'This section is empty.', confirmLabel: 'Delete section', danger: true });
    if (ok) store.update((d) => deleteSection(d, m.id));
  };

  const removeWorkspace = async () => {
    const ok = await confirm({ title: `Delete ${workspace.title}?`, body: 'This permanently removes the workspace, its topics, saved places and focus history. Its tasks stay as tasks without a workspace. Archive it instead to keep everything.', confirmLabel: 'Delete workspace', danger: true });
    if (!ok) return;
    store.update((d) => deleteWorkspace(d, workspace.id));
    toast.show(`Deleted ${workspace.title}`);
    navigate('/workspaces');
  };

  const submitDeadline = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dl.title.trim()) return setDlError('Give the deadline a name');
    if (!dl.dueDate) return setDlError('Choose a date');
    store.update((d) => addDeadline(d, { title: dl.title, dueDate: dl.dueDate, importance: dl.importance, workspaceId: workspace.id }));
    setDl({ title: '', dueDate: '', importance: 'medium' });
    setDlError('');
    toast.show('Deadline added');
  };

  const quickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const title = quick.trim();
    if (!title) return;
    store.update((d) => addTask(d, { title: title.slice(0, 140), description: '', workspaceId: workspace.id, topicId: null, importance: 'medium', estimateMinutes: 30, dueDate: null }).db);
    setQuick('');
  };

  const complete = (t: Task) => {
    const next = t.status === 'done' ? 'open' : 'done';
    store.update((d) => updateTask(d, t.id, { status: next }));
    if (next === 'done') toast.show(`Done: ${t.title}`, { action: { label: 'Undo', run: () => store.update((d) => updateTask(d, t.id, { status: 'open' })) } });
  };

  const togglePriority = (t: Task) => {
    const target = t.priorityDate === todayKey ? null : todayKey;
    const r = setPriority(store.get(), t.id, target);
    if (!r.ok) {
      toast.show(`You already have ${MAX_PRIORITIES} priorities today. Release one first.`, { tone: 'error' });
      return;
    }
    store.update(() => r.db);
  };

  const removeTask = (t: Task) => {
    store.update((d) => deleteTask(d, t.id));
    toast.show('Task deleted');
  };

  const TaskRow = ({ t }: { t: Task }) => (
    <li className={cx('topic-row', t.status === 'done' && 'is-done')}>
      <button type="button" className="tick" aria-pressed={t.status === 'done'} aria-label={t.status === 'done' ? `Reopen “${t.title}”` : `Mark “${t.title}” done`} onClick={() => complete(t)}>
        <IconCheck aria-hidden="true" />
      </button>
      <div className="grow topic-row__main">
        <button type="button" className="topic-row__title link-btn" style={{ textAlign: 'left' }} onClick={() => setTaskDialog({ task: t })}>{t.title}</button>
        <span className="xs muted topic-row__meta">
          {t.dueDate && <span>{formatDue(t.dueDate)}</span>}
          <span className="num">{formatMinutes(t.estimateMinutes)}</span>
          {t.importance === 'high' && <span>High importance</span>}
          {t.priorityDate === todayKey && <span className="strong">Priority today</span>}
        </span>
      </div>
      <div className="row gap-1">
        {t.status === 'open' && (
          <IconButton
            label={t.priorityDate === todayKey ? `Release “${t.title}” as a priority` : `Make “${t.title}” a priority today`}
            size="sm"
            tone="plain"
            aria-pressed={t.priorityDate === todayKey}
            disabled={t.priorityDate !== todayKey && prioritiesFull}
            onClick={() => togglePriority(t)}
          >
            <IconStar aria-hidden="true" />
          </IconButton>
        )}
        {t.status === 'open' && !workspace.archived && (
          <Link to={focusLink({ workspaceId: workspace.id, topicId: t.topicId, taskId: t.id })} className="icon-btn icon-btn--sm" aria-label={`Focus on ${t.title}`} title="Focus">
            <IconPlay aria-hidden="true" />
          </Link>
        )}
        <Menu
          label={`${t.title} options`}
          items={[
            { label: 'Edit', icon: <IconEdit />, onSelect: () => setTaskDialog({ task: t }) },
            { label: 'Delete', icon: <IconTrash />, danger: true, separatorBefore: true, onSelect: () => removeTask(t) },
          ]}
        />
      </div>
    </li>
  );

  const unsectioned = tasksIn(null);

  return (
    <Page
      title={workspace.title}
      breadcrumbs={[{ label: 'Workspaces', to: '/workspaces' }, { label: workspace.title }]}
      lead={workspace.goal || workspace.description || undefined}
      actions={
        <>
          {workspace.sample && <span className="badge badge--outline">Sample</span>}
          {workspace.archived && <span className="badge badge--outline"><IconArchive aria-hidden="true" /> Archived</span>}
          <Menu
            label="Workspace options"
            items={[
              { label: 'Edit details', icon: <IconEdit />, onSelect: () => setEditWorkspace(true) },
              { label: 'Add section', icon: <IconLayers />, onSelect: () => setSectionDialog({}) },
              workspace.archived
                ? { label: 'Restore workspace', icon: <IconUnarchive />, onSelect: () => store.update((d) => updateWorkspace(d, workspace.id, { archived: false })) }
                : { label: 'Archive workspace', icon: <IconArchive />, onSelect: () => { store.update((d) => updateWorkspace(d, workspace.id, { archived: true })); toast.show('Workspace archived'); } },
              { label: 'Delete workspace…', icon: <IconTrash />, danger: true, separatorBefore: true, onSelect: removeWorkspace },
            ]}
          />
          {learning && (
            <Button variant="outline" onClick={() => setTopicDialog({})}>
              <IconPlus aria-hidden="true" /> Add topic
            </Button>
          )}
          <Button variant="primary" onClick={() => setTaskDialog({})}>
            <IconPlus aria-hidden="true" /> Add task
          </Button>
        </>
      }
    >
      <div className="workspace-summary">
        <div className={cx('card card--tint workspace-summary__progress', `tint-${workspace.tint}`)}>
          <div className="row gap-3">
            <WorkspaceTile workspace={workspace} size="lg" />
            <div className="grow">
              <div className="stat__value num">{sm.done}/{sm.total}</div>
              <div className="small">{sm.unit}s done</div>
            </div>
          </div>
          <Progress value={sm.ratio} label="Workspace progress" tone="on-tint" />
          <p className="xs">
            {learning ? `${p.inProgress} in progress, ${p.needsReview} need review, ${p.notStarted} not started` : `${sm.open} open`}
            {workspace.deadline ? `. Target ${formatDue(workspace.deadline).toLowerCase()}` : ''}
          </p>
        </div>

        <div className="card workspace-summary__resume">
          <p className="xs muted strong">Where you left off</p>
          {cp ? (
            <>
              <p className="strong">{placeTitle(db, cp)}</p>
              {cp.position && <p className="small row gap-2"><IconResumeAt size={14} aria-hidden="true" /> {cp.position}</p>}
              {cp.unresolved && <p className="small muted clamp-2">Unresolved: {cp.unresolved}</p>}
              {cp.nextAction && <p className="small muted clamp-2">Next: {cp.nextAction}</p>}
              <p className="xs muted inline-meta"><span>{formatRelativeDay(toLocalDate(new Date(cp.sessionDate)))}</span>{cp.durationMinutes > 0 && <span>{formatMinutes(cp.durationMinutes)}</span>}</p>
              <div className="row gap-2 mt-2 wrap">
                <Link to={resumeLink(cp)} className="btn btn--primary btn--sm"><IconPlay aria-hidden="true" /> Pick up where you left off</Link>
                <Button size="sm" variant="ghost" onClick={() => setPlaceOpen(true)}>Save your place</Button>
              </div>
            </>
          ) : sm.next ? (
            <>
              <p className="strong">{sm.next.title}</p>
              <p className="small muted">Nothing saved yet. This is next in line.</p>
              <div className="row gap-2 mt-2 wrap">
                <Link to={sm.next.to} className="btn btn--primary btn--sm"><IconPlay aria-hidden="true" /> Start focusing</Link>
                <Button size="sm" variant="ghost" onClick={() => setPlaceOpen(true)}>Save your place</Button>
              </div>
            </>
          ) : (
            <>
              <p className="small muted">{sm.total ? 'Everything here is done.' : learning ? 'Add a topic or a task to begin.' : 'Add a task to begin.'}</p>
              <div className="mt-2"><Button size="sm" variant="ghost" onClick={() => setPlaceOpen(true)}>Save your place</Button></div>
            </>
          )}
        </div>

        <div className="card workspace-summary__deadlines">
          <p className="xs muted strong">Deadlines</p>
          {deadlines.length === 0 && <p className="small muted">No deadlines for this workspace.</p>}
          <ul className="stack gap-2">
            {deadlines.map((d) => (
              <li key={d.id} className="row gap-2">
                <button type="button" className="tick" aria-pressed={d.done} aria-label={d.done ? `Mark “${d.title}” not done` : `Mark “${d.title}” done`} onClick={() => store.update((db2) => updateDeadline(db2, d.id, { done: !d.done }))}>
                  <IconCheck aria-hidden="true" />
                </button>
                <div className="grow">
                  <span className={cx('small strong', d.done && 'muted')} style={d.done ? { textDecoration: 'line-through' } : undefined}>{d.title}</span>
                  <span className="xs muted" style={{ display: 'block' }}>
                    {formatDue(d.dueDate)}, {IMPORTANCE_LABEL[d.importance].toLowerCase()} importance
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

      {/* Tasks without a section. A workspace never needs sections. */}
      <section className="section" aria-labelledby="ws-tasks">
        <div className="section__head">
          <h2 id="ws-tasks">{sections.length && !learning ? 'Not in a section' : 'Tasks'}</h2>
          <span className="xs muted num hide-sm">{unsectioned.filter((t) => t.status === 'done').length}/{unsectioned.length} done</span>
        </div>
        <form className="row gap-2" onSubmit={quickAdd} noValidate>
          <label className="sr-only" htmlFor="ws-quick">Add a task</label>
          <input id="ws-quick" className="input grow" placeholder="Add a task and press Enter" value={quick} onChange={(e) => setQuick(e.target.value)} maxLength={140} />
          <Button type="submit" variant="outline" disabled={!quick.trim()}>Add</Button>
        </form>
        {unsectioned.length === 0 ? (
          <p className="small muted mt-3">{tasks.length === 0 ? 'No tasks yet. Add the first thing you need to do.' : 'Tasks you add here sit outside any section.'}</p>
        ) : (
          <ol className="topic-list mt-3">{unsectioned.map((t) => <TaskRow key={t.id} t={t} />)}</ol>
        )}
      </section>

      {sections.map((m, mi) => {
        const topics = learning ? topicsOf(m) : [];
        const secTasks = tasksIn(m.id);
        return (
          <section key={m.id} className="section" aria-labelledby={`mod-${m.id}`}>
            <div className="section__head">
              <h2 id={`mod-${m.id}`}>
                <span className="module__index num">{String(mi + 1).padStart(2, '0')}</span> {m.title}
              </h2>
              <span className="xs muted num hide-sm">
                {learning ? `${topics.filter((t) => t.status === 'completed').length}/${topics.length} topics done` : `${secTasks.filter((t) => t.status === 'done').length}/${secTasks.length} done`}
              </span>
              {learning && (
                <Button size="sm" variant="ghost" onClick={() => setTopicDialog({ sectionId: m.id })}>
                  <IconPlus aria-hidden="true" /> Topic
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setTaskDialog({ sectionId: m.id })}>
                <IconPlus aria-hidden="true" /> Task
              </Button>
              <Menu
                label={`Section ${m.title} options`}
                items={[
                  { label: 'Rename', icon: <IconEdit />, onSelect: () => setSectionDialog({ section: m }) },
                  { label: 'Move up', icon: <IconArrowUp />, disabled: mi === 0, onSelect: () => store.update((d) => moveSection(d, m.id, -1)) },
                  { label: 'Move down', icon: <IconArrowDown />, disabled: mi === sections.length - 1, onSelect: () => store.update((d) => moveSection(d, m.id, 1)) },
                  { label: 'Delete section…', icon: <IconTrash />, danger: true, separatorBefore: true, onSelect: () => removeSection(m) },
                ]}
              />
            </div>
            {topics.length === 0 && secTasks.length === 0 ? (
              <EmptyState title="Nothing in this section yet">{learning ? 'Add topics to track what you have covered, or tasks for the work around them.' : 'Add a task to this section.'}</EmptyState>
            ) : (
              <>
                {topics.length > 0 && (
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
                            <Link to={`/workspaces/${workspace.id}/topics/${t.id}`} className="topic-row__title">{t.title}</Link>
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
                            {t.status !== 'completed' && !workspace.archived && (
                              <Link to={sessionLink(t.id)} className="icon-btn icon-btn--sm" aria-label={`Focus on ${t.title}`} title="Focus">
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
                {secTasks.length > 0 && <ol className={cx('topic-list', topics.length > 0 && 'mt-3')}>{secTasks.map((t) => <TaskRow key={t.id} t={t} />)}</ol>}
              </>
            )}
          </section>
        );
      })}

      <div className="section">
        <Button variant="ghost" onClick={() => setSectionDialog({})}>
          <IconLayers aria-hidden="true" /> Add a section
        </Button>
        <span className="small muted" style={{ marginLeft: 8 }}>Optional. Use sections only if they help.</span>
      </div>

      <section className="section" aria-labelledby="ws-notes">
        <div className="section__head">
          <h2 id="ws-notes"><IconNotes size={18} aria-hidden="true" /> Notes</h2>
        </div>
        <label className="sr-only" htmlFor="ws-notes-field">Workspace notes</label>
        <textarea
          id="ws-notes-field"
          className="textarea"
          rows={4}
          placeholder="Anything worth keeping with this workspace"
          value={notes ?? workspace.notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            if (notes !== null && notes !== workspace.notes) store.update((d) => updateWorkspace(d, workspace.id, { notes }));
            setNotes(null);
          }}
        />
        <p className="xs muted mt-2">Saved when you click away.</p>
      </section>

      <section className="section" aria-labelledby="ws-history">
        <div className="section__head">
          <h2 id="ws-history"><IconHistory size={18} aria-hidden="true" /> Saved places and focus history</h2>
          <Button size="sm" variant="ghost" onClick={() => setPlaceOpen(true)}><IconCheckpoint aria-hidden="true" /> Save your place</Button>
        </div>
        {history.length === 0 && sessions.length === 0 ? (
          <EmptyState title="Nothing saved yet">When you finish a focus session, or save your place yourself, it shows up here so you can pick up again.</EmptyState>
        ) : (
          <div className="stack gap-3">
            {history.slice(0, 5).map((c, i) => (
              <CheckpointCard key={c.id} cp={c} compact={i > 0} latest={i === 0} topicTitle={placeTitle(db, c)} />
            ))}
            {history.length > 5 && <p className="small muted"><Link to="/checkpoints" className="link-btn">See all saved places</Link></p>}
            {sessions.length > 0 && (
              <p className="small muted num">
                {sessions.length} focus session{sessions.length === 1 ? '' : 's'}, {formatMinutes(sessions.reduce((n, s) => n + s.activeMinutes, 0))} in total. Most recent {formatRelativeDay(toLocalDate(new Date(sessions[0].endedAt))).toLowerCase()}.
              </p>
            )}
          </div>
        )}
      </section>

      <WorkspaceFormDialog
        open={editWorkspace}
        initial={workspace}
        onClose={() => setEditWorkspace(false)}
        onSubmit={(v) => {
          store.update((d) => updateWorkspace(d, workspace.id, { title: v.title, code: learning ? v.code || workspace.code : '', description: v.description, goal: v.goal, deadline: v.deadline || null, tint: v.tint }));
          setEditWorkspace(false);
          toast.show('Workspace updated');
        }}
      />
      <TopicFormDialog
        open={!!topicDialog}
        onClose={() => setTopicDialog(null)}
        onSubmit={saveTopic}
        sections={sections}
        defaultSectionId={topicDialog?.sectionId}
        initial={topicDialog?.topic}
        defaultMinutes={db.preferences.sessionMinutes}
      />
      <TaskDialog open={!!taskDialog} onClose={() => setTaskDialog(null)} task={taskDialog?.task} defaults={{ workspaceId: workspace.id, sectionId: taskDialog?.sectionId }} />
      <PlaceDialog open={placeOpen} onClose={() => setPlaceOpen(false)} workspaceId={workspace.id} />
      <PromptDialog
        open={!!sectionDialog}
        onClose={() => setSectionDialog(null)}
        title={sectionDialog?.section ? 'Rename section' : 'Add a section'}
        label="Section name"
        initial={sectionDialog?.section?.title ?? ''}
        submitLabel={sectionDialog?.section ? 'Rename' : 'Add section'}
        placeholder={learning ? 'e.g. Foundations' : 'e.g. Prepare'}
        onSubmit={(v) => {
          if (sectionDialog?.section) store.update((d) => renameSection(d, sectionDialog.section!.id, v));
          else store.update((d) => addSection(d, workspace.id, v).db);
          setSectionDialog(null);
        }}
      />
    </Page>
  );
}
