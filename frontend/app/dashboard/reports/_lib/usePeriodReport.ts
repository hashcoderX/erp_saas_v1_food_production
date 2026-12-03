'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createApiClient } from '@/lib/apiClient';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Period shortcuts shared by the accounting and costing reports. */
export function periodPresets() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const q = Math.floor(m / 3);
  return [
    { key: 'this-month', label: 'This month', from: iso(new Date(y, m, 1)), to: iso(now) },
    { key: 'last-month', label: 'Last month', from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) },
    { key: 'this-quarter', label: 'This quarter', from: iso(new Date(y, q * 3, 1)), to: iso(now) },
    { key: 'tax-year', label: 'Tax year (Apr–Mar)', from: iso(new Date(m >= 3 ? y : y - 1, 3, 1)), to: iso(now) },
  ];
}

export const money = (v: number | null | undefined) => Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const nice = (s?: string | null) => (typeof s === 'string' && s ? new Date(`${s.slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** Loads a report for a date range, with sign-in handling and errors. */
export function usePeriodReport<T>(endpoint: string) {
  const router = useRouter();
  const presets = useMemo(() => periodPresets(), []);
  const [token, setToken] = useState('');
  const [preset, setPreset] = useState('this-month');
  const [from, setFrom] = useState(presets[0].from);
  const [to, setTo] = useState(presets[0].to);
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const stored = localStorage.getItem('token');
    if (!stored) {
      router.push('/');
      return;
    }
    setToken(stored);
  }, [router]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setLoading(true);
      setError('');
      const res = await createApiClient(token).get(endpoint, { params: { from, to } });
      setData(res.data?.data || null);
    } catch (e) {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg || 'The report could not be loaded.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [token, endpoint, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const choose = (key: string) => {
    const p = presets.find((x) => x.key === key);
    setPreset(key);
    if (p) {
      setFrom(p.from);
      setTo(p.to);
    }
  };

  return {
    token, data, loading, error, presets, preset, from, to, choose,
    setFrom: (v: string) => { setFrom(v); setPreset('custom'); },
    setTo: (v: string) => { setTo(v); setPreset('custom'); },
  };
}

/** Excel would run a cell starting with = + - @ as a formula (CSV injection). */
export function downloadCsv(name: string, rows: unknown[][]) {
  const cell = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
