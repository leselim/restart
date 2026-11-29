import { useEffect, useMemo, useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link, navigate, useLocation } from '../lib/router';
import { Page } from '../components/Shell';
import { Button, WorkspaceTile, EmptyState, Menu, Progress, StatusBadge, UnderstandingMeter, cx, useConfirm, useToast } from '../components/ui';
import { IconArchive, IconEdit, IconPlay, IconPlus, IconSearch, IconTrash, IconUnarchive, IconWorkspace } from '../components/icons';
import { WorkspaceFormDialog, parseTopicLines, TINTS, type WorkspaceFormValues } from '../components/forms/WorkspaceForm';
import { addTask, addTopic, createWorkspace, deleteWorkspace, updateWorkspace } from '../lib/data/mutations';
import { workspaceSummary } from '../lib/logic/insights';
import { formatDue } from '../lib/dates';
import type { Workspace } from '../lib/types';

export function Workspaces() {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const { query } = useLocation();
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Workspace | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (query.get('new') === '1') {
      setCreating(true);
      navigate('/workspaces', { replace: true });
    }
  }, [query]);

  const workspaces = db.workspaces.filter((c) => c.archived === showArchived).sort((a, b) => a.order - b.order);
  const archivedCount = db.workspaces.filter((c) => c.archived).length;
  const needle = q.trim().toLowerCase();

  const results = useMemo(() => {
    if (!needle) return { tasks: [], topics: [] };
    const inShown = (id: string | null) => db.workspaces.find((c) => c.id === id)?.archived === showArchived;
    const has = (...xs: string[]) => xs.some((x) => x.toLowerCase().includes(needle));
    return {
      tasks: db.tasks.filter((t) => t.workspaceId && inShown(t.workspaceId) && has(t.title, t.description)),
      topics: db.topics.filter((t) => inShown(t.workspaceId) && has(t.title, t.notes, t.position, t.explanation)),
    };
  }, [db, needle, showArchived]);

  const nextTint = TINTS[db.workspaces.length % TINTS.length].value;

  const create = (v: WorkspaceFormValues) => {
    let createdId = '';
    store.update((d) => {
      const { db: withWorkspace, workspace, section } = createWorkspace(d, v);
      createdId = workspace.id;
      if (v.kind === 'learning' && section) {
        return parseTopicLines(v.topics).reduce((acc, t) => addTopic(acc, workspace.id, { title: t.title, position: t.position, sectionId: section.id }).db, withWorkspace);
      }
      return v.tasks
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .reduce((acc, title) => addTask(acc, { title: title.slice(0, 140), description: '', workspaceId: workspace.id, topicId: null, importance: 'medium', estimateMinutes: 30, dueDate: null }).db, withWorkspace);
    });
    setCreating(false);
    toast.show(`Created ${v.title}`);
    navigate(`/workspaces/${createdId}`);
  };

  const remove = async (c: Workspace) => {
    const topics = db.topics.filter((t) => t.workspaceId === c.id).length;
    const tasks = db.tasks.filter((t) => t.workspaceId === c.id).length;
    const ok = await confirm({
      title: `Delete ${c.title}?`,
      body: `This permanently removes the workspace${topics ? `, its ${topics} topic${topics === 1 ? '' : 's'}` : ''}, saved places, focus history and planned sessions. ${tasks ? `Its ${tasks} task${tasks === 1 ? '' : 's'} stay as tasks without a workspace. ` : ''}Archive it instead if you might come back to it.`,
      confirmLabel: 'Delete workspace',
      danger: true,
    });
    if (!ok) return;
    store.update((d) => deleteWorkspace(d, c.id));
    toast.show(`Deleted ${c.title}`);
  };

  return (
    <Page
      title="Workspaces"
      lead="Everything you are working towards. Each one keeps its own tasks, notes and saved places."
      actions={
        <Button variant="primary" onClick={() => setCreating(true)}>
          <IconPlus aria-hidden="true" /> New workspace
        </Button>
      }
    >
      <div className="toolbar">
        <div className="input-group grow" style={{ maxWidth: 420 }}>
          <IconSearch aria-hidden="true" />
          <input className="input" type="search" placeholder="Search tasks, topics and notes" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tasks and topics" />
        </div>
        {(archivedCount > 0 || showArchived) && (
          <button type="button" className="chip" aria-pressed={showArchived} onClick={() => setShowArchived((s) => !s)}>
            <IconArchive aria-hidden="true" /> Archived ({archivedCount})
          </button>
        )}
      </div>

      {needle ? (
        <section className="section" aria-label="Matches">
          <p className="small muted" role="status">{results.tasks.length + results.topics.length} found</p>
          {results.tasks.length + results.topics.length > 0 && (
            <ul className="list list--boxed mt-3">
              {results.tasks.map((t) => {
                const c = db.workspaces.find((x) => x.id === t.workspaceId);
                return (
                  <li key={t.id} className="list-item">
                    <WorkspaceTile workspace={c} size="sm" dark />
                    <Link to={`/workspaces/${t.workspaceId}`} className="grow">
                      <span className="strong truncate" style={{ display: 'block' }}>{t.title}</span>
                      <span className="xs muted">{c?.title}{t.dueDate ? `, ${formatDue(t.dueDate).toLowerCase()}` : ''}</span>
                    </Link>
                    <span className="badge"><span className="badge__dot" aria-hidden="true" />{t.status === 'done' ? 'Done' : 'Task'}</span>
                  </li>
                );
              })}
              {results.topics.map((t) => {
                const c = db.workspaces.find((x) => x.id === t.workspaceId);
                return (
                  <li key={t.id} className="list-item">
                    <WorkspaceTile workspace={c} size="sm" dark />
                    <Link to={`/workspaces/${t.workspaceId}/topics/${t.id}`} className="grow">
                      <span className="strong truncate" style={{ display: 'block' }}>{t.title}</span>
                      <span className="xs muted">{c?.title}{t.position ? `, at ${t.position}` : ''}</span>
                    </Link>
                    <span className="hide-sm"><UnderstandingMeter value={t.understanding} /></span>
                    <StatusBadge status={t.status} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : workspaces.length === 0 ? (
        <div className="section">
          <EmptyState
            icon={<IconWorkspace />}
            title={showArchived ? 'No archived workspaces' : 'What are you working on?'}
            action={!showArchived && <Button variant="primary" onClick={() => setCreating(true)}><IconPlus aria-hidden="true" /> New workspace</Button>}
          >
            {showArchived ? 'Workspaces you archive wait here with everything intact.' : 'A workspace can be a launch, a client, a job search, an exam or the everyday jobs at home. Sections are optional.'}
          </EmptyState>
        </div>
      ) : (
        <div className="workspace-grid section">
          {workspaces.map((c) => {
            const sm = workspaceSummary(db, c);
            return (
              <article key={c.id} className={cx('card card--tint workspace-panel', `tint-${c.tint}`)}>
                <div className="row gap-3" style={{ alignItems: 'flex-start' }}>
                  <WorkspaceTile workspace={c} size="lg" />
                  <div className="grow">
                    <h2 className="workspace-panel__title">
                      <Link to={`/workspaces/${c.id}`} className="stretched">{c.title}</Link>
                    </h2>
                    {c.sample && <span className="badge badge--outline">Sample</span>}
                    {(c.goal || c.description) && <p className="small workspace-panel__desc clamp-2">{c.goal || c.description}</p>}
                  </div>
                  <div className="raise">
                    <Menu
                      label={`${c.title} options`}
                      tone="on-tint"
                      items={[
                        { label: 'Edit details', icon: <IconEdit />, onSelect: () => setEditing(c) },
                        c.archived
                          ? { label: 'Restore workspace', icon: <IconUnarchive />, onSelect: () => store.update((d) => updateWorkspace(d, c.id, { archived: false })) }
                          : {
                              label: 'Archive',
                              icon: <IconArchive />,
                              onSelect: () => {
                                store.update((d) => updateWorkspace(d, c.id, { archived: true }));
                                toast.show(`Archived ${c.title}`, { action: { label: 'Undo', run: () => store.update((d) => updateWorkspace(d, c.id, { archived: false })) } });
                              },
                            },
                        { label: 'Delete…', icon: <IconTrash />, danger: true, separatorBefore: true, onSelect: () => remove(c) },
                      ]}
                    />
                  </div>
                </div>
                <div className="workspace-panel__stats">
                  <div className="row between small">
                    <span className="strong num">{sm.done} of {sm.total} {sm.unit}s done</span>
                    {sm.total > 0 && <span className="num">{Math.round(sm.ratio * 100)}%</span>}
                  </div>
                  <Progress value={sm.ratio} label={`${c.title} progress`} tone="on-tint" />
                  <p className="xs workspace-panel__counts">
                    {sm.open} open{c.deadline ? `, target ${formatDue(c.deadline).toLowerCase()}` : ''}
                  </p>
                </div>
                {sm.next && !c.archived && (
                  <div className="workspace-panel__next raise">
                    <span className="xs">Next: <strong>{sm.next.title}</strong>{sm.next.detail ? `, ${sm.next.detail}` : ''}</span>
                    <Link to={sm.next.to} className="btn btn--sm btn--primary" aria-label={`Focus on ${sm.next.title}`}>
                      <IconPlay aria-hidden="true" /> Focus
                    </Link>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <WorkspaceFormDialog open={creating} onClose={() => setCreating(false)} onSubmit={create} suggestedTint={nextTint} />
      <WorkspaceFormDialog
        open={!!editing}
        initial={editing ?? undefined}
        onClose={() => setEditing(null)}
        onSubmit={(v) => {
          if (!editing) return;
          store.update((d) => updateWorkspace(d, editing.id, { title: v.title, code: editing.kind === 'learning' ? v.code || editing.code : '', description: v.description, goal: v.goal, deadline: v.deadline || null, tint: v.tint }));
          setEditing(null);
          toast.show('Workspace updated');
        }}
      />
    </Page>
  );
}
