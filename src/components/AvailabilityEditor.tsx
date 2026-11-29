import type { AvailabilityWindow } from '../lib/types';
import { uid } from '../lib/id';
import { clockToMinutes, formatMinutes, isValidClock, WEEKDAY_LONG, WEEKDAY_SHORT } from '../lib/dates';
import { weeklyAvailableMinutes } from '../lib/logic/schedule';
import { IconButton, cx } from './ui';
import { IconClose, IconPlus } from './icons';

/** Weekly availability: per weekday, one or more time windows. Fully keyboard operable. */
export function AvailabilityEditor({ value, onChange, weekStartsOn = 1 }: { value: AvailabilityWindow[]; onChange: (v: AvailabilityWindow[]) => void; weekStartsOn?: 0 | 1 }) {
  const order = weekStartsOn === 1 ? [1, 2, 3, 4, 5, 6, 0] : [0, 1, 2, 3, 4, 5, 6];
  const toggle = (wd: number) => {
    const has = value.some((w) => w.weekday === wd);
    onChange(has ? value.filter((w) => w.weekday !== wd) : [...value, { id: uid('av'), weekday: wd, start: wd === 0 || wd === 6 ? '09:00' : '18:30', end: wd === 0 || wd === 6 ? '11:00' : '20:00' }]);
  };
  const update = (id: string, patch: Partial<AvailabilityWindow>) => onChange(value.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  const total = weeklyAvailableMinutes(value.filter((w) => isValidClock(w.start) && isValidClock(w.end)));

  return (
    <div className="avail">
      <div className="chips" role="group" aria-label="Working days">
        {order.map((wd) => (
          <button key={wd} type="button" className="chip" aria-pressed={value.some((w) => w.weekday === wd)} onClick={() => toggle(wd)} aria-label={WEEKDAY_LONG[wd]}>
            {WEEKDAY_SHORT[wd]}
          </button>
        ))}
      </div>
      <ul className="avail__rows">
        {order.flatMap((wd) =>
          value
            .filter((w) => w.weekday === wd)
            .sort((a, b) => a.start.localeCompare(b.start))
            .map((w, i, arr) => {
              const bad = isValidClock(w.start) && isValidClock(w.end) && clockToMinutes(w.end) <= clockToMinutes(w.start);
              return (
                <li key={w.id} className={cx('avail__row', bad && 'is-invalid')}>
                  <span className="avail__day">{i === 0 ? WEEKDAY_LONG[wd] : ''}</span>
                  <label className="sr-only" htmlFor={`${w.id}-s`}>{WEEKDAY_LONG[wd]} start</label>
                  <input id={`${w.id}-s`} className="input" type="time" step={300} value={w.start} onChange={(e) => update(w.id, { start: e.target.value })} aria-invalid={bad} />
                  <span aria-hidden="true" className="muted">to</span>
                  <label className="sr-only" htmlFor={`${w.id}-e`}>{WEEKDAY_LONG[wd]} end</label>
                  <input id={`${w.id}-e`} className="input" type="time" step={300} value={w.end} onChange={(e) => update(w.id, { end: e.target.value })} aria-invalid={bad} />
                  <div className="row gap-1">
                    {i === arr.length - 1 && (
                      <IconButton label={`Add another ${WEEKDAY_LONG[wd]} window`} size="sm" tone="plain" onClick={() => onChange([...value, { id: uid('av'), weekday: wd, start: '07:00', end: '07:45' }])}>
                        <IconPlus aria-hidden="true" />
                      </IconButton>
                    )}
                    <IconButton label={`Remove ${WEEKDAY_LONG[wd]} ${w.start}–${w.end}`} size="sm" tone="plain" onClick={() => onChange(value.filter((x) => x.id !== w.id))}>
                      <IconClose aria-hidden="true" />
                    </IconButton>
                  </div>
                  {bad && <span className="field__error avail__err" role="alert">End must be after start</span>}
                </li>
              );
            }),
        )}
      </ul>
      <p className="xs muted">{value.length ? `${formatMinutes(total)} a week. Plans and catch-up never schedule outside these times.` : 'Pick the days and times you can usually focus. You can change this any time.'}</p>
    </div>
  );
}

export function availabilityValid(v: AvailabilityWindow[]): boolean {
  return v.every((w) => isValidClock(w.start) && isValidClock(w.end) && clockToMinutes(w.end) > clockToMinutes(w.start));
}
