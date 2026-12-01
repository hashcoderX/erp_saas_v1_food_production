'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import axios from '@/lib/http';

type DayRecord = { status: 'present' | 'late' | 'half_day' | 'absent'; in: string | null; out: string | null; hours: number | null; poya: boolean };
type LeaveRange = { start: string; end: string; type: string; approved: boolean; status: string };
type CalendarData = {
  from: string;
  to: string;
  today: string;
  join_date: string | null;
  resigned_at: string | null;
  working_days: string[];
  has_working_time: boolean;
  days: Record<string, DayRecord>;
  leaves: LeaveRange[];
};

type CellKind = 'present' | 'late' | 'half_day' | 'leave' | 'leave_pending' | 'absent' | 'off' | 'none';

const KIND: Record<CellKind, { label: string; cls: string }> = {
  present: { label: 'Present', cls: 'bg-emerald-600' },
  late: { label: 'Late', cls: 'bg-amber-400' },
  half_day: { label: 'Half day', cls: 'bg-emerald-300' },
  leave: { label: 'On leave', cls: 'bg-sky-500' },
  leave_pending: { label: 'Leave requested', cls: 'bg-sky-200' },
  absent: { label: 'Absent / not marked', cls: 'bg-rose-300' },
  off: { label: 'Day off', cls: 'bg-stone-200' },
  none: { label: 'Not employed / future', cls: 'bg-stone-100' },
};

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const ROW_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export default function AttendanceCalendar({ employeeId, token, joinDate }: { employeeId: number; token: string; joinDate?: string | null }) {
  const thisYear = new Date().getFullYear();
  const joinYear = joinDate ? Number(String(joinDate).slice(0, 4)) || thisYear : thisYear;
  const years = useMemo(() => {
    const list: number[] = [];
    for (let y = thisYear; y >= Math.max(joinYear, thisYear - 5); y--) list.push(y);
    return list;
  }, [thisYear, joinYear]);

  const [range, setRange] = useState<'last12' | number>('last12');
  const [result, setResult] = useState<{ key: string; data: CalendarData | null; error: string } | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const params = useMemo(
    () => (range === 'last12' ? {} : { from: `${range}-01-01`, to: range === thisYear ? iso(new Date()) : `${range}-12-31` }),
    [range, thisYear]
  );
  const key = `${employeeId}|${range}`;

  useEffect(() => {
    let active = true;
    axios
      .get(`/api/hr/employees/${employeeId}/attendance-calendar`, { headers: { Authorization: `Bearer ${token}` }, params })
      .then((res) => active && setResult({ key, data: res.data?.data || null, error: '' }))
      .catch(() => active && setResult({ key, data: null, error: 'Could not load attendance.' }));
    return () => {
      active = false;
    };
  }, [employeeId, token, params, key]);

  const loading = !result || result.key !== key;
  const data = loading ? null : result.data;

  const grid = useMemo(() => {
    if (!data) return null;
    const leaveByDate = new Map<string, LeaveRange>();
    for (const l of data.leaves) {
      for (let d = parse(l.start); iso(d) <= l.end; d.setDate(d.getDate() + 1)) {
        const k = iso(d);
        // An approved leave wins over a request for the same day.
        if (!leaveByDate.has(k) || l.approved) leaveByDate.set(k, l);
      }
    }

    const kindOf = (k: string, date: Date): CellKind => {
      if (k > data.today || (data.join_date && k < data.join_date) || (data.resigned_at && k > data.resigned_at)) return 'none';
      const rec = data.days[k];
      if (rec) return rec.status === 'absent' ? (leaveByDate.get(k)?.approved ? 'leave' : 'absent') : rec.status;
      const leave = leaveByDate.get(k);
      if (leave) return leave.approved ? 'leave' : 'leave_pending';
      if (!data.working_days.includes(DAY_KEYS[date.getDay()])) return 'off';
      return 'absent';
    };

    // Columns are weeks starting on Monday.
    const start = parse(data.from);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    const end = parse(data.to);
    const weeks: { date: Date; key: string; inRange: boolean; kind: CellKind }[][] = [];
    const monthMarks: { col: number; label: string }[] = [];
    const counts: Record<CellKind, number> = { present: 0, late: 0, half_day: 0, leave: 0, leave_pending: 0, absent: 0, off: 0, none: 0 };

    for (let d = new Date(start), col = 0; d <= end; col++) {
      const week = [];
      for (let r = 0; r < 7; r++, d.setDate(d.getDate() + 1)) {
        const date = new Date(d);
        const k = iso(date);
        const inRange = k >= data.from && k <= data.to;
        const kind = inRange ? kindOf(k, date) : 'none';
        if (inRange) counts[kind]++;
        if (inRange && date.getDate() === 1) monthMarks.push({ col, label: date.toLocaleDateString('en-GB', { month: 'short' }) });
        week.push({ date, key: k, inRange, kind });
      }
      if (col === 0 && !monthMarks.length) monthMarks.push({ col: 0, label: parse(data.from).toLocaleDateString('en-GB', { month: 'short' }) });
      weeks.push(week);
    }

    const attended = counts.present + counts.late + counts.half_day * 0.5;
    const expected = attended + counts.absent + counts.half_day * 0.5;
    return { weeks, monthMarks, counts, rate: expected > 0 ? Math.round((attended / expected) * 1000) / 10 : null, leaveByDate };
  }, [data]);

  // Show the most recent weeks first on small screens.
  useEffect(() => {
    if (grid && scrollRef.current) scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
  }, [grid]);

  const describe = (k: string) => {
    if (!data || !grid) return '';
    const date = parse(k);
    const label = date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const cell = grid.weeks.flat().find((c) => c.key === k);
    if (!cell) return label;
    const rec = data.days[k];
    const leave = grid.leaveByDate.get(k);
    let detail: string = KIND[cell.kind].label;
    if (rec && (rec.in || rec.out)) detail += ` · ${rec.in || '?'} – ${rec.out || '?'}`;
    if (rec?.hours) detail += ` (${rec.hours} h)`;
    if (rec?.poya) detail += ' · Poya';
    if (leave) detail += ` · ${leave.type}${leave.approved ? '' : ' (waiting for approval)'}`;
    return `${label}: ${detail}`;
  };

  const CELL = 12;
  const GAP = 3;

  return (
    <section className="rounded-lg border border-stone-200">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 px-4 py-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Attendance and leave</h4>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Period">
          {(['last12', ...years] as const).map((r) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={range === r}
              onClick={() => setRange(r)}
              className={`rounded px-2 py-0.5 text-xs font-medium ${range === r ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-200'}`}
            >
              {r === 'last12' ? 'Last 12 months' : r}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 py-4">
        {loading ? (
          <div className="h-[132px] animate-pulse rounded bg-stone-100" />
        ) : !data || !grid ? (
          <p className="py-8 text-center text-sm text-rose-700">{result?.error || 'No data.'}</p>
        ) : (
          <>
            {/* Summary */}
            <dl className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-stone-600">
              <div>
                <dt className="inline">Attendance </dt>
                <dd className="inline font-semibold text-stone-900">{grid.rate === null ? '—' : `${grid.rate}%`}</dd>
              </div>
              <div>
                <dt className="inline">Present </dt>
                <dd className="inline font-semibold text-stone-900">{grid.counts.present}</dd>
              </div>
              <div>
                <dt className="inline">Late </dt>
                <dd className="inline font-semibold text-stone-900">{grid.counts.late}</dd>
              </div>
              <div>
                <dt className="inline">Half days </dt>
                <dd className="inline font-semibold text-stone-900">{grid.counts.half_day}</dd>
              </div>
              <div>
                <dt className="inline">Leave </dt>
                <dd className="inline font-semibold text-stone-900">
                  {grid.counts.leave}
                  {grid.counts.leave_pending ? ` (+${grid.counts.leave_pending} requested)` : ''}
                </dd>
              </div>
              <div>
                <dt className="inline">Absent </dt>
                <dd className="inline font-semibold text-stone-900">{grid.counts.absent}</dd>
              </div>
            </dl>

            {/* Grid */}
            <div ref={scrollRef} className="overflow-x-auto pb-1">
              <div className="inline-flex gap-2">
                <div className="flex flex-col pt-[18px] text-[10px] leading-none text-stone-500" style={{ gap: GAP }}>
                  {ROW_LABELS.map((l, i) => (
                    <span key={i} className="flex items-center" style={{ height: CELL }}>
                      {l}
                    </span>
                  ))}
                </div>
                <div>
                  <div className="relative mb-1.5 h-3 text-[10px] leading-none text-stone-500" style={{ width: grid.weeks.length * (CELL + GAP) }}>
                    {grid.monthMarks.map((m) => (
                      <span key={`${m.col}-${m.label}`} className="absolute top-0" style={{ left: m.col * (CELL + GAP) }}>
                        {m.label}
                      </span>
                    ))}
                  </div>
                  <div className="flex" style={{ gap: GAP }} onMouseLeave={() => setHover(null)}>
                    {grid.weeks.map((week, wi) => (
                      <div key={wi} className="flex flex-col" style={{ gap: GAP }}>
                        {week.map((cell) =>
                          cell.inRange ? (
                            <span
                              key={cell.key}
                              title={describe(cell.key)}
                              onMouseEnter={() => setHover(cell.key)}
                              className={`block rounded-[2px] ${KIND[cell.kind].cls} ${hover === cell.key ? 'ring-1 ring-stone-900 ring-offset-1' : ''} ${
                                cell.key === data.today ? 'outline outline-1 outline-stone-900' : ''
                              }`}
                              style={{ width: CELL, height: CELL }}
                            />
                          ) : (
                            <span key={cell.key} style={{ width: CELL, height: CELL }} />
                          )
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <p className="min-h-[1rem] text-xs text-stone-600">{hover ? describe(hover) : 'Point at a square to see the day.'}</p>
              <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500">
                {(['present', 'late', 'half_day', 'leave', 'leave_pending', 'absent', 'off'] as CellKind[]).map((k) => (
                  <li key={k} className="flex items-center gap-1">
                    <span className={`inline-block h-2.5 w-2.5 rounded-[2px] ${KIND[k].cls}`} />
                    {KIND[k].label}
                  </li>
                ))}
              </ul>
            </div>
            {!data.has_working_time && (
              <p className="mt-2 text-xs text-stone-400">No working time set, so Monday to Saturday are treated as working days.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
