import { useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link, navigate, useLocation } from '../lib/router';
import { Page, useShell } from '../components/Shell';
import { CATEGORY_LABEL } from '../components/QuickCapture';
import { TaskDialog } from '../components/forms/TaskDialog';
import { SortDialog } from '../components/forms/SortDialog';
import { Button, WorkspaceTile, EmptyState, IMPORTANCE_LABEL, Menu, cx, useConfirm, useToast } from '../components/ui';
import { IconArchive, IconArrowRight, IconCheck, IconChoice, IconEdit, IconIdea, IconPlus, IconTasks, IconThoughts, IconTrash, IconUndo, IconUser, IconWork } from '../components/icons';
import { deleteTask, deleteThought, updateTask, updateThought } from '../lib/data/mutations';
import { formatDateTime, formatDay, formatDue, formatMinutes, formatRelativeDay, today } from '../lib/dates';
import { ageInDays, parkedThoughts, thoughtsToSort } from '../lib/logic/sorting';
import type { Task, Thought, ThoughtCategory } from '../lib/types';

type Tab = 'inbox' | 'tasks' | 'done';

export function Thoughts() {
  const db = useDb();
  const { query } = useLocation();
  const { openCapture } = useShell();
  const tab = (['inbox', 'tasks', 'done'].includes(query.get('tab') ?? '') ? query.get('tab') : 'inbox') as Tab;
  const [taskDialog, setTaskDialog] = useState<{ task?: Task; thought?: Thought } | null>(null);
  const sortParam = query.get('sort');
  const [sorting, setSorting] = useState<{ startId: string | null } | null>(sortParam ? { startId: sortParam === '1' ? null : sortParam } : null);
  const inbox = db.thoughts.filter((t) => t.status === 'inbox');
  const toSort = thoughtsToSort(db);
  const closeSort = () => {
    setSorting(null);
    if (sortParam) navigate('/thoughts', { replace: true });
  };
  const openTasks = db.tasks.filter((t) => t.status === 'open');
  const setTab = (t: Tab) => navigate(t === 'inbox' ? '/thoughts' : `/thoughts?tab=${t}`, { replace: true });

  return (
    <Page
      title="Thought parking lot"
      lead="Capture first, sort later. Give each thought an outcome: a task, a first step, a decision, a later date, or let it go."
      actions={
        <>
          <Button variant="outline" onClick={() => setTaskDialog({})}><IconTasks aria-hidden="true" /> New task</Button>
          <Button variant="outline" onClick={openCapture}><IconPlus aria-hidden="true" /> Park a thought</Button>
          {toSort.length > 0 && <Button variant="primary" onClick={() => setSorting({ startId: null })}>Sort {toSort.length} <IconArrowRight aria-hidden="true" /></Button>}
        </>
      }
    >
      <div className="tabs" role="tablist" aria-label="Parking lot sections">
        <button role="tab" type="button" aria-selected={tab === 'inbox'} onClick={() => setTab('inbox')}>Inbox<span className="count num">{inbox.length}</span></button>
        <button role="tab" type="button" aria-selected={tab === 'tasks'} onClick={() => setTab('tasks')}>Tasks<span className="count num">{openTasks.length}</span></button>
        <button role="tab" type="button" aria-selected={tab === 'done'} onClick={() => setTab('done')}>History</button>
      </div>

      <div role="tabpanel">
        {tab === 'inbox' && <Inbox items={inbox} onConvert={(thought) => setTaskDialog({ thought })} onSort={(thought) => setSorting({ startId: thought.id })} />}
        {tab === 'tasks' && <Tasks items={openTasks} onEdit={(task) => setTaskDialog({ task })} />}
        {tab === 'done' && <Done />}
      </div>

      <SortDialog open={!!sorting} onClose={closeSort} startId={sorting?.startId ?? null} />
      <TaskDialog open={!!taskDialog} onClose={() => setTaskDialog(null)} task={taskDialog?.task} fromThought={taskDialog?.thought} />
    </Page>
  );
}

const CAT_ICON: Record<ThoughtCategory, React.ReactNode> = { personal: <IconUser size={15} />, work: <IconWork size={15} />, idea: <IconIdea size={15} />, choice: <IconChoice size={15} /> };

function Inbox({ items, onConvert, onSort }: { items: Thought[]; onConvert: (t: Thought) => void; onSort: (t: Thought) => void }) {
  const store = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const db = useDb();
  const { openCapture } = useShell();
  const [cat, setCat] = useState<'all' | ThoughtCategory>('all');
  const waitingIds = new Set(thoughtsToSort(db).map((x) => x.id));
  const parked = parkedThoughts(db);
  const shown = items.filter((t) => waitingIds.has(t.id) && (cat === 'all' || t.category === cat));

  const mark = (t: Thought, status: Thought['status'], msg: string) => {
    store.update((d) => updateThought(d, t.id, { status }));
    toast.show(msg, { action: { label: 'Undo', run: () => store.update((d) => updateThought(d, t.id, { status: t.status })) } });
  };

  if (!items.length) {
    return (
      <EmptyState icon={<IconThoughts />} title="Your head is clear" action={<Button variant="outline" onClick={openCapture}><IconPlus aria-hidden="true" /> Park a thought</Button>}>
        Press <kbd>N</kbd> anywhere, or use the button in a focus session, to park something without losing your place. Feeling crowded? Try a <Link to="/reset" className="link-btn">10-minute mind reset</Link>.
      </EmptyState>
    );
  }

  return (
    <>
      <div className="chips" role="group" aria-label="Filter by type" style={{ marginBottom: 16 }}>
        {(['all', 'personal', 'work', 'idea', 'choice'] as const).map((c) => (
          <button key={c} type="button" className="chip" aria-pressed={cat === c} onClick={() => setCat(c)}>
            {c === 'all' ? 'All' : CATEGORY_LABEL[c]} <span className="num">{c === 'all' ? waitingIds.size : items.filter((t) => waitingIds.has(t.id) && t.category === c).length}</span>
          </button>
        ))}
      </div>
      <ul className="thought-list">
        {shown.map((t) => {
          const session = t.capturedInSessionId ? db.sessions.find((s) => s.id === t.capturedInSessionId) : undefined;
          const topic = session ? db.topics.find((x) => x.id === session.topicId) : undefined;
          return (
            <li key={t.id} className={cx('thought', `thought--${t.category}`)}>
              <span className="thought__icon" aria-hidden="true">{CAT_ICON[t.category]}</span>
              <div className="grow" style={{ minWidth: 0 }}>
                <p className="strong">{t.title}</p>
                {t.description && <p className="small muted clamp-2">{t.description}</p>}
                <p className="xs muted mt-1 inline-meta">
                  <span>{CATEGORY_LABEL[t.category]}</span>
                  <span>{formatDateTime(t.createdAt)}</span>
                  {topic && <span>While focusing on {topic.title}</span>}
                  {t.dueDate && <span className={t.dueDate < today() ? 'warn-text' : undefined}>{formatDue(t.dueDate)}</span>}
                  {t.decideBy && <span className={t.decideBy <= today() ? 'warn-text' : undefined}>Decide by {formatRelativeDay(t.decideBy).toLowerCase()}</span>}
                  {t.workspaceId && db.workspaces.find((w) => w.id === t.workspaceId) && <span>{db.workspaces.find((w) => w.id === t.workspaceId)?.title}</span>}
                  {ageInDays(t) >= 7 && <span>Waiting {ageInDays(t)} days</span>}
                </p>
              </div>
              <div className="thought__actions">
                <Button size="sm" variant="outline" onClick={() => onSort(t)}>
                  Sort <IconArrowRight aria-hidden="true" />
                </Button>
                <Menu
                  label={`${t.title} options`}
                  items={[
                    { label: 'Make a task now', icon: <IconTasks />, onSelect: () => onConvert(t) },
                    { label: 'Archive', icon: <IconArchive />, onSelect: () => mark(t, 'archived', 'Archived') },
                    {
                      label: 'Delete…',
                      icon: <IconTrash />,
                      danger: true,
                      separatorBefore: true,
                      onSelect: async () => {
                        if (await confirm({ title: 'Delete this thought?', body: `“${t.title}” will be removed permanently.`, confirmLabel: 'Delete', danger: true })) store.update((d) => deleteThought(d, t.id));
                      },
                    },
                  ]}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && <EmptyState icon={<IconThoughts />} title="Nothing to sort right now">Everything left is parked until a later day.</EmptyState>}
      {parked.length > 0 && (
        <section className="mt-6" aria-labelledby="parked-h">
          <h2 id="parked-h" className="h-label">Parked until later</h2>
          <ul className="list list--boxed mt-3">
            {parked.map((t) => (
              <li key={t.id} className="list-item">
                <span className="badge badge--outline">{formatDay(t.reviewOn as string, { withWeekday: false })}</span>
                <span className="grow small truncate">{t.title}</span>
                <Button size="sm" variant="ghost" onClick={() => store.update((d) => updateThought(d, t.id, { reviewOn: null }))}>Bring back now</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Tasks({ items, onEdit }: { items: Task[]; onEdit: (t: Task) => void }) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const [kind, setKind] = useState<string>('all');
  const shown = items
    .filter((t) => kind === 'all' || (kind === 'none' ? !t.workspaceId : t.workspaceId === kind))
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || ({ high: 0, medium: 1, low: 2 }[a.importance] - { high: 0, medium: 1, low: 2 }[b.importance]));

  const complete = (t: Task) => {
    store.update((d) => updateTask(d, t.id, { status: 'done' }));
    toast.show(`Done: ${t.title}`, { action: { label: 'Undo', run: () => store.update((d) => updateTask(d, t.id, { status: 'open' })) } });
  };

  if (!items.length) return <EmptyState icon={<IconTasks />} title="No open tasks">Tasks you create, or thoughts you turn into tasks, appear here.</EmptyState>;

  return (
    <>
      <div className="chips" role="group" aria-label="Filter by workspace" style={{ marginBottom: 16 }}>
        {['all', ...db.workspaces.filter((w) => !w.archived && items.some((t) => t.workspaceId === w.id)).map((w) => w.id), ...(items.some((t) => !t.workspaceId) ? ['none'] : [])].map((k) => (
          <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>
            {k === 'all' ? 'All' : k === 'none' ? 'No workspace' : db.workspaces.find((w) => w.id === k)?.title}
          </button>
        ))}
      </div>
      <ul className="list list--boxed">
        {shown.map((t) => {
          const workspace = db.workspaces.find((c) => c.id === t.workspaceId);
          const topic = db.topics.find((x) => x.id === t.topicId);
          const planned = db.schedule.find((e) => e.taskId === t.id && e.status === 'planned');
          return (
            <li key={t.id} className="list-item" style={{ alignItems: 'flex-start' }}>
              <button type="button" className="tick" style={{ marginTop: 2 }} aria-label={`Mark “${t.title}” done`} onClick={() => complete(t)}>
                <IconCheck aria-hidden="true" />
              </button>
              <div className="grow" style={{ minWidth: 0 }}>
                <p className="small strong">{t.title}</p>
                <p className="xs muted inline-meta">
                  <span>{topic ? topic.title : workspace ? workspace.title : 'No workspace'}</span>
                  <span>{formatMinutes(t.estimateMinutes)}</span>
                  <span>{IMPORTANCE_LABEL[t.importance]}</span>
                  {t.dueDate && <span className={t.dueDate < today() ? 'warn-text' : undefined}>{formatDue(t.dueDate)}</span>}
                  {planned && <span>Planned {planned.date === today() ? 'today' : planned.date} {planned.start}</span>}
                </p>
              </div>
              {workspace && <WorkspaceTile workspace={workspace} size="sm" />}
              <Menu
                label={`${t.title} options`}
                items={[
                  { label: 'Edit', icon: <IconEdit />, onSelect: () => onEdit(t) },
                  { label: 'Archive', icon: <IconArchive />, onSelect: () => store.update((d) => updateTask(d, t.id, { status: 'archived' })) },
                  {
                    label: 'Delete…',
                    icon: <IconTrash />,
                    danger: true,
                    separatorBefore: true,
                    onSelect: async () => {
                      if (await confirm({ title: 'Delete this task?', body: `“${t.title}” will be removed permanently.`, confirmLabel: 'Delete', danger: true })) store.update((d) => deleteTask(d, t.id));
                    },
                  },
                ]}
              />
            </li>
          );
        })}
      </ul>
    </>
  );
}

const OUTCOME_LABEL: Record<NonNullable<Thought['outcome']>, string> = { task: 'Made a task', explore: 'First step', decided: 'Decided', archived: 'Archived', done: 'Done' };

function Done() {
  const db = useDb();
  const store = useStore();
  const tasks = db.tasks.filter((t) => t.status !== 'open').sort((a, b) => (b.completedAt ?? b.createdAt).localeCompare(a.completedAt ?? a.createdAt));
  const thoughts = db.thoughts.filter((t) => t.status !== 'inbox').sort((a, b) => (b.resolvedAt ?? b.createdAt).localeCompare(a.resolvedAt ?? a.createdAt));
  if (!tasks.length && !thoughts.length) return <EmptyState title="Nothing here yet">Completed and archived items collect here, so you can restore them if needed.</EmptyState>;
  return (
    <div className="two-col">
      <section aria-labelledby="dn-t">
        <h2 id="dn-t" className="h-label">Tasks</h2>
        <ul className="list list--boxed mt-3">
          {tasks.length === 0 && <li className="list-item small muted">None</li>}
          {tasks.map((t) => (
            <li key={t.id} className="list-item">
              <span className={cx('badge', t.status === 'done' ? 'badge--good' : '')}>{t.status === 'done' ? 'Done' : 'Archived'}</span>
              <span className="grow small truncate">{t.title}</span>
              <Button size="sm" variant="ghost" onClick={() => store.update((d) => updateTask(d, t.id, { status: 'open' }))}><IconUndo aria-hidden="true" /> Restore</Button>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="dn-th">
        <h2 id="dn-th" className="h-label">Thoughts</h2>
        <ul className="list list--boxed mt-3">
          {thoughts.length === 0 && <li className="list-item small muted">None</li>}
          {thoughts.map((t) => (
            <li key={t.id} className="list-item">
              <span className={cx('badge', t.outcome === 'decided' && 'badge--good', (t.outcome === 'task' || t.outcome === 'explore') && 'badge--info')}>{OUTCOME_LABEL[t.outcome ?? (t.status === 'done' ? 'done' : 'archived')]}</span>
              <span className="grow small">
                <span className="truncate" style={{ display: 'block' }}>{t.title}</span>
                {t.decision && <span className="muted clamp-2" style={{ display: 'block' }}>{t.decision}</span>}
              </span>
              {t.status !== 'scheduled' && (
                <Button size="sm" variant="ghost" onClick={() => store.update((d) => updateThought(d, t.id, { status: 'inbox', outcome: null, resolvedAt: null, decision: '' }))}><IconUndo aria-hidden="true" /> Back to inbox</Button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
