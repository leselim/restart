import { useMemo, useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link, navigate } from '../lib/router';
import { Page } from '../components/Shell';
import { Button, WorkspaceTile, EmptyState, Field, Segmented, cx, useToast } from '../components/ui';
import { IconAlert, IconCheckCircle, IconDefer, IconInfo, IconPlanner } from '../components/icons';
import { applyPlan, buildPlan, collectBacklog, type BacklogItem, type Decision } from '../lib/logic/catchup';
import { weeklyAvailableMinutes } from '../lib/logic/schedule';
import { formatDay, formatMinutes, isValidClock } from '../lib/dates';

const DECISIONS: Array<{ value: Decision; label: string }> = [
  { value: 'schedule', label: 'Keep' },
  { value: 'split', label: 'Split' },
  { value: 'defer', label: 'Defer' },
  { value: 'remove', label: 'Drop' },
];

export function CatchUp() {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const [horizon, setHorizon] = useState<'3' | '7' | '14'>('7');
  const [limitMode, setLimitMode] = useState<'availability' | 'custom'>('availability');
  const [dailyLimit, setDailyLimit] = useState('45');
  const [fallbackStart, setFallbackStart] = useState('18:30');
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [applied, setApplied] = useState<string[] | null>(null);
  const hasAvailability = db.preferences.availability.length > 0;
  const days = Number(horizon);

  // The backlog is captured once per horizon so items don't jump around while you decide.
  const backlog = useMemo(() => collectBacklog(db, days), [horizon, applied]); // eslint-disable-line react-hooks/exhaustive-deps

  const limitNum = Math.max(10, Math.min(480, Number(dailyLimit) || 0));
  const useLimit = limitMode === 'custom' || !hasAvailability;
  const plan = useMemo(
    () => buildPlan(db, backlog, decisions, { horizonDays: days, dailyLimit: useLimit ? limitNum : null, fallbackStart: isValidClock(fallbackStart) ? fallbackStart : '18:30' }),
    [db, backlog, decisions, days, useLimit, limitNum, fallbackStart],
  );

  const decide = (key: string, d: Decision) => setDecisions((x) => ({ ...x, [key]: d }));
  const fits = plan.unplaced.length === 0;
  const placedKeys = new Set(plan.placements.map((p) => p.key));
  const byDay = groupBy(plan.placements, (p) => p.date);
  const itemByKey = new Map(backlog.map((b) => [b.key, b]));
  const changes = backlog.filter((b) => (decisions[b.key] ?? 'schedule') !== 'schedule' || placedKeys.has(b.key)).length;

  const approve = () => {
    let summary: string[] = [];
    store.update((d) => {
      const r = applyPlan(d, backlog, decisions, plan);
      summary = r.summary;
      return r.db;
    });
    setApplied(summary);
    setDecisions({});
    toast.show('Your plan is updated');
  };

  if (applied) {
    return (
      <Page title="Catch-up" lead="Done. Here’s what changed.">
        <div className="card stack gap-3" style={{ maxWidth: 720 }}>
          <div className="row gap-2"><IconCheckCircle size={20} className="good-text" aria-hidden="true" /><h2>Plan updated</h2></div>
          <ul className="stack gap-2">
            {applied.map((s, i) => <li key={i} className="small">{s}</li>)}
          </ul>
          <p className="xs muted">Nothing was deleted. Missed sessions are kept in your history, marked as rescheduled, deferred or dropped.</p>
          <div className="row gap-2 mt-2 wrap">
            <Button variant="primary" onClick={() => navigate('/planner')}>Open planner</Button>
            <Button variant="outline" onClick={() => navigate('/')}>Back to overview</Button>
          </div>
        </div>
      </Page>
    );
  }

  if (backlog.length === 0) {
    return (
      <Page title="Catch-up">
        <EmptyState icon={<IconCheckCircle />} title="Nothing to catch up on" action={<Link to="/planner" className="btn btn--outline">Open planner</Link>}>
          No missed sessions, and no tasks due in the next {days} days that aren’t already planned. You’re on track.
        </EmptyState>
      </Page>
    );
  }

  return (
    <Page title="Catch-up" lead="You have options. Choose what still matters, tell RESTART how much time you really have, then approve a new plan. Nothing changes until you do.">
      <div className="split split--wide-aside catchup">
        <div className="stack gap-8">
          <section aria-labelledby="cu-1">
            <div className="section__head">
              <h2 id="cu-1"><span className="step-num">1</span> What’s unfinished</h2>
              <span className="xs muted num inline-meta"><span>{backlog.length} item{backlog.length === 1 ? '' : 's'}</span><span>{formatMinutes(backlog.reduce((s, b) => s + b.minutes, 0))}</span></span>
            </div>
            <p className="xs muted" style={{ marginTop: -6, marginBottom: 12 }}>
              Ordered by: overdue first, then nearest due date, importance, how many topics it unlocks, and when it was first planned. Prerequisites come before the topics that depend on them.
            </p>
            <ol className="backlog">
              {backlog.map((b, i) => (
                <BacklogRow key={b.key} item={b} rank={i + 1} decision={decisions[b.key] ?? 'schedule'} onDecide={(d) => decide(b.key, d)} unplaced={plan.unplaced.find((u) => u.key === b.key)?.reason} />
              ))}
            </ol>
          </section>

          <section aria-labelledby="cu-2">
            <div className="section__head">
              <h2 id="cu-2"><span className="step-num">2</span> Time you actually have</h2>
            </div>
            <div className="stack gap-4">
              <fieldset>
                <legend className="field__label" style={{ marginBottom: 8 }}>Plan over the next</legend>
                <Segmented name="cu-h" label="Planning window" value={horizon} onChange={(v) => { setHorizon(v); }} options={[{ value: '3', label: '3 days' }, { value: '7', label: '7 days' }, { value: '14', label: '14 days' }]} />
              </fieldset>
              {hasAvailability ? (
                <fieldset>
                  <legend className="field__label" style={{ marginBottom: 8 }}>Daily time</legend>
                  <Segmented
                    name="cu-l"
                    label="Daily time"
                    value={limitMode}
                    onChange={setLimitMode}
                    options={[{ value: 'availability', label: `My usual times (${formatMinutes(weeklyAvailableMinutes(db.preferences.availability))}/week)` }, { value: 'custom', label: 'Less than usual' }]}
                  />
                </fieldset>
              ) : (
                <div className="notice notice--info">
                  <IconInfo aria-hidden="true" />
                  <div className="notice__body">
                    You haven’t set your usual working times, so tell us roughly how much you have each day. <Link to="/settings" className="link-btn">Set your availability</Link> for better plans.
                  </div>
                </div>
              )}
              {useLimit && (
                <div className="form-grid">
                  <Field label="Minutes per day, at most" htmlFor="cu-min" hint="Be honest. A plan you can keep beats an ambitious one.">
                    <input id="cu-min" className="input num" type="number" min={10} max={480} step={5} value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} />
                  </Field>
                  {!hasAvailability && (
                    <Field label="Usual start time" htmlFor="cu-start">
                      <input id="cu-start" className="input" type="time" value={fallbackStart} onChange={(e) => setFallbackStart(e.target.value)} />
                    </Field>
                  )}
                </div>
              )}
              <CapacityBar workload={plan.workloadMinutes} capacity={plan.capacityMinutes} />
            </div>
          </section>
        </div>

        <aside className="aside-sticky" aria-labelledby="cu-3">
          <div className="card plan-card">
            <h2 id="cu-3"><span className="step-num">3</span> Proposed plan</h2>
            {fits ? (
              <p className="small good-text mt-2 row gap-2"><IconCheckCircle size={15} aria-hidden="true" /> Everything you kept fits in your time.</p>
            ) : (
              <div className="notice notice--warn mt-3" role="status">
                <IconAlert aria-hidden="true" />
                <div className="notice__body">
                  <p className="notice__title">{plan.unplaced.length} item{plan.unplaced.length === 1 ? '' : 's'} won’t fit</p>
                  <p>RESTART won’t pretend you have extra hours. Choose a trade-off:</p>
                  <ul className="stack gap-2 mt-2">
                    {plan.suggestions.map((s) => (
                      <li key={s.deferKey}>
                        <button type="button" className="link-btn" onClick={() => decide(s.deferKey, 'defer')}>{s.text}</button>
                      </li>
                    ))}
                    <li className="xs">Or split, defer or drop items in step 1, or plan over a longer window.</li>
                  </ul>
                </div>
              </div>
            )}

            <div className="plan-days mt-4">
              {Object.keys(byDay).length === 0 && <p className="small muted">Nothing scheduled yet.</p>}
              {Object.entries(byDay).map(([date, ps]) => (
                <div key={date} className="plan-day">
                  <p className="plan-day__date">{formatDay(date)}</p>
                  <ul className="stack gap-1">
                    {ps.map((p) => {
                      const item = itemByKey.get(p.key);
                      const workspace = db.workspaces.find((c) => c.id === item?.workspaceId);
                      return (
                        <li key={p.key + p.part} className="plan-slot">
                          <span className="num xs plan-slot__time">{p.start}</span>
                          <span className="grow small truncate">{p.title}</span>
                          <span className="xs muted num">{formatMinutes(p.minutes)}</span>
                          {workspace && <WorkspaceTile workspace={workspace} size="sm" />}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>

            <div className="stack gap-2 mt-4">
              <Button variant="primary" size="lg" block onClick={approve} disabled={changes === 0}>
                Approve plan
              </Button>
              <p className="xs muted" style={{ textAlign: 'center' }}>
                Missed sessions are kept in history. Items that don’t fit stay as they are.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </Page>
  );
}

function BacklogRow({ item, rank, decision, onDecide, unplaced }: { item: BacklogItem; rank: number; decision: Decision; onDecide: (d: Decision) => void; unplaced?: string }) {
  const db = useDb();
  const workspace = db.workspaces.find((c) => c.id === item.workspaceId);
  return (
    <li className={cx('backlog-row', (decision === 'defer' || decision === 'remove') && 'is-muted')}>
      <span className="backlog-row__rank num" aria-hidden="true">{rank}</span>
      <div className="grow stack gap-2" style={{ minWidth: 0 }}>
        <div className="row gap-2 wrap">
          {workspace && <WorkspaceTile workspace={workspace} size="sm" dark />}
          <div className="grow" style={{ minWidth: 160 }}>
            <p className="strong small">{item.title}</p>
            <p className="xs muted inline-meta"><span>{item.kind === 'entry' ? 'Missed session' : 'Task'}</span><span>{formatMinutes(item.minutes)}</span>{workspace && <span>{workspace.code}</span>}</p>
          </div>
        </div>
        <ul className="reasons" aria-label="Why it ranks here">
          {item.reasons.map((r) => <li key={r}>{r}</li>)}
        </ul>
        {unplaced && (decision === 'schedule' || decision === 'split') && (
          <p className="xs warn-text row gap-1"><IconAlert size={12} aria-hidden="true" /> {unplaced}</p>
        )}
      </div>
      <Segmented<Decision> name={`d-${item.key}`} label={`What to do with ${item.title}`} value={decision} onChange={onDecide} options={DECISIONS} />
    </li>
  );
}

function CapacityBar({ workload, capacity }: { workload: number; capacity: number }) {
  const over = workload > capacity;
  const pct = capacity ? Math.min(100, (workload / capacity) * 100) : 100;
  return (
    <div className="capacity" role="img" aria-label={`Work kept: ${formatMinutes(workload)}. Free time: ${formatMinutes(capacity)}.`}>
      <div className="row between small">
        <span><span className="strong num">{formatMinutes(workload)}</span> <span className="muted">to fit</span></span>
        <span><span className="strong num">{formatMinutes(capacity)}</span> <span className="muted">free time</span></span>
      </div>
      <div className={cx('capacity__bar', over && 'is-over')}>
        <span style={{ width: `${pct}%` }} />
      </div>
      {over && <p className="xs warn-text row gap-1"><IconDefer size={12} aria-hidden="true" /> {formatMinutes(workload - capacity)} more than your free time. Something has to move.</p>}
      <p className="xs muted row gap-1"><IconPlanner size={12} aria-hidden="true" /> Free time = your availability, minus what’s already planned and the part of today that has passed.</p>
    </div>
  );
}

function groupBy<T>(xs: T[], key: (x: T) => string): Record<string, T[]> {
  return xs.reduce<Record<string, T[]>>((acc, x) => {
    (acc[key(x)] ||= []).push(x);
    return acc;
  }, {});
}
