import { useState } from 'react';
import { useDb, useStore } from '../lib/store';
import { Link, navigate, useLocation } from '../lib/router';
import { Page } from '../components/Shell';
import { EntryDialog, type EntryDraft } from '../components/forms/EntryDialog';
import { Button, WorkspaceTile, Dialog, EmptyState, IconButton, Menu, Segmented, cx, useConfirm, useToast } from '../components/ui';
import {
  IconCalendarPlus,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconDefer,
  IconEdit,
  IconFlag,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconMinus as IconSkip,
  IconTrash,
} from '../components/icons';
import { addScheduleEntries, deleteScheduleEntry, updateScheduleEntry } from '../lib/data/mutations';
import { derivedStatus, freeSlotsForDate, proposeWeek, suggestSlot, toEntry, windowsForDate, type DerivedStatus, type ProposedEntry } from '../lib/logic/schedule';
import { sessionLink } from '../lib/logic/insights';
import { addDays, formatDay, formatMinutes, minutesToClock, parseLocalDate, startOfWeek, today, weekDates } from '../lib/dates';
import type { ScheduleEntry } from '../lib/types';

const STATUS_TEXT: Record<DerivedStatus, string> = {
  planned: 'Planned',
  in_progress: 'Now',
  completed: 'Done',
  missed: 'Missed',
  skipped: 'Dropped',
  deferred: 'Deferred',
  rescheduled: 'Rescheduled',
};

export function Planner() {
  const db = useDb();
  const store = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const { query } = useLocation();
  const [view, setView] = useState<'week' | 'day'>(query.get('view') === 'day' ? 'day' : 'week');
  const [anchor, setAnchor] = useState(today());
  const [dialog, setDialog] = useState<{ entry?: ScheduleEntry; draft?: Partial<EntryDraft> } | null>(null);
  const [detail, setDetail] = useState<ScheduleEntry | null>(null);
  const [proposal, setProposal] = useState<ProposedEntry[] | null>(null);
  const now = new Date();
  const t = today(now);

  const weekStart = startOfWeek(anchor, db.preferences.weekStartsOn);
  const dates = view === 'week' ? weekDates(weekStart) : [anchor];
  const archived = new Set(db.workspaces.filter((c) => c.archived).map((c) => c.id));
  const visible = (e: ScheduleEntry) => e.status !== 'rescheduled' && !(e.workspaceId && archived.has(e.workspaceId));
  const entriesOn = (date: string) => db.schedule.filter((e) => e.date === date && visible(e) && e.status !== 'deferred').sort((a, b) => a.start.localeCompare(b.start));
  const deferred = db.schedule.filter((e) => e.status === 'deferred' && visible(e));

  const weekEntries = weekDates(weekStart).flatMap(entriesOn);
  const plannedMin = weekEntries.filter((e) => e.status === 'planned' || e.status === 'completed').reduce((s, e) => s + e.durationMinutes, 0);
  const doneMin = weekEntries.filter((e) => e.status === 'completed').reduce((s, e) => s + e.durationMinutes, 0);
  const missedCount = weekEntries.filter((e) => derivedStatus(e, now) === 'missed').length;
  const availMin = weekDates(weekStart).reduce((s, d) => s + windowsForDate(db.preferences.availability, d).reduce((x, w) => x + w.end - w.start, 0), 0);

  const shift = (dir: -1 | 1) => setAnchor((a) => addDays(a, dir * (view === 'week' ? 7 : 1)));

  const fillWeek = () => {
    const from = dates.filter((d) => d >= t);
    const p = proposeWeek(db, from, now);
    if (!db.preferences.availability.length) {
      toast.show('Set your usual working times in Settings first.', { tone: 'error', action: { label: 'Settings', run: () => navigate('/settings') } });
      return;
    }
    if (!p.length) {
      toast.show('No free time left in this view, or nothing left to plan.');
      return;
    }
    setProposal(p);
  };

  const setStatus = (e: ScheduleEntry, status: ScheduleEntry['status'], msg: string) => {
    store.update((d) => updateScheduleEntry(d, e.id, { status }));
    toast.show(msg, { action: { label: 'Undo', run: () => store.update((d) => updateScheduleEntry(d, e.id, { status: e.status })) } });
    setDetail(null);
  };

  const remove = async (e: ScheduleEntry) => {
    const ok = await confirm({ title: 'Delete this planned session?', body: `“${e.title}” on ${formatDay(e.date)} at ${e.start} will be removed from your planner.`, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    store.update((d) => deleteScheduleEntry(d, e.id));
    setDetail(null);
    toast.show('Session removed');
  };

  return (
    <Page
      title="Planner"
      actions={
        <>
          <Menu
            label="Planner options"
            items={[
              { label: 'Fill free time from my availability', icon: <IconRefresh />, onSelect: fillWeek },
              { label: 'Catch-up mode', icon: <IconDefer />, onSelect: () => navigate('/catch-up') },
            ]}
          />
          <Button variant="primary" onClick={() => setDialog({ draft: nextDraft(db, anchor, now) })}>
            <IconPlus aria-hidden="true" /> Plan session
          </Button>
        </>
      }
    >
      <div className="planner-bar">
        <div className="row gap-2">
          <IconButton label={view === 'week' ? 'Previous week' : 'Previous day'} onClick={() => shift(-1)}>
            <IconChevronLeft aria-hidden="true" />
          </IconButton>
          <IconButton label={view === 'week' ? 'Next week' : 'Next day'} onClick={() => shift(1)}>
            <IconChevronRight aria-hidden="true" />
          </IconButton>
          <h2 className="planner-bar__title" aria-live="polite">
            {view === 'week' ? `${formatDay(weekStart, { withWeekday: false })} – ${formatDay(addDays(weekStart, 6), { withWeekday: false })}` : formatDay(anchor)}
          </h2>
          {anchor !== t && (
            <Button size="sm" variant="outline" onClick={() => setAnchor(t)}>Today</Button>
          )}
        </div>
        <Segmented name="pl-view" label="View" value={view} onChange={setView} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }]} />
      </div>

      <dl className="planner-stats">
        <div><dt>Planned</dt><dd className="num">{formatMinutes(plannedMin)}</dd></div>
        <div><dt>Completed</dt><dd className="num">{formatMinutes(doneMin)}</dd></div>
        <div><dt>Available</dt><dd className="num">{availMin ? formatMinutes(availMin) : <Link to="/settings" className="link-btn">Set times</Link>}</dd></div>
        <div><dt>Missed</dt><dd className="num">{missedCount}{missedCount > 0 && <Link to="/catch-up" className="link-btn dd-link">Catch up</Link>}</dd></div>
      </dl>

      <div className={cx('calendar', view === 'week' ? 'calendar--week' : 'calendar--day')}>
        {dates.map((date) => {
          const entries = entriesOn(date);
          const windows = windowsForDate(db.preferences.availability, date);
          const free = freeSlotsForDate(date, db.preferences.availability, db.schedule, now);
          const dls = db.deadlines.filter((d) => d.dueDate === date && !d.done);
          const tasksDue = db.tasks.filter((x) => x.dueDate === date && x.status === 'open');
          const d = parseLocalDate(date);
          return (
            <section key={date} className={cx('cal-day', date === t && 'is-today', date < t && 'is-past')} aria-label={formatDay(date, { withYear: true })}>
              <header className="cal-day__head">
                <span className="cal-day__wd">{d.toLocaleDateString('en-GB', { weekday: 'short' })}</span>
                <span className="cal-day__num num">{d.getDate()}</span>
                {view === 'week' && date >= t && (
                  <IconButton label={`Plan a session on ${formatDay(date)}`} size="sm" tone="plain" onClick={() => setDialog({ draft: nextDraft(db, date, now) })}>
                    <IconCalendarPlus aria-hidden="true" />
                  </IconButton>
                )}
              </header>
              <div className="cal-day__body">
                {dls.map((dl) => (
                  <p key={dl.id} className="cal-flag"><IconFlag size={12} aria-hidden="true" /> {dl.title}</p>
                ))}
                {tasksDue.map((x) => (
                  <p key={x.id} className="cal-flag cal-flag--task"><IconCheck size={12} aria-hidden="true" /> {x.title}</p>
                ))}
                {windows.length > 0 && entries.length === 0 && view === 'week' && (
                  <p className="cal-window">{windows.map((w) => `${minutesToClock(w.start)}–${minutesToClock(w.end)}`).join(', ')}</p>
                )}
                {entries.map((e) => {
                  const st = derivedStatus(e, now);
                  const workspace = db.workspaces.find((c) => c.id === e.workspaceId);
                  return (
                    <button key={e.id} type="button" className={cx('cal-entry', `is-${st}`, workspace && `tint-${workspace.tint}`)} onClick={() => setDetail(e)} aria-label={`${e.start}, ${e.title}, ${e.durationMinutes} minutes, ${STATUS_TEXT[st]}`}>
                      <span className="cal-entry__time num">{e.start}</span>
                      <span className="cal-entry__title">{e.title}</span>
                      <span className="cal-entry__meta">
                        {formatMinutes(e.durationMinutes)}
                        {st !== 'planned' && <span className="cal-entry__status">{STATUS_TEXT[st]}</span>}
                      </span>
                    </button>
                  );
                })}
                {view === 'day' && (
                  <div className="day-free">
                    <h3 className="h-label">Free time</h3>
                    {windows.length === 0 ? (
                      <p className="small muted">No usual working time on {d.toLocaleDateString('en-GB', { weekday: 'long' })}s. <Link to="/settings" className="link-btn">Edit availability</Link></p>
                    ) : free.length === 0 ? (
                      <p className="small muted">{date < t ? 'This day has passed.' : 'Fully planned.'}</p>
                    ) : (
                      <ul className="stack gap-2">
                        {free.map((f) => (
                          <li key={f.start} className="free-slot">
                            <span className="num small">{minutesToClock(f.start)}–{minutesToClock(f.end)}</span>
                            <span className="xs muted">{formatMinutes(f.end - f.start)} free</span>
                            <Button size="sm" variant="outline" onClick={() => setDialog({ draft: { ...nextDraft(db, date, now), date, start: minutesToClock(f.start), durationMinutes: Math.min(db.preferences.sessionMinutes, f.end - f.start) } })}>
                              Plan here
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {entries.length === 0 && view === 'day' && <EmptyState title="Nothing planned">Use a free slot above or plan a session.</EmptyState>}
              </div>
            </section>
          );
        })}
      </div>

      {deferred.length > 0 && (
        <section className="section" aria-labelledby="pl-def">
          <div className="section__head">
            <h2 id="pl-def">Deferred for later</h2>
            <span className="xs muted">{deferred.length} waiting</span>
          </div>
          <ul className="list list--boxed">
            {deferred.map((e) => {
              const workspace = db.workspaces.find((c) => c.id === e.workspaceId);
              return (
                <li key={e.id} className="list-item">
                  <WorkspaceTile workspace={workspace} size="sm" dark />
                  <div className="grow">
                    <p className="small strong truncate">{e.title}</p>
                    <p className="xs muted inline-meta"><span>Originally {formatDay(e.date)}</span><span>{formatMinutes(e.durationMinutes)}</span></p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => {
                    const slot = suggestSlot(db.schedule, db.preferences.availability, e.durationMinutes, t, 14, now);
                    setDialog({ entry: e, draft: slot ?? undefined });
                  }}>Schedule</Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <EntryDialog open={!!dialog} onClose={() => setDialog(null)} entry={dialog?.entry} draft={dialog?.draft} />

      {detail && (
        <EntryDetail
          entry={db.schedule.find((x) => x.id === detail.id) ?? detail}
          onClose={() => setDetail(null)}
          onEdit={(e) => { setDetail(null); setDialog({ entry: e }); }}
          onComplete={(e) => setStatus(e, 'completed', 'Marked as done')}
          onSkip={(e) => setStatus(e, 'skipped', 'Dropped from the plan')}
          onDefer={(e) => setStatus(e, 'deferred', 'Deferred for later')}
          onDelete={remove}
        />
      )}

      <Dialog
        open={!!proposal}
        onClose={() => setProposal(null)}
        title="Fill free time"
        description="Sessions proposed from your usual working times and your priority order. Nothing already planned is changed."
        size="wide"
        footer={
          <>
            <Button variant="outline" onClick={() => setProposal(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => {
              if (!proposal) return;
              store.update((d) => addScheduleEntries(d, proposal.map((p) => toEntry(p, 'auto'))));
              toast.show(`Planned ${proposal.length} session${proposal.length === 1 ? '' : 's'}`);
              setProposal(null);
            }}>Add {proposal?.length} session{proposal?.length === 1 ? '' : 's'}</Button>
          </>
        }
      >
        <ul className="stack gap-2">
          {proposal?.map((p, i) => (
            <li key={i} className="plan-slot">
              <span className="num xs plan-slot__time">{formatDay(p.date)} {p.start}</span>
              <span className="grow small truncate">{p.title}</span>
              <span className="xs muted num">{formatMinutes(p.durationMinutes)}</span>
            </li>
          ))}
        </ul>
        <p className="xs muted mt-3">Order: today’s priorities, then tasks with a due date, then topics in progress, topics to review, and the next topics whose prerequisites are done.</p>
      </Dialog>
    </Page>
  );
}

function nextDraft(db: ReturnType<typeof useDb>, from: string, now: Date): Partial<EntryDraft> {
  const start = from < today(now) ? today(now) : from;
  const slot = suggestSlot(db.schedule, db.preferences.availability, db.preferences.sessionMinutes, start, 1, now);
  return slot ? { date: slot.date, start: slot.start } : { date: start };
}

function EntryDetail({ entry, onClose, onEdit, onComplete, onSkip, onDefer, onDelete }: { entry: ScheduleEntry; onClose: () => void; onEdit: (e: ScheduleEntry) => void; onComplete: (e: ScheduleEntry) => void; onSkip: (e: ScheduleEntry) => void; onDefer: (e: ScheduleEntry) => void; onDelete: (e: ScheduleEntry) => void }) {
  const db = useDb();
  const st = derivedStatus(entry);
  const workspace = db.workspaces.find((c) => c.id === entry.workspaceId);
  const topic = db.topics.find((t) => t.id === entry.topicId);
  const open = st === 'planned' || st === 'in_progress' || st === 'missed';
  return (
    <Dialog
      open
      onClose={onClose}
      title={entry.title}
      description={`${formatDay(entry.date, { withYear: false })}, ${entry.start} to ${minutesToClock(Number(entry.start.slice(0, 2)) * 60 + Number(entry.start.slice(3)) + entry.durationMinutes)} (${formatMinutes(entry.durationMinutes)})`}
      size="narrow"
      footer={
        <>
          <Button variant="danger-ghost" className="spacer" onClick={() => onDelete(entry)}><IconTrash aria-hidden="true" /> Delete</Button>
          <Button variant="outline" onClick={() => onEdit(entry)}><IconEdit aria-hidden="true" /> Move or edit</Button>
          {open && topic && <Link to={sessionLink(topic.id, { entry: entry.id })} className="btn btn--primary"><IconPlay aria-hidden="true" /> Start</Link>}
        </>
      }
    >
      <dl className="meta">
        <dt>Status</dt>
        <dd>{STATUS_TEXT[st]}{entry.origin === 'catchup' ? ', from catch-up' : ''}</dd>
        {workspace && (<><dt>Workspace</dt><dd>{workspace.title}</dd></>)}
        {topic && (<><dt>Topic</dt><dd><Link to={`/workspaces/${topic.workspaceId}/topics/${topic.id}`} className="link-btn">{topic.title}</Link>{topic.position ? `, at ${topic.position}` : ''}</dd></>)}
        <dt>Importance</dt>
        <dd style={{ textTransform: 'capitalize' }}>{entry.importance}</dd>
      </dl>
      {open && (
        <div className="row gap-2 wrap mt-4">
          <Button size="sm" variant="outline" onClick={() => onComplete(entry)}><IconCheck aria-hidden="true" /> Mark done</Button>
          <Button size="sm" variant="outline" onClick={() => onDefer(entry)}><IconDefer aria-hidden="true" /> Defer</Button>
          <Button size="sm" variant="ghost" onClick={() => onSkip(entry)}><IconSkip aria-hidden="true" /> Drop</Button>
        </div>
      )}
      {st === 'missed' && <p className="xs muted mt-3">Several missed? <Link to="/catch-up" className="link-btn">Catch-up mode</Link> re-plans them together.</p>}
    </Dialog>
  );
}
