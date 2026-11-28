import { useEffect, useId, useState } from 'react';
import type { Checkpoint, Understanding } from '../lib/types';
import { useStore } from '../lib/store';
import { updateCheckpoint } from '../lib/data/mutations';
import { formatDateTime, formatMinutes } from '../lib/dates';
import { optionalUrl } from '../lib/forms';
import { Link } from '../lib/router';
import { resumeLink } from '../lib/logic/insights';
import { Button, Dialog, Field, Menu, Segmented, UNDERSTANDING_LABEL, UnderstandingMeter, cx, useToast } from './ui';
import { IconCheck, IconEdit, IconExternal, IconPlay, IconQuestion, IconResumeAt, IconUndo } from './icons';

export function CheckpointCard({ cp, topicTitle, workspaceTitle, compact, latest }: { cp: Checkpoint; topicTitle?: string; workspaceTitle?: string; compact?: boolean; latest?: boolean }) {
  const store = useStore();
  const toast = useToast();
  const [editing, setEditing] = useState(false);

  const toggleResolved = () => {
    store.update((d) => updateCheckpoint(d, cp.id, { resolved: !cp.resolved }));
    toast.show(cp.resolved ? 'Saved place reopened' : 'Marked as resolved', { action: { label: 'Undo', run: () => store.update((d) => updateCheckpoint(d, cp.id, { resolved: cp.resolved })) } });
  };

  return (
    <article className={cx('checkpoint', cp.resolved && 'is-resolved', latest && 'is-latest')} aria-label={`Saved place from ${formatDateTime(cp.sessionDate)}`}>
      <div className="checkpoint__head">
        <div className="grow">
          {topicTitle && (
            <p className="checkpoint__topic">
              {cp.workspaceId && cp.topicId ? (
                <Link to={`/workspaces/${cp.workspaceId}/topics/${cp.topicId}`}>{topicTitle}</Link>
              ) : cp.workspaceId ? (
                <Link to={`/workspaces/${cp.workspaceId}`}>{topicTitle}</Link>
              ) : (
                <span>{topicTitle}</span>
              )}
              {workspaceTitle && <span className="muted checkpoint__course">{workspaceTitle}</span>}
            </p>
          )}
          <p className="xs muted num inline-meta">
            <span>{formatDateTime(cp.sessionDate)}</span>
            {cp.durationMinutes > 0 && <span>{formatMinutes(cp.durationMinutes)}</span>}
            {cp.resolved && <span>Resolved</span>}
          </p>
        </div>
        {latest && !cp.resolved && <span className="badge badge--info">Latest</span>}
        {cp.understanding !== 'unrated' && <UnderstandingMeter value={cp.understanding} />}
        <Menu
          label="Saved place options"
          items={[
            { label: 'Edit saved place', icon: <IconEdit />, onSelect: () => setEditing(true) },
            { label: cp.resolved ? 'Reopen' : 'Mark as resolved', icon: cp.resolved ? <IconUndo /> : <IconCheck />, onSelect: toggleResolved },
          ]}
        />
      </div>

      <div className="checkpoint__position">
        <IconResumeAt size={16} aria-hidden="true" />
        <div className="grow">
          <span className="xs muted">Where I stopped</span>
          <p className="strong">{cp.position || 'No position recorded'}</p>
        </div>
        {!cp.resolved && (
          <Link to={resumeLink(cp)} className="btn btn--sm btn--primary">
            <IconPlay aria-hidden="true" /> Pick up
          </Link>
        )}
      </div>

      {!compact && (
        <dl className="checkpoint__grid">
          {cp.covered && (
            <div>
              <dt>What I worked on</dt>
              <dd className="pre-wrap">{cp.covered}</dd>
            </div>
          )}
          {cp.completed && (
            <div>
              <dt>What I completed</dt>
              <dd className="pre-wrap">{cp.completed}</dd>
            </div>
          )}
          {cp.unresolved && (
            <div className="checkpoint__question">
              <dt><IconQuestion size={13} aria-hidden="true" /> Still unresolved</dt>
              <dd className="pre-wrap">{cp.unresolved}</dd>
            </div>
          )}
          {cp.nextAction && (
            <div>
              <dt>What to do next</dt>
              <dd className="pre-wrap">{cp.nextAction}</dd>
            </div>
          )}
        </dl>
      )}
      {compact && cp.nextAction && <p className="small mt-2"><span className="muted">Next:</span> {cp.nextAction}</p>}
      {cp.resourceUrl && !compact && (
        <a className="link-btn xs row gap-1 mt-3" href={cp.resourceUrl} target="_blank" rel="noreferrer noopener" style={{ display: 'inline-flex' }}>
          <IconExternal size={12} aria-hidden="true" /> Open resource
        </a>
      )}
      <CheckpointEditDialog cp={cp} open={editing} onClose={() => setEditing(false)} />
    </article>
  );
}

function CheckpointEditDialog({ cp, open, onClose }: { cp: Checkpoint; open: boolean; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const id = useId();
  const [v, setV] = useState(cp);
  const [urlError, setUrlError] = useState('');
  useEffect(() => {
    if (open) {
      setV(cp);
      setUrlError('');
    }
  }, [open, cp]);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const u = optionalUrl.safeParse(v.resourceUrl);
    if (!u.success) return setUrlError(u.error.issues[0].message);
    store.update((d) => updateCheckpoint(d, cp.id, { position: v.position, covered: v.covered, completed: v.completed, unresolved: v.unresolved, nextAction: v.nextAction, understanding: v.understanding, resourceUrl: v.resourceUrl.trim() }));
    toast.show('Saved place updated');
    onClose();
  };
  const text = (k: 'position' | 'covered' | 'completed' | 'unresolved' | 'nextAction', label: string, rows = 2) => (
    <Field label={label} htmlFor={`${id}-${k}`}>
      {k === 'position' ? (
        <input id={`${id}-${k}`} className="input" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
      ) : (
        <textarea id={`${id}-${k}`} className="textarea" rows={rows} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
      )}
    </Field>
  );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Edit saved place"
      size="wide"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={`${id}-f`}>Save changes</Button>
        </>
      }
    >
      <form id={`${id}-f`} className="stack gap-4" onSubmit={save} noValidate>
        {text('position', 'Where I stopped')}
        <div className="form-grid">
          {text('covered', 'What I worked on', 3)}
          {text('completed', 'What I completed', 3)}
          {text('unresolved', 'What is still unresolved', 3)}
          {text('nextAction', 'What to do next', 3)}
        </div>
        {cp.topicId && (
        <fieldset>
          <legend className="field__label" style={{ marginBottom: 8 }}>Understanding</legend>
          <Segmented<Understanding>
            name={`${id}-u`}
            label="Understanding"
            value={v.understanding}
            onChange={(u) => setV({ ...v, understanding: u })}
            options={(['shaky', 'partial', 'solid'] as Understanding[]).map((u) => ({ value: u, label: UNDERSTANDING_LABEL[u] }))}
          />
        </fieldset>
        )}
        <Field label="Resource link" optional htmlFor={`${id}-url`} error={urlError}>
          <input id={`${id}-url`} className="input" type="url" value={v.resourceUrl} onChange={(e) => setV({ ...v, resourceUrl: e.target.value })} placeholder="https://" aria-invalid={!!urlError} />
        </Field>
      </form>
    </Dialog>
  );
}
