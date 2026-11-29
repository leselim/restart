import { useEffect, useRef, useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { navigate } from '../lib/router';
import { Page } from '../components/Shell';
import { AvailabilityEditor, availabilityValid } from '../components/AvailabilityEditor';
import { Button, Field, Segmented, useConfirm, useToast } from '../components/ui';
import { IconClose, IconDownload, IconKeyboard, IconRefresh, IconStorage, IconTrash, IconUpload } from '../components/icons';
import { updatePreferences } from '../lib/data/mutations';
import { emptyDatabase } from '../lib/data/schema';
import { buildSampleData, hasSampleData, sampleDatabase, withoutSample } from '../lib/data/sample';
import type { Preferences } from '../lib/types';

export function Settings() {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const [p, setP] = useState<Preferences>(db.preferences);
  const [goal, setGoal] = useState('');
  const [importError, setImportError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => setP(db.preferences), [db.preferences]);

  const dirty = JSON.stringify(p) !== JSON.stringify(db.preferences);
  const validAvail = availabilityValid(p.availability);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validAvail) {
      toast.show('Fix the highlighted times first.', { tone: 'error' });
      return;
    }
    store.update((d) => updatePreferences(d, { ...p, displayName: p.displayName.trim().slice(0, 40), workingOn: p.workingOn.trim().slice(0, 120) }));
    toast.show('Settings saved');
  };

  const exportData = () => {
    const json = store.repo.exportJson(db);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `restart-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.show('Backup downloaded');
  };

  const importData = async (file: File) => {
    setImportError('');
    if (file.size > 5_000_000) return setImportError('That file is larger than 5 MB, so it is probably not a RESTART backup.');
    const text = await file.text();
    const r = store.repo.importJson(text);
    if (!r.ok) return setImportError(r.error);
    const ok = await confirm({
      title: 'Replace your workspace with this backup?',
      body: `It contains ${r.db.workspaces.length} workspace${r.db.workspaces.length === 1 ? '' : 's'}, ${r.db.topics.length} topics and ${r.db.checkpoints.length} checkpoints.${r.problems.length ? ` Some records could not be read and will be skipped (${r.problems.join('; ')}).` : ''} Your current data will be replaced, so export it first if you want to keep it.`,
      confirmLabel: 'Replace and import',
      danger: true,
    });
    if (!ok) return;
    store.replace({ ...r.db, activeSession: null, preferences: { ...r.db.preferences, onboarded: true } });
    toast.show('Backup imported');
  };

  const removeSample = async () => {
    const ok = await confirm({ title: 'Remove sample data?', body: 'The sample workspaces, checkpoints, tasks, thoughts and schedule will be removed. Anything you created yourself stays.', confirmLabel: 'Remove sample data' });
    if (!ok) return;
    store.update(withoutSample);
    toast.show('Sample data removed');
  };

  const resetSample = async () => {
    const ok = await confirm({ title: 'Reset sample data?', body: 'Sample records go back to their original state, with dates relative to today. Your own data stays as it is.', confirmLabel: 'Reset sample data' });
    if (!ok) return;
    store.update((d) => {
      const clean = withoutSample(d);
      const s = buildSampleData();
      return {
        ...clean,
        workspaces: [...s.workspaces, ...clean.workspaces],
        sections: [...s.sections, ...clean.sections],
        topics: [...s.topics, ...clean.topics],
        checkpoints: [...s.checkpoints, ...clean.checkpoints],
        sessions: [...s.sessions, ...clean.sessions],
        tasks: [...s.tasks, ...clean.tasks],
        thoughts: [...s.thoughts, ...clean.thoughts],
        schedule: [...s.schedule, ...clean.schedule],
        deadlines: [...s.deadlines, ...clean.deadlines],
        reflections: [...s.reflections, ...clean.reflections],
        meta: { ...clean.meta, sampleLoaded: true },
        preferences: clean.preferences.availability.length ? clean.preferences : { ...clean.preferences, availability: sampleDatabase().preferences.availability },
      };
    });
    toast.show('Sample data reset');
  };

  const clearAll = async () => {
    const ok = await confirm({ title: 'Clear all data?', body: 'Every workspace, topic, checkpoint, session, task, thought and setting is deleted from this browser. This cannot be undone. Export a backup first if you might need it.', confirmLabel: 'Delete everything', danger: true });
    if (!ok) return;
    store.replace(emptyDatabase());
    toast.show('All data cleared');
    navigate('/');
  };

  return (
    <Page title="Settings" lead="Your profile, working rhythm and data.">
      <form onSubmit={save} className="settings">
        <section className="settings__section" aria-labelledby="st-prof">
          <div>
            <h2 id="st-prof">Profile</h2>
            <p className="small muted">Only your first name is used, in greetings.</p>
          </div>
          <div className="stack gap-4">
            <div className="form-grid">
              <Field label="Display name" htmlFor="st-name">
                <input id="st-name" className="input" value={p.displayName} maxLength={40} onChange={(e) => setP({ ...p, displayName: e.target.value })} autoComplete="given-name" />
              </Field>
              <Field label="What you’re working on" htmlFor="st-working" optional>
                <input id="st-working" className="input" value={p.workingOn} maxLength={120} onChange={(e) => setP({ ...p, workingOn: e.target.value })} />
              </Field>
            </div>
            <Field label="Goals" optional htmlFor="st-goal">
              <div className="chips">
                {p.goals.map((g) => (
                  <span key={g} className="chip" style={{ paddingRight: 6 }}>
                    {g}
                    <button type="button" className="icon-btn icon-btn--sm icon-btn--plain" style={{ width: 22, height: 22 }} aria-label={`Remove goal ${g}`} onClick={() => setP({ ...p, goals: p.goals.filter((x) => x !== g) })}>
                      <IconClose aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="row gap-2">
                <input id="st-goal" className="input" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Add a goal" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (goal.trim() && !p.goals.includes(goal.trim())) setP({ ...p, goals: [...p.goals, goal.trim().slice(0, 80)] }); setGoal(''); } }} />
                <Button variant="outline" onClick={() => { if (goal.trim() && !p.goals.includes(goal.trim())) setP({ ...p, goals: [...p.goals, goal.trim().slice(0, 80)] }); setGoal(''); }}>Add</Button>
              </div>
            </Field>
          </div>
        </section>

        <section className="settings__section" aria-labelledby="st-rhythm">
          <div>
            <h2 id="st-rhythm">Working rhythm</h2>
            <p className="small muted">Your usual working times. The planner and catch-up only ever schedule inside them.</p>
          </div>
          <div className="stack gap-5">
            <AvailabilityEditor value={p.availability} onChange={(availability) => setP({ ...p, availability })} weekStartsOn={p.weekStartsOn} />
            <div className="form-grid">
              <Field label="Usual session length" htmlFor="st-len" hint="Used when planning sessions.">
                <select id="st-len" className="select" value={p.sessionMinutes} onChange={(e) => setP({ ...p, sessionMinutes: Number(e.target.value) })}>
                  {[20, 25, 30, 45, 60, 75, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </Field>
              <Field label="Default focus timer" htmlFor="st-timer">
                <select id="st-timer" className="select" value={p.focusTimerMinutes} onChange={(e) => setP({ ...p, focusTimerMinutes: Number(e.target.value) })}>
                  <option value={0}>Off</option>
                  {[15, 20, 25, 30, 45, 50, 60, 90].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </Field>
            </div>
            <fieldset>
              <legend className="field__label" style={{ marginBottom: 8 }}>Week starts on</legend>
              <Segmented name="st-ws" label="Week starts on" value={String(p.weekStartsOn) as '0' | '1'} onChange={(v) => setP({ ...p, weekStartsOn: Number(v) as 0 | 1 })} options={[{ value: '1', label: 'Monday' }, { value: '0', label: 'Sunday' }]} />
            </fieldset>
          </div>
        </section>

        <section className="settings__section" aria-labelledby="st-app">
          <div>
            <h2 id="st-app">Appearance</h2>
            <p className="small muted">One carefully tuned light theme. Motion is kept small and purposeful.</p>
          </div>
          <fieldset>
            <legend className="field__label" style={{ marginBottom: 8 }}>Motion</legend>
            <Segmented name="st-motion" label="Motion" value={p.reduceMotion} onChange={(v) => setP({ ...p, reduceMotion: v })} options={[{ value: 'system', label: 'Follow my device' }, { value: 'reduce', label: 'Reduce motion' }]} />
          </fieldset>
        </section>

        <div className="settings__save">
          <span className="xs muted" role="status">{dirty ? 'You have unsaved changes' : 'All changes saved'}</span>
          <Button type="submit" variant="primary" disabled={!dirty}>Save settings</Button>
        </div>
      </form>

      <section className="settings__section mt-8" aria-labelledby="st-data">
        <div>
          <h2 id="st-data">Your data</h2>
          <p className="small muted">Where it lives and how to move it.</p>
        </div>
        <div className="stack gap-4">
          <div className="notice notice--info">
            <IconStorage aria-hidden="true" />
            <div className="notice__body">
              <p className="notice__title">Stored only in this browser</p>
              <p>RESTART saves to this browser’s local storage on this device. There is no account and nothing is sent to a server, so it does not sync between devices. Clearing your browser data removes it, so export a backup now and then.</p>
            </div>
          </div>
          <details className="small">
            <summary className="link-btn">Before this is used by many people</summary>
            <ul className="stack gap-1 mt-2 muted">
              <li>Sign-in and sync across devices would need a server. Neither exists yet.</li>
              <li>Browser storage can be cleared by the browser, so regular backups matter.</li>
              <li>Notifications and calendar import are not built.</li>
              <li>The upgrade from the first version keeps a copy of your original data in this browser.</li>
            </ul>
          </details>
          <div className="row gap-2 wrap">
            <Button variant="outline" onClick={exportData}><IconDownload aria-hidden="true" /> Export backup (.json)</Button>
            <Button variant="outline" onClick={() => fileRef.current?.click()}><IconUpload aria-hidden="true" /> Import backup</Button>
            <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; if (f) importData(f); e.target.value = ''; }} />
          </div>
          {importError && <p className="field__error" role="alert">{importError}</p>}
          <hr />
          <div className="row gap-2 wrap">
            {hasSampleData(db) ? (
              <>
                <Button variant="outline" onClick={removeSample}><IconTrash aria-hidden="true" /> Remove sample data</Button>
                <Button variant="ghost" onClick={resetSample}><IconRefresh aria-hidden="true" /> Reset sample data</Button>
              </>
            ) : (
              <Button variant="outline" onClick={resetSample}><IconRefresh aria-hidden="true" /> Add sample data</Button>
            )}
            <Button variant="ghost" onClick={() => { store.update((d) => updatePreferences(d, { onboarded: false })); navigate('/'); }}>Run setup again</Button>
          </div>
          <hr />
          <div>
            <Button variant="danger-ghost" onClick={clearAll}><IconTrash aria-hidden="true" /> Clear all data…</Button>
          </div>
        </div>
      </section>

      <section className="settings__section mt-8" aria-labelledby="st-keys">
        <div>
          <h2 id="st-keys" className="row gap-2"><IconKeyboard size={18} aria-hidden="true" /> Shortcuts</h2>
          <p className="small muted">Every shortcut also has a visible button.</p>
        </div>
        <dl className="meta">
          <dt><kbd>N</kbd></dt><dd>Park a thought</dd>
          <dt><kbd>/</kbd> or <kbd>Ctrl</kbd> <kbd>K</kbd></dt><dd>Search</dd>
          <dt><kbd>Esc</kbd></dt><dd>Close a dialog or menu</dd>
          <dt><kbd>←</kbd> <kbd>→</kbd></dt><dd>Read the focus-time chart day by day</dd>
        </dl>
      </section>
    </Page>
  );
}
