import { useEffect, useId, useState } from 'react';
import { useDb, useStore } from '../../lib/store';
import { saveCheckpoint } from '../../lib/data/mutations';
import { Button, Dialog, Field, useToast } from '../ui';

interface Props {
  open: boolean;
  onClose: () => void;
  workspaceId?: string | null;
  taskId?: string | null;
  topicId?: string | null;
}

const BLANK = { covered: '', completed: '', unresolved: '', position: '', nextAction: '' };

/**
 * Save your place without running a timed focus session. Every field is optional,
 * so it takes a few seconds and never becomes another chore.
 */
export function PlaceDialog({ open, onClose, workspaceId = null, taskId = null, topicId = null }: Props) {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const id = useId();
  const [ws, setWs] = useState('');
  const [task, setTask] = useState('');
  const [v, setV] = useState(BLANK);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setWs(workspaceId ?? '');
    setTask(taskId ?? '');
    setV(BLANK);
    setError('');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const workspaces = db.workspaces.filter((w) => !w.archived);
  const tasks = db.tasks.filter((t) => t.status === 'open' && ws && t.workspaceId === ws);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = saveCheckpoint(store.get(), { workspaceId: ws || null, taskId: task || null, topicId, ...v });
    if (!r) {
      setError('Add a line or two so there is something to come back to.');
      return;
    }
    store.update(() => r.db);
    toast.show('Place saved');
    onClose();
  };

  const area = (k: keyof typeof BLANK, label: string, rows = 2, placeholder = '') => (
    <Field label={label} optional htmlFor={`${id}-${k}`}>
      {k === 'position' ? (
        <input id={`${id}-${k}`} className="input" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} placeholder={placeholder} />
      ) : (
        <textarea id={`${id}-${k}`} className="textarea" rows={rows} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} placeholder={placeholder} />
      )}
    </Field>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Save your place"
      description="A few words now will save you the effort of remembering later."
      size="wide"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={`${id}-f`}>Save place</Button>
        </>
      }
    >
      <form id={`${id}-f`} className="stack gap-4" onSubmit={submit} noValidate>
        {!workspaceId && (
          <div className="form-grid">
            <Field label="Workspace" optional htmlFor={`${id}-ws`}>
              <select id={`${id}-ws`} className="select" value={ws} onChange={(e) => { setWs(e.target.value); setTask(''); }}>
                <option value="">No workspace</option>
                {workspaces.map((w) => <option key={w.id} value={w.id}>{w.title}</option>)}
              </select>
            </Field>
            {tasks.length > 0 && (
              <Field label="Task" optional htmlFor={`${id}-task`}>
                <select id={`${id}-task`} className="select" value={task} onChange={(e) => setTask(e.target.value)}>
                  <option value="">No task</option>
                  {tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </Field>
            )}
          </div>
        )}
        {area('covered', 'What I worked on', 2)}
        {area('completed', 'What I completed', 2, 'e.g. Sent the proposal')}
        {area('unresolved', 'What is still unresolved', 2, 'e.g. Waiting for finance to confirm the wording')}
        <div className="form-grid">
          {area('position', 'Where I stopped', 2, 'e.g. Finished the homepage layout')}
          {area('nextAction', 'What I should do next', 2)}
        </div>
        {error && <p className="field__error" role="alert">{error}</p>}
      </form>
    </Dialog>
  );
}
