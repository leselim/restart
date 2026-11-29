import { useEffect, useMemo, useRef, useState } from 'react';
import { useDb } from '../lib/store';
import { navigate } from '../lib/router';
import { Dialog, StatusBadge } from './ui';
import { IconSearch, IconTasks, IconThoughts, IconWorkspace } from './icons';

interface Result {
  id: string;
  group: 'Workspaces' | 'Topics' | 'Tasks' | 'Thoughts';
  title: string;
  sub: string;
  to: string;
  extra?: React.ReactNode;
}

export function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const db = useDb();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
    }
  }, [open]);

  const results = useMemo<Result[]>(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    const has = (...xs: string[]) => xs.some((x) => x.toLowerCase().includes(needle));
    const workspaceOf = (id: string | null) => db.workspaces.find((c) => c.id === id);
    const out: Result[] = [];
    db.workspaces.filter((c) => has(c.title, c.code, c.description)).forEach((c) => out.push({ id: c.id, group: 'Workspaces', title: c.title, sub: c.archived ? 'Archived workspace' : `${db.topics.filter((t) => t.workspaceId === c.id).length} topics`, to: `/workspaces/${c.id}` }));
    db.topics
      .filter((t) => has(t.title, t.notes, t.position, t.explanation))
      .slice(0, 12)
      .forEach((t) => out.push({ id: t.id, group: 'Topics', title: t.title, sub: workspaceOf(t.workspaceId)?.title ?? '', to: `/workspaces/${t.workspaceId}/topics/${t.id}`, extra: <StatusBadge status={t.status} /> }));
    db.tasks
      .filter((t) => t.status === 'open' && has(t.title, t.description))
      .slice(0, 8)
      .forEach((t) => out.push({ id: t.id, group: 'Tasks', title: t.title, sub: workspaceOf(t.workspaceId)?.title ?? 'No workspace', to: '/thoughts?tab=tasks' }));
    db.thoughts
      .filter((t) => t.status === 'inbox' && has(t.title, t.description))
      .slice(0, 8)
      .forEach((t) => out.push({ id: t.id, group: 'Thoughts', title: t.title, sub: 'Parked thought', to: '/thoughts' }));
    return out;
  }, [q, db]);

  useEffect(() => setActive(0), [q]);

  const go = (r: Result) => {
    onClose();
    navigate(r.to);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!results.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(results[active]);
    }
  };

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const icon = (g: Result['group']) => (g === 'Thoughts' ? <IconThoughts size={15} /> : g === 'Tasks' ? <IconTasks size={15} /> : <IconWorkspace size={15} />);

  return (
    <Dialog open={open} onClose={onClose} title="Search" description="Workspaces, topics, notes, tasks and parked thoughts.">
      <div className="input-group">
        <IconSearch aria-hidden="true" />
        <input
          className="input"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          placeholder="Type to search"
          aria-label="Search"
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls="search-results"
          aria-activedescendant={results[active] ? `sr-${results[active].id}` : undefined}
          data-autofocus
        />
      </div>
      <div className="mt-4" style={{ minHeight: 120 }}>
        {q.trim() && results.length === 0 && <p className="muted small">Nothing matches “{q.trim()}”.</p>}
        {!q.trim() && (
          <p className="muted small">
            Tip: press <kbd>/</kbd> anywhere to search and <kbd>N</kbd> to park a thought.
          </p>
        )}
        <ul id="search-results" role="listbox" ref={listRef} className="search-results" aria-label="Results">
          {results.map((r, i) => (
            <li
              key={r.group + r.id}
              id={`sr-${r.id}`}
              role="option"
              aria-selected={i === active}
              data-index={i}
              className="search-result"
              onMouseEnter={() => setActive(i)}
              onClick={() => go(r)}
            >
              <span className="tile tile--sm" style={{ background: 'var(--surface-2)' }} aria-hidden="true">
                {icon(r.group)}
              </span>
              <span className="grow">
                <span className="truncate strong" style={{ display: 'block' }}>{r.title}</span>
                <span className="xs muted inline-meta">
                  <span>{r.group}</span>
                  <span>{r.sub}</span>
                </span>
              </span>
              {r.extra}
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
