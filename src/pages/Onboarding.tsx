import { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { navigate } from '../lib/router';
import { LogoMark, Wordmark } from '../components/Logo';
import { AvailabilityEditor, availabilityValid } from '../components/AvailabilityEditor';
import { Button, Field, IconButton, Progress } from '../components/ui';
import { IconArrowLeft, IconArrowRight, IconClose, IconPlus } from '../components/icons';
import { parseTopicLines, TINTS } from '../components/forms/WorkspaceForm';
import { addTopic, createWorkspace, deriveCode, updatePreferences } from '../lib/data/mutations';
import { sampleDatabase } from '../lib/data/sample';
import type { AvailabilityWindow } from '../lib/types';
import { uid } from '../lib/id';

const GOAL_PRESETS = ['Pass an exam', 'Finish a workspace', 'Build a habit', 'Learn for work', 'Catch up on missed work', 'Learn a new skill'];

interface DraftWorkspace {
  id: string;
  title: string;
  topics: string;
}

const STEPS = ['About you', 'Goals', 'Working rhythm', 'Workspaces'] as const;

export function Onboarding() {
  const store = useStore();
  const [step, setStep] = useState(-1); // -1 = welcome
  const [name, setName] = useState('');
  const [studying, setStudying] = useState('');
  const [goals, setGoals] = useState<string[]>([]);
  const [customGoal, setCustomGoal] = useState('');
  const [availability, setAvailability] = useState<AvailabilityWindow[]>([
    { id: uid('av'), weekday: 1, start: '18:30', end: '19:30' },
    { id: uid('av'), weekday: 3, start: '18:30', end: '19:30' },
    { id: uid('av'), weekday: 6, start: '09:00', end: '10:30' },
  ]);
  const [sessionMinutes, setSessionMinutes] = useState(45);
  const [workspaces, setWorkspaces] = useState<DraftWorkspace[]>([{ id: uid('dc'), title: '', topics: '' }]);
  const [error, setError] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
    setError('');
  }, [step]);

  const finish = (withWorkspaces: boolean) => {
    store.update((d) => {
      let next = updatePreferences(d, {
        displayName: name.trim().slice(0, 40),
        workingOn: studying.trim().slice(0, 120),
        goals,
        availability: availabilityValid(availability) ? availability : [],
        sessionMinutes,
        onboarded: true,
      });
      if (withWorkspaces) {
        workspaces
          .filter((c) => c.title.trim())
          .forEach((c, i) => {
            const lines = parseTopicLines(c.topics);
            const { db: withWorkspace, workspace, section } = createWorkspace(next, { title: c.title.trim().slice(0, 80), kind: lines.length ? 'learning' : 'general', code: deriveCode(c.title), description: '', tint: TINTS[(next.workspaces.length + i) % TINTS.length].value });
            next = section ? lines.reduce((acc, t) => addTopic(acc, workspace.id, { title: t.title, position: t.position, sectionId: section.id }).db, withWorkspace) : withWorkspace;
          });
      }
      return next;
    });
    navigate('/', { replace: true });
  };

  const loadSample = () => {
    store.replace(sampleDatabase());
    navigate('/', { replace: true });
  };

  const startEmpty = () => {
    store.update((d) => updatePreferences(d, { onboarded: true }));
    navigate('/', { replace: true });
  };

  const next = () => {
    if (step === 2 && !availabilityValid(availability)) return setError('One of your working times ends before it starts.');
    if (step === STEPS.length - 1) return finish(true);
    setStep((s) => s + 1);
  };

  if (step === -1) {
    return (
      <div className="onboard">
        <div className="onboard__card onboard__card--welcome enter">
          <div className="row gap-3">
            <span className="rail__logo" style={{ margin: 0, width: 44, height: 44 }} aria-hidden="true"><LogoMark size={24} /></span>
            <Wordmark className="wordmark--lg" />
          </div>
          <h1 ref={headingRef} tabIndex={-1} className="onboard__headline">
            You can fall <span className="serif-pill">behind</span> without losing your place
          </h1>
          <p className="onboard__lead">
            RESTART remembers exactly where you stopped in every workspace, keeps stray thoughts out of your way, and helps you rebuild a realistic plan when life gets in the way. No streaks, no guilt.
          </p>
          <div className="row gap-2 wrap mt-6">
            <Button variant="primary" size="lg" onClick={() => setStep(0)}>
              Set up my workspace <IconArrowRight aria-hidden="true" />
            </Button>
            <Button variant="outline" size="lg" onClick={loadSample}>Explore with sample data</Button>
          </div>
          <p className="xs muted mt-4">
            Takes about two minutes. Everything is optional and editable later. Data stays in this browser. <button type="button" className="link-btn" onClick={startEmpty}>Start with an empty workspace</button>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="onboard">
      <div className="onboard__card enter" key={step}>
        <div className="onboard__top">
          <div className="row gap-2">
            <span className="rail__logo" style={{ margin: 0, width: 34, height: 34, borderRadius: 10 }} aria-hidden="true"><LogoMark size={18} /></span>
            <Wordmark />
          </div>
          <span className="xs muted num">Step {step + 1} of {STEPS.length}</span>
        </div>
        <Progress value={(step + 1) / STEPS.length} label="Setup progress" />

        <h1 ref={headingRef} tabIndex={-1} className="onboard__title">
          {['First, a little about you', 'What are you working towards?', 'When do you usually have time?', 'What are you working on?'][step]}
        </h1>
        <p className="onboard__lead small">
          {[
            'Used for greetings only. Skip anything you like.',
            'Pick any that fit. They help you remember why, on the harder weeks.',
            'Plans and catch-up only ever use these times. RESTART never assumes you have more time.',
            'Add a workspace and paste its topics, one per line. Add “ @ where you are” if you’ve already started.',
          ][step]}
        </p>

        <div className="onboard__body">
          {step === 0 && (
            <div className="stack gap-4">
              <Field label="What should we call you?" htmlFor="ob-name" optional>
                <input id="ob-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name" />
              </Field>
              <Field label="What are you working on?" htmlFor="ob-study" optional hint="e.g. A job search, a website, Python">
                <input id="ob-study" className="input" value={studying} onChange={(e) => setStudying(e.target.value)} maxLength={120} />
              </Field>
            </div>
          )}

          {step === 1 && (
            <div className="stack gap-4">
              <div className="chips" role="group" aria-label="Goals">
                {[...GOAL_PRESETS, ...goals.filter((g) => !GOAL_PRESETS.includes(g))].map((g) => (
                  <button key={g} type="button" className="chip" aria-pressed={goals.includes(g)} onClick={() => setGoals((x) => (x.includes(g) ? x.filter((y) => y !== g) : [...x, g]))}>
                    {g}
                  </button>
                ))}
              </div>
              <form className="row gap-2" onSubmit={(e) => { e.preventDefault(); const g = customGoal.trim().slice(0, 80); if (g && !goals.includes(g)) setGoals([...goals, g]); setCustomGoal(''); }}>
                <label className="sr-only" htmlFor="ob-goal">Your own goal</label>
                <input id="ob-goal" className="input" value={customGoal} onChange={(e) => setCustomGoal(e.target.value)} placeholder="Or write your own" />
                <Button type="submit" variant="outline" disabled={!customGoal.trim()}>Add</Button>
              </form>
            </div>
          )}

          {step === 2 && (
            <div className="stack gap-5">
              <AvailabilityEditor value={availability} onChange={setAvailability} />
              <Field label="A typical session lasts" htmlFor="ob-len">
                <select id="ob-len" className="select" value={sessionMinutes} onChange={(e) => setSessionMinutes(Number(e.target.value))} style={{ maxWidth: 220 }}>
                  {[20, 25, 30, 45, 60, 75, 90].map((m) => <option key={m} value={m}>{m} minutes</option>)}
                </select>
              </Field>
              {error && <p className="field__error" role="alert">{error}</p>}
            </div>
          )}

          {step === 3 && (
            <div className="stack gap-5">
              {workspaces.map((c, i) => (
                <div key={c.id} className="onboard__course">
                  <div className="row gap-2">
                    <Field label={`Workspace ${i + 1}`} htmlFor={`${c.id}-t`} className="grow">
                      <input id={`${c.id}-t`} className="input" value={c.title} onChange={(e) => setWorkspaces(workspaces.map((x) => (x.id === c.id ? { ...x, title: e.target.value } : x)))} placeholder="e.g. Programming Fundamentals" />
                    </Field>
                    {workspaces.length > 1 && (
                      <IconButton label={`Remove workspace ${i + 1}`} size="sm" tone="plain" onClick={() => setWorkspaces(workspaces.filter((x) => x.id !== c.id))} style={{ marginTop: 26 }}>
                        <IconClose aria-hidden="true" />
                      </IconButton>
                    )}
                  </div>
                  <Field label="Topics" optional htmlFor={`${c.id}-tp`}>
                    <textarea id={`${c.id}-tp`} className="textarea" rows={4} value={c.topics} onChange={(e) => setWorkspaces(workspaces.map((x) => (x.id === c.id ? { ...x, topics: e.target.value } : x)))} placeholder={'Variables and types\nLoops @ Exercise 4\nFunctions'} />
                  </Field>
                </div>
              ))}
              {workspaces.length < 5 && (
                <Button variant="ghost" onClick={() => setWorkspaces([...workspaces, { id: uid('dc'), title: '', topics: '' }])} style={{ alignSelf: 'flex-start' }}>
                  <IconPlus aria-hidden="true" /> Another workspace
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="onboard__foot">
          <Button variant="ghost" onClick={() => setStep((s) => s - 1)}>
            <IconArrowLeft aria-hidden="true" /> Back
          </Button>
          <div className="row gap-2">
            {step === STEPS.length - 1 ? (
              <Button variant="outline" onClick={() => finish(false)}>Skip for now</Button>
            ) : (
              <Button variant="ghost" onClick={() => { if (step === 2 && !availabilityValid(availability)) setAvailability([]); setStep((s) => s + 1); }}>Skip</Button>
            )}
            <Button variant="primary" onClick={next}>
              {step === STEPS.length - 1 ? 'Finish setup' : 'Continue'} <IconArrowRight aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
