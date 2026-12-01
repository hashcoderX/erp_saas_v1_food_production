'use client';

import { useCallback, useEffect, useState } from 'react';
import axios, { isAxiosError } from '@/lib/http';

type Count = { label: string; rows: number };

type SectionInfo = {
  key: string;
  label: string;
  description: string;
  setup_label: string | null;
  records: Count[];
  setup: Count[];
  record_rows: number;
  setup_rows: number;
};

type PlanSection = {
  key: string;
  part: 'records' | 'setup';
  label: string;
  added_because: string | null;
  rows: number;
  items: Count[];
};

type Plan = {
  groups: string[];
  sections: PlanSection[];
  links_cleared: Count[];
  logins_removed: number;
  also: string[];
  total_rows: number;
};

type Choice = { key: string; setup: boolean };

const n = (v: number) => Number(v || 0).toLocaleString();
const rowsText = (v: number) => (v > 0 ? `${n(v)} record${v === 1 ? '' : 's'}` : 'Empty');
const errorText = (error: unknown, fallback: string) =>
  (isAxiosError(error) && (error.response?.data as { message?: string } | undefined)?.message) || fallback;

const inputClass =
  'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-stone-500 focus:outline-none focus:ring-1 focus:ring-stone-500';
const secondaryButton =
  'inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60';
const dangerButton =
  'inline-flex items-center justify-center rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60';

export default function SectionResetPanel({
  token,
  onMessage,
  onDone,
}: {
  token: string;
  onMessage: (tone: 'success' | 'error', title: string, body: string) => void;
  onDone?: () => void;
}) {
  const [sections, setSections] = useState<SectionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [allowed, setAllowed] = useState(true);
  const [chosen, setChosen] = useState<Record<string, Choice>>({});

  const [plan, setPlan] = useState<Plan | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [modalNote, setModalNote] = useState('');
  const [running, setRunning] = useState(false);

  const headers = { Authorization: `Bearer ${token}` };

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await axios.get('/api/system/reset/sections', { headers: { Authorization: `Bearer ${token}` } });
      setSections(res.data?.data || []);
      setAllowed(true);
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 403) setAllowed(false);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (token) load();
  }, [token, load]);

  const choices = Object.values(chosen);

  const toggle = (key: string) =>
    setChosen((prev) => {
      const next = { ...prev };
      if (next[key]) delete next[key];
      else next[key] = { key, setup: false };
      return next;
    });

  const toggleSetup = (key: string) => setChosen((prev) => ({ ...prev, [key]: { key, setup: !prev[key]?.setup } }));

  const checkPlan = async () => {
    if (choices.length === 0) return;
    try {
      setChecking(true);
      const res = await axios.post('/api/system/reset/sections/plan', { sections: choices }, { headers });
      setPlan(res.data?.data || null);
      setConfirmText('');
      setModalNote('');
    } catch (error) {
      onMessage('error', 'Could not check the reset', errorText(error, 'Please try again.'));
    } finally {
      setChecking(false);
    }
  };

  const closeModal = () => {
    if (running) return;
    setPlan(null);
    setConfirmText('');
    setModalNote('');
  };

  const runReset = async () => {
    if (!plan || confirmText.trim() !== 'RESET') {
      setModalNote('Type RESET exactly to continue.');
      return;
    }
    try {
      setRunning(true);
      setModalNote('');
      const res = await axios.post(
        '/api/system/reset/sections',
        { sections: choices, confirmed_groups: plan.groups, confirm: 'RESET' },
        { headers, timeout: 10 * 60 * 1000 }
      );
      setPlan(null);
      setChosen({});
      setConfirmText('');
      onMessage('success', 'Reset finished', res.data?.message || 'The chosen sections were reset.');
      await load();
      onDone?.();
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 409 && error.response.data?.plan) {
        // The data changed and the reset now reaches further: show the new list and ask again.
        setPlan(error.response.data.plan);
        setConfirmText('');
        setModalNote(error.response.data.message || 'The list changed. Check it again before you reset.');
      } else {
        setPlan(null);
        onMessage('error', 'Reset failed', errorText(error, 'Nothing was deleted. Please try again.'));
      }
    } finally {
      setRunning(false);
    }
  };

  if (!allowed) {
    return <p className="px-5 py-4 text-sm text-stone-500">Only a Super Admin can reset data.</p>;
  }

  const addedSections = plan?.sections.filter((s) => s.added_because) || [];

  return (
    <>
      <div className="border-b border-stone-200 px-5 py-3">
        <p className="text-sm font-medium text-stone-900">Reset a section</p>
        <p className="mt-0.5 text-xs text-stone-500">
          Clears one part of the system and keeps the rest. Company profiles, users without an employee record, roles and settings are kept.
        </p>
      </div>

      {loading && sections.length === 0 ? (
        <p className="px-5 py-6 text-sm text-stone-500">Loading sections…</p>
      ) : (
        <ul className="divide-y divide-stone-100">
          {sections.map((s) => {
            const on = Boolean(chosen[s.key]);
            const empty = s.record_rows === 0 && s.setup_rows === 0;
            return (
              <li key={s.key} className={on ? 'bg-rose-50/40' : ''}>
                <label className="flex cursor-pointer items-start gap-3 px-5 py-3">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggle(s.key)}
                    className="mt-0.5 h-4 w-4 rounded border-stone-300 text-rose-600 focus:ring-rose-500"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="text-sm font-medium text-stone-900">Reset {s.label}</span>
                      <span className={`text-xs tabular-nums ${empty ? 'text-stone-400' : 'text-stone-500'}`}>{rowsText(s.record_rows)}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-stone-500">{s.description}</span>
                    {on && s.records.length > 0 && (
                      <span className="mt-1.5 block text-xs text-stone-600">
                        {s.records.map((c) => `${c.label} ${n(c.rows)}`).join(' · ')}
                      </span>
                    )}
                  </span>
                </label>
                {on && s.setup_label && (
                  <label className="ml-12 mr-5 -mt-1 mb-3 flex cursor-pointer items-start gap-2.5 rounded-md border border-stone-200 bg-white px-3 py-2">
                    <input
                      type="checkbox"
                      checked={chosen[s.key]?.setup || false}
                      onChange={() => toggleSetup(s.key)}
                      className="mt-0.5 h-4 w-4 rounded border-stone-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span className="min-w-0 flex-1 text-xs">
                      <span className="block font-medium text-stone-800">Also clear setup lists</span>
                      <span className="block text-stone-500">
                        {s.setup_label}
                        {s.setup_rows > 0 ? ` · ${rowsText(s.setup_rows)}` : ' · empty'}
                      </span>
                    </span>
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-col gap-3 border-t border-stone-200 bg-stone-50 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-stone-500">
          {choices.length === 0
            ? 'Tick the sections to reset.'
            : `${choices.length} section${choices.length === 1 ? '' : 's'} chosen. You'll see everything that will be deleted before anything happens.`}
        </p>
        <button type="button" onClick={checkPlan} disabled={choices.length === 0 || checking} className={`${dangerButton} shrink-0`}>
          {checking ? 'Checking…' : 'Review reset'}
        </button>
      </div>

      {plan && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="section-reset-title">
          <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg bg-white shadow-xl">
            <div className="border-b border-stone-200 px-5 py-4">
              <h3 id="section-reset-title" className="text-base font-semibold text-stone-900">
                Reset {plan.sections.map((s) => s.label).join(', ')}?
              </h3>
              <p className="mt-1 text-sm text-stone-600">
                {plan.total_rows > 0 ? `${n(plan.total_rows)} records will be deleted.` : 'These sections are already empty.'} This can&apos;t be undone.
              </p>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {modalNote && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{modalNote}</p>}

              {addedSections.length > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <p className="font-medium">Also reset, because other records depend on it</p>
                  <ul className="mt-1 space-y-0.5">
                    {addedSections.map((s) => (
                      <li key={`${s.key}.${s.part}`}>
                        <span className="font-medium">{s.label}</span>: {s.added_because}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <p className="text-xs font-medium text-stone-500">Will be deleted</p>
                <ul className="mt-1.5 divide-y divide-stone-100 rounded-md border border-stone-200">
                  {plan.sections.map((s) => (
                    <li key={`${s.key}.${s.part}`} className="px-3 py-2">
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="font-medium text-stone-900">{s.label}</span>
                        <span className="text-xs tabular-nums text-stone-500">{rowsText(s.rows)}</span>
                      </div>
                      {s.items.length > 0 && <p className="mt-0.5 text-xs text-stone-500">{s.items.map((c) => `${c.label} ${n(c.rows)}`).join(' · ')}</p>}
                    </li>
                  ))}
                </ul>
              </div>

              {(plan.also.length > 0 || plan.links_cleared.length > 0) && (
                <div>
                  <p className="text-xs font-medium text-stone-500">Also happens</p>
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-stone-700">
                    {plan.also.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                    {plan.links_cleared.map((l) => (
                      <li key={l.label}>
                        {l.label} ({n(l.rows)}). The records themselves are kept.
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <label className="block">
                <span className="mb-1 block text-sm font-medium text-stone-700">
                  Type <span className="font-mono font-semibold">RESET</span> to confirm
                </span>
                <input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder="RESET" autoFocus className={inputClass} />
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
              <button type="button" onClick={closeModal} disabled={running} className={secondaryButton}>
                Cancel
              </button>
              <button type="button" onClick={runReset} disabled={running || confirmText.trim() !== 'RESET'} className={dangerButton}>
                {running ? 'Resetting…' : 'Reset now'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
