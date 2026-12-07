'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import axios, { isAxiosError } from '@/lib/http';
import {
  POS_DEVICES,
  PRINTER_CONNECTIONS,
  PRINTER_PAPERS,
  deviceLabel,
  paperLabel,
  type OutletCashier,
  type PosDevice,
  type PrinterConnection,
  type PrinterPaper,
} from '@/lib/outletPos';
import { posLinkUrl } from '@/lib/posApi';

type OutletInfo = { id: number; name: string; code: string; status: string; pos_access_key?: string | null };

/** Returns what is missing from a password, or '' when it meets the strong-password rule. */
const passwordProblem = (p: string): string => {
  const missing = [
    p.length < 8 && 'at least 8 characters',
    !/[a-z]/.test(p) && 'a lower case letter',
    !/[A-Z]/.test(p) && 'an upper case letter',
    !/[0-9]/.test(p) && 'a number',
    !/[^A-Za-z0-9]/.test(p) && 'a symbol (for example # @ ! %)',
  ].filter(Boolean);
  return missing.length ? `The password needs ${missing.join(', ')}.` : '';
};

/** Device and paper size start empty so they are chosen on purpose. */
const emptyForm = {
  name: '',
  phone: '',
  email: '',
  password: '',
  status: 'active' as 'active' | 'inactive',
  counter_name: '',
  pos_device: '' as PosDevice | '',
  pos_screen_size: '',
  printer_paper: '' as PrinterPaper | '',
  printer_connection: 'usb' as PrinterConnection,
  has_barcode_scanner: false,
  has_cash_drawer: false,
  has_weighing_scale: false,
  pos_notes: '',
};

const formFrom = (c: OutletCashier): typeof emptyForm => ({
  name: c.name,
  phone: c.phone || '',
  email: c.email || '',
  password: '',
  status: c.status,
  counter_name: c.counter_name,
  pos_device: c.pos_device,
  pos_screen_size: c.pos_screen_size || '',
  printer_paper: c.printer_paper,
  printer_connection: c.printer_connection || 'usb',
  has_barcode_scanner: c.has_barcode_scanner,
  has_cash_drawer: c.has_cash_drawer,
  has_weighing_scale: c.has_weighing_scale,
  pos_notes: c.pos_notes || '',
});

const apiMessage = (error: unknown, fallback: string) => {
  if (isAxiosError(error)) {
    const data = error.response?.data as { message?: string; errors?: Record<string, string[]> } | undefined;
    const fieldErrors = data?.errors ? Object.values(data.errors).flat() : [];
    if (fieldErrors.length) return fieldErrors.join('\n');
    if (data?.message) return data.message;
  }
  return fallback;
};

export default function OutletCashiersPage() {
  const router = useRouter();
  const params = useParams<{ outletId: string }>();
  const outletId = String(params?.outletId || '');

  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [outlet, setOutlet] = useState<OutletInfo | null>(null);
  const [cashiers, setCashiers] = useState<OutletCashier[]>([]);
  const [justAdded, setJustAdded] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<OutletCashier | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [removeTarget, setRemoveTarget] = useState<OutletCashier | null>(null);
  const [removeError, setRemoveError] = useState('');
  const [removing, setRemoving] = useState(false);

  const [linkCopied, setLinkCopied] = useState(false);
  const [newLinkOpen, setNewLinkOpen] = useState(false);
  const [newLinkBusy, setNewLinkBusy] = useState(false);
  const [newLinkError, setNewLinkError] = useState('');
  const [linkNote, setLinkNote] = useState('');

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }
    setToken(storedToken);
    // Arrived straight after adding the outlet: say what to do next.
    setJustAdded(new URLSearchParams(window.location.search).get('added') === '1');
  }, [router]);

  const load = useCallback(async () => {
    if (!token || !outletId) return;
    try {
      const res = await axios.get(`/api/outlets/${outletId}/cashiers`, { headers: { Authorization: `Bearer ${token}` } });
      setOutlet(res.data?.data?.outlet || null);
      setCashiers(res.data?.data?.cashiers || []);
      setLoadError('');
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 401) {
        localStorage.removeItem('token');
        router.push('/');
        return;
      }
      setLoadError(isAxiosError(error) && error.response?.status === 404 ? 'This outlet no longer exists.' : apiMessage(error, 'The cashiers could not be loaded. Try again.'));
    } finally {
      setLoading(false);
    }
  }, [token, outletId, router]);

  useEffect(() => {
    load();
  }, [load]);

  const openAdd = () => {
    setEditing(null);
    setForm({ ...emptyForm, counter_name: `Counter ${cashiers.length + 1}` });
    setFormError('');
    setFormOpen(true);
  };

  const openEdit = (cashier: OutletCashier) => {
    setEditing(cashier);
    setForm(formFrom(cashier));
    setFormError('');
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!editing || form.password) {
      const problem = passwordProblem(form.password);
      if (problem) {
        setFormError(problem);
        return;
      }
    }
    try {
      setSaving(true);
      const headers = { Authorization: `Bearer ${token}` };
      if (editing) {
        await axios.put(`/api/outlets/${outletId}/cashiers/${editing.id}`, form, { headers });
      } else {
        await axios.post(`/api/outlets/${outletId}/cashiers`, form, { headers });
      }
      closeForm();
      setJustAdded(false);
      await load();
    } catch (error) {
      setFormError(apiMessage(error, 'The cashier could not be saved. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  const confirmRemove = async () => {
    if (!removeTarget) return;
    try {
      setRemoving(true);
      setRemoveError('');
      await axios.delete(`/api/outlets/${outletId}/cashiers/${removeTarget.id}`, { headers: { Authorization: `Bearer ${token}` } });
      setRemoveTarget(null);
      await load();
    } catch (error) {
      setRemoveError(apiMessage(error, 'The cashier could not be removed. Try again.'));
    } finally {
      setRemoving(false);
    }
  };

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      setLinkNote('Your browser blocked copying. Select the link and copy it.');
    }
  };

  // A new link stops the old one working for new sign-ins. Staff already signed in stay signed in.
  const makeNewLink = async () => {
    try {
      setNewLinkBusy(true);
      setNewLinkError('');
      const res = await axios.post(`/api/outlets/${outletId}/pos-link`, {}, { headers: { Authorization: `Bearer ${token}` } });
      const key = res.data?.data?.pos_access_key;
      setOutlet((o) => (o && key ? { ...o, pos_access_key: key } : o));
      setNewLinkOpen(false);
      setLinkNote('New link made. The old link no longer opens this outlet; send the new one to the outlet.');
    } catch (error) {
      setNewLinkError(apiMessage(error, 'A new link could not be made. Try again.'));
    } finally {
      setNewLinkBusy(false);
    }
  };

  if (loading) {
    return <PageSkeleton />;
  }

  const inputCls = 'w-full rounded-lg border border-stone-300 p-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600';
  const labelCls = 'mb-1 block text-sm font-medium text-stone-700';
  const optional = <span className="font-normal text-stone-400">(optional)</span>;
  const activeCount = cashiers.filter((c) => c.status === 'active').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/dashboard/outlets/management" className="text-sm text-stone-500 hover:text-stone-800">
            ← All outlets
          </Link>
          <h2 className="mt-2 text-lg font-semibold text-stone-900">{outlet ? `${outlet.name} cashiers` : 'Cashiers'}</h2>
          <p className="mt-1 text-sm text-stone-500">
            {outlet ? `${outlet.code} · ` : ''}Each cashier signs in with their own login at their own counter. The POS screens are laid out for that counter&apos;s machine and printer.
          </p>
        </div>
        {outlet && (
          <button
            type="button"
            onClick={openAdd}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Add cashier
          </button>
        )}
      </div>

      {justAdded && outlet && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {outlet.name} has been added. Its POS link is below; now register the cashiers who work there, one for each counter.
        </div>
      )}

      {outlet?.pos_access_key && !loadError && (
        <section className="rounded-lg border border-stone-200 bg-white px-5 py-4 shadow-sm" aria-labelledby="pos-link-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 id="pos-link-title" className="text-sm font-semibold text-stone-900">POS link</h3>
              <p className="mt-0.5 text-sm text-stone-500">
                Open this on the outlet&apos;s POS machines. Only {outlet.name}&apos;s own login and its cashiers can sign in through it.
                {outlet.status !== 'active' && ' It works again when the outlet is switched back on.'}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() => copyLink(posLinkUrl(outlet.pos_access_key as string))}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                {linkCopied ? 'Copied' : 'Copy link'}
              </button>
              <a
                href={posLinkUrl(outlet.pos_access_key)}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50"
              >
                Open
              </a>
              <button
                type="button"
                onClick={() => {
                  setNewLinkError('');
                  setNewLinkOpen(true);
                }}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50"
              >
                Make a new link
              </button>
            </div>
          </div>
          <input
            readOnly
            value={posLinkUrl(outlet.pos_access_key)}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="POS link"
            className="mt-3 w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 font-mono text-xs text-stone-700"
          />
          {linkNote && <p role="status" className="mt-2 text-sm text-stone-600">{linkNote}</p>}
        </section>
      )}

      {loadError ? (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadError}</div>
      ) : (
        <section className="rounded-lg border border-stone-200 bg-white shadow-sm">
          {cashiers.length > 0 && (
            <div className="border-b border-stone-200 px-5 py-3 text-sm text-stone-500">
              {cashiers.length === 1 ? '1 cashier' : `${cashiers.length} cashiers`}
              {activeCount !== cashiers.length ? `, ${activeCount} switched on` : ''}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-stone-50 text-left text-xs text-stone-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Cashier</th>
                  <th className="px-4 py-3 font-medium">Counter</th>
                  <th className="px-4 py-3 font-medium">Machine</th>
                  <th className="px-4 py-3 font-medium">Receipt printer</th>
                  <th className="px-4 py-3 font-medium">Also at the counter</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {cashiers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-stone-500">
                      No cashiers yet.{' '}
                      <button type="button" onClick={openAdd} className="text-emerald-700 hover:underline">Add the first one</button>.
                    </td>
                  </tr>
                ) : (
                  cashiers.map((c) => {
                    const extras = [c.has_cash_drawer && 'Cash drawer', c.has_barcode_scanner && 'Scanner', c.has_weighing_scale && 'Scale'].filter(Boolean);
                    return (
                      <tr key={c.id} className="align-top hover:bg-stone-50">
                        <td className="px-4 py-3">
                          <div className="font-medium text-stone-900">{c.name}</div>
                          <div className="text-xs text-stone-500">
                            {c.email}
                            {c.is_outlet_login ? ' · outlet login' : ''}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-stone-700">{c.counter_name}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-stone-700">
                          {deviceLabel(c.pos_device)}
                          {c.pos_screen_size && <div className="text-xs text-stone-500">{c.pos_screen_size}</div>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-stone-700">
                          {paperLabel(c.printer_paper)}
                          {c.printer_connection && (
                            <div className="text-xs text-stone-500">{PRINTER_CONNECTIONS.find((p) => p.value === c.printer_connection)?.label}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-stone-600">{extras.length ? extras.join(', ') : '—'}</td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span className={`inline-flex items-center gap-1.5 text-xs ${c.status === 'active' ? 'text-emerald-700' : 'text-stone-500'}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${c.status === 'active' ? 'bg-emerald-500' : 'bg-stone-400'}`} />
                            {c.status === 'active' ? 'On' : 'Switched off'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="flex justify-end gap-4">
                            <button type="button" onClick={() => openEdit(c)} className="text-emerald-700 hover:underline">Edit</button>
                            {!c.is_outlet_login && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRemoveError('');
                                  setRemoveTarget(c);
                                }}
                                className="text-rose-600 hover:underline"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="cashier-form-title">
          <form onSubmit={save} className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl bg-white shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-5 py-4">
              <div>
                <h3 id="cashier-form-title" className="text-base font-semibold text-stone-900">
                  {editing ? `Edit ${editing.name}` : 'Add cashier'}
                </h3>
                <p className="mt-0.5 text-sm text-stone-500">{outlet?.name}</p>
              </div>
              <button
                type="button"
                onClick={closeForm}
                className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                aria-label="Close"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5" aria-hidden="true">
                  <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            <div className="space-y-6 overflow-y-auto px-5 py-5">
              {formError && (
                <div role="alert" className="whitespace-pre-line rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{formError}</div>
              )}

              <fieldset>
                <legend className="mb-3 text-sm font-semibold text-stone-900">Cashier</legend>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="cashier-name" className={labelCls}>Name</label>
                    <input id="cashier-name" type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} required />
                  </div>
                  <div>
                    <label htmlFor="cashier-phone" className={labelCls}>Phone {optional}</label>
                    <input id="cashier-phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputCls} maxLength={20} />
                  </div>
                  <div>
                    <label htmlFor="cashier-email" className={labelCls}>Login email</label>
                    <input id="cashier-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} autoComplete="off" required />
                  </div>
                  <div>
                    <label htmlFor="cashier-password" className={labelCls}>
                      {editing ? <>New password {optional}</> : 'Password'}
                    </label>
                    <input
                      id="cashier-password"
                      type="password"
                      value={form.password}
                      onChange={(e) => setForm({ ...form, password: e.target.value })}
                      className={inputCls}
                      autoComplete="new-password"
                      required={!editing}
                    />
                    <p className={`mt-1 text-xs ${form.password && passwordProblem(form.password) ? 'text-rose-600' : 'text-stone-500'}`}>
                      {editing ? 'Leave blank to keep the current password. ' : ''}At least 8 characters, with upper and lower case letters, a number and a symbol.
                    </p>
                  </div>
                  {editing && (
                    <div className="sm:col-span-2">
                      <label className="flex cursor-pointer items-start gap-2 text-sm text-stone-700">
                        <input
                          type="checkbox"
                          checked={form.status === 'inactive'}
                          onChange={(e) => setForm({ ...form, status: e.target.checked ? 'inactive' : 'active' })}
                          className="mt-0.5 h-4 w-4 rounded border-stone-300 accent-emerald-600"
                        />
                        <span>
                          Switch off this cashier
                          <span className="block text-xs text-stone-500">They are signed out and can&apos;t sign in until switched back on. Their sales stay on record.</span>
                        </span>
                      </label>
                    </div>
                  )}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-semibold text-stone-900">Counter</legend>
                <p className="mb-3 mt-0.5 text-sm text-stone-500">Where this cashier works and the machine they sell from.</p>
                <div className="mb-4 sm:w-1/2 sm:pr-2">
                  <label htmlFor="counter-name" className={labelCls}>Counter name</label>
                  <input
                    id="counter-name"
                    type="text"
                    value={form.counter_name}
                    onChange={(e) => setForm({ ...form, counter_name: e.target.value })}
                    className={inputCls}
                    placeholder="Counter 1"
                    maxLength={50}
                    required
                  />
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {POS_DEVICES.map((device, i) => (
                    <label
                      key={device.value}
                      className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-sm ${
                        form.pos_device === device.value ? 'border-emerald-600 bg-emerald-50/60' : 'border-stone-300 hover:bg-stone-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="pos_device"
                        value={device.value}
                        checked={form.pos_device === device.value}
                        onChange={() => setForm({ ...form, pos_device: device.value })}
                        className="mt-0.5 accent-emerald-600"
                        required={i === 0}
                      />
                      <span>
                        <span className="block font-medium text-stone-900">{device.label}</span>
                        <span className="block text-xs text-stone-500">{device.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
                <div className="mt-4 sm:w-1/2 sm:pr-2">
                  <label htmlFor="pos-screen" className={labelCls}>Screen size {optional}</label>
                  <input
                    id="pos-screen"
                    type="text"
                    value={form.pos_screen_size}
                    onChange={(e) => setForm({ ...form, pos_screen_size: e.target.value })}
                    className={inputCls}
                    placeholder='e.g. 15.6"'
                    maxLength={20}
                  />
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-semibold text-stone-900">Receipt printer</legend>
                <p className="mb-3 mt-0.5 text-sm text-stone-500">Paper size sets the width of printed bills.</p>
                <div className="flex flex-wrap gap-2">
                  {PRINTER_PAPERS.map((paper, i) => (
                    <label
                      key={paper.value}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                        form.printer_paper === paper.value ? 'border-emerald-600 bg-emerald-50/60 text-stone-900' : 'border-stone-300 text-stone-700 hover:bg-stone-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="printer_paper"
                        value={paper.value}
                        checked={form.printer_paper === paper.value}
                        onChange={() => setForm({ ...form, printer_paper: paper.value })}
                        className="accent-emerald-600"
                        required={i === 0}
                      />
                      {paper.label}
                    </label>
                  ))}
                </div>
                {form.printer_paper !== 'none' && (
                  <div className="mt-4 sm:w-1/2 sm:pr-2">
                    <label htmlFor="printer-connection" className={labelCls}>Printer connects by</label>
                    <select
                      id="printer-connection"
                      value={form.printer_connection}
                      onChange={(e) => setForm({ ...form, printer_connection: e.target.value as PrinterConnection })}
                      className={inputCls}
                    >
                      {PRINTER_CONNECTIONS.map((connection) => (
                        <option key={connection.value} value={connection.value}>{connection.label}</option>
                      ))}
                    </select>
                  </div>
                )}

                <p className="mb-2 mt-5 text-sm font-medium text-stone-700">Also at the counter</p>
                <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-stone-700">
                  {([
                    ['has_barcode_scanner', 'Barcode scanner'],
                    ['has_cash_drawer', 'Cash drawer'],
                    ['has_weighing_scale', 'Weighing scale'],
                  ] as const).map(([key, label]) => (
                    <label key={key} className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={form[key]}
                        onChange={(e) => setForm({ ...form, [key]: e.target.checked })}
                        className="h-4 w-4 rounded border-stone-300 accent-emerald-600"
                      />
                      {label}
                    </label>
                  ))}
                </div>

                <div className="mt-4">
                  <label htmlFor="pos-notes" className={labelCls}>Notes {optional}</label>
                  <textarea
                    id="pos-notes"
                    value={form.pos_notes}
                    onChange={(e) => setForm({ ...form, pos_notes: e.target.value })}
                    className={`${inputCls} resize-y`}
                    rows={2}
                    maxLength={1000}
                    placeholder="Anything else about the counter, e.g. model numbers or where the screens face"
                  />
                </div>
              </fieldset>
            </div>

            <div className="flex justify-end gap-3 border-t border-stone-200 px-5 py-3">
              <button type="button" onClick={closeForm} className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-50">
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? 'Saving…' : editing ? 'Save changes' : 'Add cashier'}
              </button>
            </div>
          </form>
        </div>
      )}

      {newLinkOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-900/50 p-4" role="alertdialog" aria-modal="true" aria-labelledby="new-link-title">
          <div className="w-full max-w-md rounded-xl bg-white shadow-xl">
            <div className="border-b border-stone-200 px-5 py-4">
              <h3 id="new-link-title" className="text-base font-semibold text-stone-900">Make a new POS link?</h3>
            </div>
            <div className="space-y-3 px-5 py-4 text-sm leading-6 text-stone-600">
              <p>
                The current link stops working straight away, so nobody can sign in through it. Do this if the link was shared with someone who
                shouldn&apos;t have it. Cashiers already signed in stay signed in; send the new link to the outlet for its next sign-in.
              </p>
              {newLinkError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">{newLinkError}</p>}
            </div>
            <div className="flex justify-end gap-3 border-t border-stone-200 px-5 py-3">
              <button type="button" onClick={() => setNewLinkOpen(false)} className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-50">
                Cancel
              </button>
              <button
                type="button"
                onClick={makeNewLink}
                disabled={newLinkBusy}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {newLinkBusy ? 'Making…' : 'Make new link'}
              </button>
            </div>
          </div>
        </div>
      )}

      {removeTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-900/50 p-4" role="alertdialog" aria-modal="true" aria-labelledby="remove-title">
          <div className="w-full max-w-md rounded-xl bg-white shadow-xl">
            <div className="border-b border-stone-200 px-5 py-4">
              <h3 id="remove-title" className="text-base font-semibold text-stone-900">Remove {removeTarget.name}?</h3>
            </div>
            <div className="space-y-3 px-5 py-4 text-sm leading-6 text-stone-600">
              <p>
                Their login ({removeTarget.email}) and {removeTarget.counter_name} will be deleted. A cashier who has already made sales can&apos;t be
                removed; switch them off instead.
              </p>
              {removeError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">{removeError}</p>}
            </div>
            <div className="flex justify-end gap-3 border-t border-stone-200 px-5 py-3">
              <button type="button" onClick={() => setRemoveTarget(null)} className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-50">
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmRemove}
                disabled={removing}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {removing ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
