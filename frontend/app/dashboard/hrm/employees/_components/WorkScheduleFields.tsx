'use client';

/*
 * "Working time" part of the employee form: how the employee works (fixed hours, a fixed shift,
 * rotating shifts, flexible hours or part time), when, and on which days.
 * The backend (App\Support\WorkSchedule) validates the same shape and stores start/end times.
 */

export type Arrangement = '' | 'fixed_hours' | 'fixed_shift' | 'rotating_shift' | 'flexible' | 'part_time';
type Day = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type ShiftDef = { code: string; label: string; start: string; end: string };

export type WorkScheduleForm = {
  arrangement: Arrangement;
  start: string;
  end: string;
  breakMinutes: string;
  shift: ShiftDef;
  rotation: ShiftDef[];
  rotateEveryDays: string;
  rotationStart: string;
  workingDays: Day[];
  halfDay: '' | Day;
  halfDayEnd: string;
  dailyHours: string;
};

export const SHIFT_PRESETS: ShiftDef[] = [
  { code: 'morning', label: 'Morning', start: '06:00', end: '14:00' },
  { code: 'evening', label: 'Evening', start: '14:00', end: '22:00' },
  { code: 'night', label: 'Night', start: '22:00', end: '06:00' },
  { code: 'day12', label: 'Day (12 h)', start: '06:00', end: '18:00' },
  { code: 'night12', label: 'Night (12 h)', start: '18:00', end: '06:00' },
  { code: 'general', label: 'General day', start: '08:00', end: '17:00' },
];

const ARRANGEMENTS: { value: Exclude<Arrangement, ''>; title: string; text: string }[] = [
  { value: 'fixed_hours', title: 'Fixed hours', text: 'Same hours every working day, e.g. 8:00 to 5:00.' },
  { value: 'fixed_shift', title: 'Fixed shift', text: 'Always the same shift, e.g. night 10 PM to 6 AM.' },
  { value: 'rotating_shift', title: 'Rotating shifts', text: 'Moves through shifts on a cycle, e.g. weekly.' },
  { value: 'flexible', title: 'Flexible hours', text: 'A set number of hours a day, at any time.' },
  { value: 'part_time', title: 'Part time', text: 'Fewer hours or days, at set times.' },
];

const DAYS: { value: Day; short: string }[] = [
  { value: 'mon', short: 'Mon' },
  { value: 'tue', short: 'Tue' },
  { value: 'wed', short: 'Wed' },
  { value: 'thu', short: 'Thu' },
  { value: 'fri', short: 'Fri' },
  { value: 'sat', short: 'Sat' },
  { value: 'sun', short: 'Sun' },
];

export const emptyWorkSchedule = (): WorkScheduleForm => ({
  arrangement: 'fixed_hours',
  start: '08:00',
  end: '17:00',
  breakMinutes: '60',
  shift: { ...SHIFT_PRESETS[0] },
  rotation: SHIFT_PRESETS.slice(0, 3).map((s) => ({ ...s })),
  rotateEveryDays: '7',
  rotationStart: '',
  workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
  halfDay: 'sat',
  halfDayEnd: '13:00',
  dailyHours: '8',
});

type SavedSchedule = {
  start?: string;
  end?: string;
  break_minutes?: number;
  shift?: ShiftDef;
  rotation?: ShiftDef[];
  rotate_every_days?: number;
  rotation_start?: string | null;
  working_days?: Day[];
  half_day?: Day;
  half_day_end?: string;
  daily_hours?: number;
  weekly_hours?: number;
} | null;

/** Form values from a saved employee. No saved arrangement gives "Not set". */
export function workScheduleFromEmployee(arrangement?: string | null, saved?: SavedSchedule): WorkScheduleForm {
  const base = emptyWorkSchedule();
  if (!arrangement) return { ...base, arrangement: '' };
  const s = saved || {};
  return {
    arrangement: arrangement as Arrangement,
    start: s.start || base.start,
    end: s.end || base.end,
    breakMinutes: String(s.break_minutes ?? base.breakMinutes),
    shift: s.shift ? { ...s.shift } : base.shift,
    rotation: s.rotation && s.rotation.length ? s.rotation.map((r) => ({ ...r })) : base.rotation,
    rotateEveryDays: String(s.rotate_every_days ?? base.rotateEveryDays),
    rotationStart: s.rotation_start ? String(s.rotation_start).slice(0, 10) : '',
    workingDays: s.working_days && s.working_days.length ? [...s.working_days] : base.workingDays,
    halfDay: s.half_day || '',
    halfDayEnd: s.half_day_end || base.halfDayEnd,
    dailyHours: String(s.daily_hours ?? base.dailyHours),
  };
}

/** Request body fields for the employee API. */
export function workSchedulePayload(f: WorkScheduleForm) {
  if (!f.arrangement) return { work_arrangement: null, work_schedule: null };
  const common = {
    working_days: f.workingDays,
    break_minutes: Number(f.breakMinutes || 0),
  };
  const halfDay = f.halfDay && f.workingDays.includes(f.halfDay) ? { half_day: f.halfDay, half_day_end: f.halfDayEnd } : {};
  switch (f.arrangement) {
    case 'fixed_hours':
    case 'part_time':
      return { work_arrangement: f.arrangement, work_schedule: { ...common, ...halfDay, start: f.start, end: f.end } };
    case 'fixed_shift':
      return { work_arrangement: f.arrangement, work_schedule: { ...common, shift: f.shift } };
    case 'rotating_shift':
      return {
        work_arrangement: f.arrangement,
        work_schedule: {
          ...common,
          rotation: f.rotation,
          rotate_every_days: Number(f.rotateEveryDays || 7),
          rotation_start: f.rotationStart || null,
        },
      };
    case 'flexible':
      return {
        work_arrangement: f.arrangement,
        work_schedule: { ...common, daily_hours: Number(f.dailyHours || 0), ...(f.start && f.end ? { start: f.start, end: f.end } : {}) },
      };
  }
}

const minutesOf = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
/** Paid hours between two times; an end before the start runs past midnight. */
export const hoursBetween = (start: string, end: string, breakMinutes = 0) => {
  if (!start || !end) return 0;
  let mins = minutesOf(end) - minutesOf(start);
  if (mins <= 0) mins += 24 * 60;
  return Math.max(0, (mins - breakMinutes) / 60);
};
const crossesMidnight = (start: string, end: string) => !!start && !!end && minutesOf(end) <= minutesOf(start);
const fmtHours = (h: number) => `${Number(h.toFixed(2))} h`;
const to12 = (t: string) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${suffix}`;
};
const range = (s: string, e: string) => `${to12(s)} – ${to12(e)}${crossesMidnight(s, e) ? ' (next day)' : ''}`;

/** Daily and weekly hours, same rules as the backend. */
export function scheduleHours(f: WorkScheduleForm) {
  const brk = Number(f.breakMinutes || 0);
  let daily = 0;
  if (f.arrangement === 'fixed_hours' || f.arrangement === 'part_time') daily = hoursBetween(f.start, f.end, brk);
  else if (f.arrangement === 'fixed_shift') daily = hoursBetween(f.shift.start, f.shift.end, brk);
  else if (f.arrangement === 'rotating_shift' && f.rotation.length)
    daily = f.rotation.reduce((sum, s) => sum + hoursBetween(s.start, s.end, brk), 0) / f.rotation.length;
  else if (f.arrangement === 'flexible') daily = Number(f.dailyHours || 0);

  let weekly = daily * f.workingDays.length;
  if ((f.arrangement === 'fixed_hours' || f.arrangement === 'part_time') && f.halfDay && f.workingDays.includes(f.halfDay)) {
    weekly = weekly - daily + Math.min(hoursBetween(f.start, f.halfDayEnd, 0), daily);
  }
  return { daily, weekly };
}

const ARRANGEMENT_TITLE: Record<Exclude<Arrangement, ''>, string> = {
  fixed_hours: 'Fixed hours',
  fixed_shift: 'Fixed shift',
  rotating_shift: 'Rotating shifts',
  flexible: 'Flexible hours',
  part_time: 'Part time',
};

const daysText = (days: Day[]) => {
  const order = DAYS.filter((d) => days.includes(d.value));
  if (order.length === 0) return 'no days set';
  const idx = order.map((d) => DAYS.indexOf(d));
  const consecutive = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  return consecutive && order.length > 2 ? `${order[0].short} – ${order[order.length - 1].short}` : order.map((d) => d.short).join(', ');
};

/** One-line description of a saved schedule, for the profile view. */
export function workScheduleSummary(arrangement?: string | null, saved?: SavedSchedule): { title: string; detail: string } | null {
  if (!arrangement || !(arrangement in ARRANGEMENT_TITLE)) return null;
  const f = workScheduleFromEmployee(arrangement, saved);
  const days = daysText(f.workingDays);
  let when = '';
  if (f.arrangement === 'fixed_hours' || f.arrangement === 'part_time') when = range(f.start, f.end);
  else if (f.arrangement === 'fixed_shift') when = `${f.shift.label}, ${range(f.shift.start, f.shift.end)}`;
  else if (f.arrangement === 'rotating_shift') when = `${f.rotation.map((r) => r.label).join(' → ')}, changing every ${f.rotateEveryDays} days`;
  else if (f.arrangement === 'flexible') when = `${f.dailyHours} hours a day${saved?.start && saved?.end ? `, core ${range(f.start, f.end)}` : ''}`;
  const half = f.halfDay && (f.arrangement === 'fixed_hours' || f.arrangement === 'part_time') ? `, half day ${DAYS.find((d) => d.value === f.halfDay)?.short} to ${to12(f.halfDayEnd)}` : '';
  const weekly = saved?.weekly_hours ?? scheduleHours(f).weekly;
  return {
    title: `${ARRANGEMENT_TITLE[f.arrangement as Exclude<Arrangement, ''>]} · ${when}`,
    detail: `${days}${half} · ${fmtHours(Number(weekly))} a week`,
  };
}

type Props = {
  value: WorkScheduleForm;
  onChange: (next: WorkScheduleForm) => void;
  labelClass: string;
  inputClass: string;
};

export default function WorkScheduleFields({ value, onChange, labelClass, inputClass }: Props) {
  const set = (patch: Partial<WorkScheduleForm>) => onChange({ ...value, ...patch });
  const { daily, weekly } = scheduleHours(value);
  const a = value.arrangement;
  const dayRange = (() => {
    const order = DAYS.map((d) => d.value).filter((d) => value.workingDays.includes(d));
    if (order.length === 0) return 'No days chosen';
    const short = (d: Day) => DAYS.find((x) => x.value === d)!.short;
    const idx = order.map((d) => DAYS.findIndex((x) => x.value === d));
    const consecutive = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
    return consecutive && order.length > 2 ? `${short(order[0])} – ${short(order[order.length - 1])}` : order.map(short).join(', ');
  })();

  const toggleDay = (d: Day) =>
    set({
      workingDays: value.workingDays.includes(d) ? value.workingDays.filter((x) => x !== d) : [...value.workingDays, d],
      halfDay: value.halfDay === d && value.workingDays.includes(d) ? '' : value.halfDay,
    });

  const toggleRotation = (preset: ShiftDef) => {
    const has = value.rotation.some((r) => r.code === preset.code);
    set({ rotation: has ? value.rotation.filter((r) => r.code !== preset.code) : [...value.rotation, { ...preset }] });
  };

  const breakField = (
    <div>
      <label htmlFor="ws-break" className={labelClass}>
        Meal break (minutes)
      </label>
      <input
        id="ws-break"
        type="number"
        min="0"
        max="240"
        step="5"
        value={value.breakMinutes}
        onChange={(e) => set({ breakMinutes: e.target.value })}
        className={inputClass}
      />
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Arrangement */}
      <fieldset>
        <legend className={labelClass}>How does this employee work?</legend>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {ARRANGEMENTS.map((opt) => (
            <label
              key={opt.value}
              className={`flex cursor-pointer gap-2.5 rounded-md border px-3 py-2.5 transition-colors ${
                a === opt.value ? 'border-stone-900 bg-stone-50' : 'border-stone-200 hover:border-stone-300'
              }`}
            >
              <input
                type="radio"
                name="ws-arrangement"
                value={opt.value}
                checked={a === opt.value}
                onChange={() => set({ arrangement: opt.value })}
                className="mt-0.5 h-4 w-4 accent-stone-900"
              />
              <span>
                <span className="block text-sm font-medium text-stone-900">{opt.title}</span>
                <span className="block text-xs text-stone-500">{opt.text}</span>
              </span>
            </label>
          ))}
          <label
            className={`flex cursor-pointer gap-2.5 rounded-md border px-3 py-2.5 transition-colors ${
              a === '' ? 'border-stone-900 bg-stone-50' : 'border-stone-200 hover:border-stone-300'
            }`}
          >
            <input type="radio" name="ws-arrangement" value="" checked={a === ''} onChange={() => set({ arrangement: '' })} className="mt-0.5 h-4 w-4 accent-stone-900" />
            <span>
              <span className="block text-sm font-medium text-stone-900">Not set</span>
              <span className="block text-xs text-stone-500">Decide later.</span>
            </span>
          </label>
        </div>
      </fieldset>

      {a && (
        <>
          {/* Times */}
          {(a === 'fixed_hours' || a === 'part_time') && (
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="ws-start" className={labelClass}>
                  Starts <span className="text-rose-600">*</span>
                </label>
                <input id="ws-start" type="time" value={value.start} onChange={(e) => set({ start: e.target.value })} className={inputClass} required />
              </div>
              <div>
                <label htmlFor="ws-end" className={labelClass}>
                  Finishes <span className="text-rose-600">*</span>
                </label>
                <input id="ws-end" type="time" value={value.end} onChange={(e) => set({ end: e.target.value })} className={inputClass} required />
              </div>
              {breakField}
            </div>
          )}

          {a === 'fixed_shift' && (
            <div className="space-y-3">
              <div>
                <p className={labelClass}>Shift</p>
                <div className="flex flex-wrap gap-2">
                  {SHIFT_PRESETS.map((p) => (
                    <button
                      key={p.code}
                      type="button"
                      onClick={() => set({ shift: { ...p } })}
                      aria-pressed={value.shift.code === p.code}
                      className={`rounded-md border px-3 py-1.5 text-left text-sm transition-colors ${
                        value.shift.code === p.code ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                      }`}
                    >
                      <span className="block font-medium">{p.label}</span>
                      <span className={`block text-xs ${value.shift.code === p.code ? 'text-stone-300' : 'text-stone-500'}`}>{range(p.start, p.end)}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => set({ shift: { code: 'custom', label: 'Custom', start: value.shift.start, end: value.shift.end } })}
                    aria-pressed={value.shift.code === 'custom'}
                    className={`rounded-md border px-3 py-1.5 text-sm transition-colors ${
                      value.shift.code === 'custom' ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    Custom times
                  </button>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="ws-shift-start" className={labelClass}>
                    Shift starts
                  </label>
                  <input
                    id="ws-shift-start"
                    type="time"
                    value={value.shift.start}
                    onChange={(e) => set({ shift: { code: 'custom', label: 'Custom', start: e.target.value, end: value.shift.end } })}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="ws-shift-end" className={labelClass}>
                    Shift ends
                  </label>
                  <input
                    id="ws-shift-end"
                    type="time"
                    value={value.shift.end}
                    onChange={(e) => set({ shift: { code: 'custom', label: 'Custom', start: value.shift.start, end: e.target.value } })}
                    className={inputClass}
                  />
                </div>
                {breakField}
              </div>
            </div>
          )}

          {a === 'rotating_shift' && (
            <div className="space-y-3">
              <div>
                <p className={labelClass}>Shifts in the rotation, in order</p>
                <div className="flex flex-wrap gap-2">
                  {SHIFT_PRESETS.filter((p) => p.code !== 'general').map((p) => {
                    const pos = value.rotation.findIndex((r) => r.code === p.code);
                    const on = pos >= 0;
                    return (
                      <button
                        key={p.code}
                        type="button"
                        onClick={() => toggleRotation(p)}
                        aria-pressed={on}
                        className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-left text-sm transition-colors ${
                          on ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        {on && <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-xs font-semibold text-stone-900">{pos + 1}</span>}
                        <span>
                          <span className="block font-medium">{p.label}</span>
                          <span className={`block text-xs ${on ? 'text-stone-300' : 'text-stone-500'}`}>{range(p.start, p.end)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                {value.rotation.length < 2 && <p className="mt-1 text-xs text-rose-700">Choose at least two shifts.</p>}
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="ws-rotate" className={labelClass}>
                    Change shift every (days)
                  </label>
                  <input
                    id="ws-rotate"
                    type="number"
                    min="1"
                    max="31"
                    value={value.rotateEveryDays}
                    onChange={(e) => set({ rotateEveryDays: e.target.value })}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="ws-rotation-start" className={labelClass}>
                    Rotation starts on
                  </label>
                  <input
                    id="ws-rotation-start"
                    type="date"
                    value={value.rotationStart}
                    onChange={(e) => set({ rotationStart: e.target.value })}
                    className={inputClass}
                  />
                </div>
                {breakField}
              </div>
            </div>
          )}

          {a === 'flexible' && (
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="ws-hours" className={labelClass}>
                  Hours a day <span className="text-rose-600">*</span>
                </label>
                <input
                  id="ws-hours"
                  type="number"
                  min="0.5"
                  max="24"
                  step="0.5"
                  value={value.dailyHours}
                  onChange={(e) => set({ dailyHours: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="ws-core-start" className={labelClass}>
                  Core hours from
                </label>
                <input id="ws-core-start" type="time" value={value.start} onChange={(e) => set({ start: e.target.value })} className={inputClass} />
              </div>
              <div>
                <label htmlFor="ws-core-end" className={labelClass}>
                  Core hours to
                </label>
                <input id="ws-core-end" type="time" value={value.end} onChange={(e) => set({ end: e.target.value })} className={inputClass} />
              </div>
              <p className="text-xs text-stone-500 sm:col-span-3">Core hours are optional: the time the employee must be at work. Leave both empty for fully flexible.</p>
            </div>
          )}

          {/* Days */}
          <div>
            <p className={labelClass}>Working days</p>
            <div className="inline-flex flex-wrap overflow-hidden rounded-md border border-stone-300">
              {DAYS.map((d) => {
                const on = value.workingDays.includes(d.value);
                return (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => toggleDay(d.value)}
                    aria-pressed={on}
                    className={`w-12 border-l border-stone-300 py-1.5 text-sm first:border-l-0 ${on ? 'bg-stone-900 text-white' : 'bg-white text-stone-600 hover:bg-stone-50'}`}
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
            {(a === 'fixed_hours' || a === 'part_time') && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-stone-700">
                <label htmlFor="ws-half-day">Half day on</label>
                <select
                  id="ws-half-day"
                  value={value.halfDay}
                  onChange={(e) => set({ halfDay: e.target.value as WorkScheduleForm['halfDay'] })}
                  className="rounded-md border border-stone-300 bg-white px-2 py-1 text-sm"
                >
                  <option value="">No half day</option>
                  {DAYS.filter((d) => value.workingDays.includes(d.value)).map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.short}
                    </option>
                  ))}
                </select>
                {value.halfDay && (
                  <>
                    <label htmlFor="ws-half-end">finishing at</label>
                    <input
                      id="ws-half-end"
                      type="time"
                      value={value.halfDayEnd}
                      onChange={(e) => set({ halfDayEnd: e.target.value })}
                      className="rounded-md border border-stone-300 bg-white px-2 py-1 text-sm"
                    />
                  </>
                )}
              </div>
            )}
          </div>

          {/* Summary */}
          <div className="rounded-md border border-stone-200 bg-stone-50 px-4 py-3 text-sm">
            <p className="text-stone-800">
              {a === 'fixed_shift' && <>{value.shift.label} shift, {range(value.shift.start, value.shift.end)}</>}
              {(a === 'fixed_hours' || a === 'part_time') && <>{range(value.start, value.end)}</>}
              {a === 'rotating_shift' && (
                <>
                  Rotates {value.rotation.map((r) => r.label.toLowerCase()).join(' → ') || '—'}, changing every {value.rotateEveryDays || 7} days
                </>
              )}
              {a === 'flexible' && (
                <>
                  {value.dailyHours || 0} hours a day{value.start && value.end ? `, present ${range(value.start, value.end)}` : ', any time'}
                </>
              )}
              {' · '}
              {dayRange}
            </p>
            <p className="mt-0.5 text-xs text-stone-500">
              About {fmtHours(daily)} a day and {fmtHours(weekly)} a week
              {a !== 'flexible' && Number(value.breakMinutes) > 0 ? `, after a ${value.breakMinutes}-minute break` : ''}.
            </p>
            {weekly > 45 && (
              <p className="mt-1 text-xs text-amber-800">
                More than 45 hours a week. In Sri Lanka, time beyond the normal weekly hours is usually paid as overtime.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
