'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import {
  BUSINESS_MODELS,
  PAYMENT_TERMS,
  businessSummary,
  supplyPrice,
  type BusinessModel,
  type OutletBusiness,
  type PaymentTerms,
} from '@/lib/outletBusiness';
import { posLinkUrl } from '@/lib/posApi';

interface Outlet extends Partial<OutletBusiness> {
  cashiers_count?: number;
  active_cashiers_count?: number;
  id: number;
  name: string;
  code: string;
  manager_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  status: 'active' | 'inactive';
  /** Identifies the outlet in its POS link, /outlet-pos/access/{key}. */
  pos_access_key?: string | null;
  user?: {
    id: number;
    name: string;
    email: string;
  } | null;
  created_at: string;
  updated_at: string;
}

/** Returns what is missing from a password, or '' when it meets the strong-password rule. */
const passwordProblem = (p: string): string => {
  const missing = [
    p.length < 8 && 'at least 8 characters',
    !/[a-z]/.test(p) && 'a lower case letter',
    !/[A-Z]/.test(p) && 'an upper case letter',
    !/[0-9]/.test(p) && 'a number',
    !/[^A-Za-z0-9]/.test(p) && 'a symbol (for example # @ ! %)',
  ].filter(Boolean);
  return missing.length ? `The outlet login password needs ${missing.join(', ')}.` : '';
};

/** Company-owned by default; a franchise needs its discount and payment terms. */
const emptyBusinessForm = {
  business_model: 'company_owned' as BusinessModel,
  franchise_discount: '',
  payment_terms: 'on_delivery' as PaymentTerms,
  credit_days: '30',
};

const businessFormFrom = (outlet: Outlet): typeof emptyBusinessForm => ({
  business_model: outlet.business_model || 'company_owned',
  franchise_discount: outlet.franchise_discount != null ? String(Number(outlet.franchise_discount)) : '',
  payment_terms: outlet.payment_terms || 'on_delivery',
  credit_days: outlet.credit_days ? String(outlet.credit_days) : '30',
});

export default function OutletManagementPage() {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [editingOutlet, setEditingOutlet] = useState<Outlet | null>(null);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [noticeTitle, setNoticeTitle] = useState('Notice');
  const [noticeMessage, setNoticeMessage] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Outlet | null>(null);
  const [deleting, setDeleting] = useState(false);
  const router = useRouter();

  const [formData, setFormData] = useState({
    name: '',
    code: '',
    manager_name: '',
    email: '',
    phone: '',
    address: '',
    status: 'active' as 'active' | 'inactive',
    outlet_user_name: '',
    outlet_user_email: '',
    outlet_user_password: '',
    ...emptyBusinessForm,
  });

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
    }
  }, [router]);

  useEffect(() => {
    if (token) {
      fetchOutlets();
    }
  }, [token]);

  const fetchOutlets = async () => {
    try {
      setLoading(true);
      const response = await axios.get('/api/outlets', {
        headers: { Authorization: `Bearer ${token}` },
        params: { per_page: 100 }
      });

      const data = response.data.success ? (response.data.data.data || response.data.data || []) : [];
      setOutlets(data);
    } catch (error) {
      console.error('Error fetching outlets:', error);
      setOutlets([]);
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setFormData({
      name: '',
      code: '',
      manager_name: '',
      email: '',
      phone: '',
      address: '',
      status: 'active',
      outlet_user_name: '',
      outlet_user_email: '',
      outlet_user_password: '',
      ...emptyBusinessForm,
    });
    setEditingOutlet(null);
  };

  const openCreate = () => {
    resetForm();
    setShowModal(true);
  };

  const [copiedId, setCopiedId] = useState<number | null>(null);

  /** Copies the outlet's POS link; if the browser won't allow it, shows the link to copy by hand. */
  const copyPosLink = async (outlet: Outlet) => {
    if (!outlet.pos_access_key) return;
    const url = posLinkUrl(outlet.pos_access_key);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(outlet.id);
      window.setTimeout(() => setCopiedId((id) => (id === outlet.id ? null : id)), 2000);
    } catch {
      showNotice(`POS link for ${outlet.name}`, `Open this on the outlet's POS machine:
${url}`);
    }
  };

  const showNotice = (title: string, message: string) => {
    setNoticeTitle(title);
    setNoticeMessage(message);
    setNoticeOpen(true);
  };

  const openEdit = (outlet: Outlet) => {
    setEditingOutlet(outlet);
    setFormData({
      name: outlet.name,
      code: outlet.code,
      manager_name: outlet.manager_name || '',
      email: outlet.email || '',
      phone: outlet.phone || '',
      address: outlet.address || '',
      status: outlet.status,
      outlet_user_name: outlet.user?.name || '',
      outlet_user_email: outlet.user?.email || '',
      outlet_user_password: '',
      ...businessFormFrom(outlet),
    });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOutlet) {
      const problem = passwordProblem(formData.outlet_user_password);
      if (problem) {
        showNotice('Choose a stronger password', problem);
        return;
      }
    }
    try {
      setSaving(true);
      if (editingOutlet) {
        const updatePayload = {
          name: formData.name,
          code: formData.code,
          manager_name: formData.manager_name,
          email: formData.email,
          phone: formData.phone,
          address: formData.address,
          status: formData.status,
          business_model: formData.business_model,
          franchise_discount: formData.franchise_discount,
          payment_terms: formData.payment_terms,
          credit_days: formData.credit_days,
        };
        await axios.put(`/api/outlets/${editingOutlet.id}`, updatePayload, {
          headers: { Authorization: `Bearer ${token}` }
        });
      } else {
        const createRes = await axios.post('/api/outlets', formData, {
          headers: { Authorization: `Bearer ${token}` }
        });

        const createdOutlet = createRes?.data?.data;
        if (createdOutlet?.id) {
          // Next step: register the cashiers who work at its counters.
          router.push(`/dashboard/outlets/cashiers/${createdOutlet.id}?added=1`);
          return;
        }
        showNotice('Outlet added', `Outlet code: ${formData.code}\nOutlet login email: ${formData.outlet_user_email}`);
      }

      setShowModal(false);
      resetForm();
      fetchOutlets();
    } catch (error: any) {
      console.error('Error saving outlet:', error);
      const data = error?.response?.data;
      const fieldErrors = data?.errors ? (Object.values(data.errors) as string[][]).flat() : [];
      showNotice('Outlet not saved', fieldErrors.length ? fieldErrors.join(String.fromCharCode(10)) : data?.message || 'The outlet could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (outlet: Outlet) => {
    setDeleteTarget(outlet);
    setDeleteConfirmOpen(true);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) {
      return;
    }

    try {
      setDeleting(true);
      await axios.delete(`/api/outlets/${deleteTarget.id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setDeleteConfirmOpen(false);
      setDeleteTarget(null);
      fetchOutlets();
    } catch (error: any) {
      console.error('Error deleting outlet:', error);
      showNotice('Outlet not deleted', error?.response?.data?.message || 'The outlet could not be deleted. Try again.');
    } finally {
      setDeleting(false);
    }
  };

  const activeOutlets = outlets.filter((outlet) => outlet.status === 'active').length;
  const inputCls = 'w-full rounded-lg border border-stone-300 p-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-emerald-600 focus:outline-none focus:ring-1 focus:ring-emerald-600';
  const labelCls = 'mb-1 block text-sm font-medium text-stone-700';
  const closeForm = () => {
    setShowModal(false);
    resetForm();
  };

  if (loading) {
    return <PageSkeleton />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">All outlets</h2>
          <p className="mt-1 text-sm text-stone-500">
            {outlets.length === 1 ? '1 outlet' : `${outlets.length} outlets`}, {activeOutlets} active.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          Add outlet
        </button>
      </div>

      <section className="rounded-lg border border-stone-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs text-stone-500">
              <tr>
                <th className="px-4 py-3 font-medium">Outlet</th>
                <th className="px-4 py-3 font-medium">Manager</th>
                <th className="px-4 py-3 font-medium">Login</th>
                <th className="px-4 py-3 font-medium">Phone</th>
                <th className="px-4 py-3 font-medium">Cashiers</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {outlets.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-stone-500">
                    No outlets yet.{' '}
                    <button type="button" onClick={openCreate} className="text-emerald-700 hover:underline">Add the first one</button>.
                  </td>
                </tr>
              ) : (
                outlets.map((outlet) => (
                  <tr key={outlet.id} className="hover:bg-stone-50">
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="font-medium text-stone-900">{outlet.name}</div>
                      <div className="text-xs text-stone-500">
                        {outlet.code} · {businessSummary(outlet)}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-stone-600">{outlet.manager_name || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-stone-600">{outlet.user?.email || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-stone-600">{outlet.phone || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <Link href={`/dashboard/outlets/cashiers/${outlet.id}`} className={outlet.cashiers_count ? 'text-stone-700 hover:underline' : 'text-amber-700 hover:underline'}>
                        {!outlet.cashiers_count
                          ? 'None yet'
                          : outlet.active_cashiers_count === outlet.cashiers_count
                            ? `${outlet.cashiers_count}`
                            : `${outlet.active_cashiers_count} of ${outlet.cashiers_count} on`}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className={`inline-flex items-center gap-1.5 text-xs ${outlet.status === 'active' ? 'text-emerald-700' : 'text-stone-500'}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${outlet.status === 'active' ? 'bg-emerald-500' : 'bg-stone-400'}`} />
                        {outlet.status === 'active' ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="flex justify-end gap-4">
                        {outlet.pos_access_key && outlet.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => copyPosLink(outlet)}
                            title="Copy the link that opens this outlet's POS"
                            className="text-stone-700 hover:text-stone-900 hover:underline"
                          >
                            {copiedId === outlet.id ? 'Link copied' : 'POS link'}
                          </button>
                        )}
                        <Link href={`/dashboard/outlets/cashiers/${outlet.id}`} className="text-stone-700 hover:text-stone-900 hover:underline">Cashiers</Link>
                        <Link href={`/dashboard/outlets/account/${outlet.id}`} className="text-stone-700 hover:text-stone-900 hover:underline">Account</Link>
                        <Link href={`/dashboard/outlets/store/${outlet.id}`} className="text-stone-700 hover:text-stone-900 hover:underline">Stock</Link>
                        <Link href={`/dashboard/outlets/sales/${outlet.id}`} className="text-stone-700 hover:text-stone-900 hover:underline">Sales</Link>
                        <button type="button" onClick={() => openEdit(outlet)} className="text-emerald-700 hover:underline">Edit</button>
                        <button type="button" onClick={() => handleDelete(outlet)} className="text-rose-600 hover:underline">Delete</button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="outlet-form-title">
          <form onSubmit={handleSave} className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl bg-white shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-stone-200 px-5 py-4">
              <div>
                <h3 id="outlet-form-title" className="text-base font-semibold text-stone-900">
                  {editingOutlet ? `Edit ${editingOutlet.name}` : 'Add outlet'}
                </h3>
                {!editingOutlet && (
                  <p className="mt-0.5 text-sm text-stone-500">You&apos;ll get its POS link and register its cashiers next.</p>
                )}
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
              <fieldset>
                <legend className="mb-3 text-sm font-semibold text-stone-900">Outlet</legend>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="outlet-name" className={labelCls}>Name</label>
                    <input
                      id="outlet-name"
                      type="text"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className={inputCls}
                      placeholder="Kandy town"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="outlet-code" className={labelCls}>Code</label>
                    <input
                      id="outlet-code"
                      type="text"
                      value={formData.code}
                      onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                      className={inputCls}
                      placeholder="OUT001"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="outlet-manager" className={labelCls}>Manager</label>
                    <input
                      id="outlet-manager"
                      type="text"
                      value={formData.manager_name}
                      onChange={(e) => setFormData({ ...formData, manager_name: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="outlet-status" className={labelCls}>Status</label>
                    <select
                      id="outlet-status"
                      value={formData.status}
                      onChange={(e) => setFormData({ ...formData, status: e.target.value as 'active' | 'inactive' })}
                      className={inputCls}
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>
                </div>
              </fieldset>

              <fieldset>
                <legend className="mb-3 text-sm font-semibold text-stone-900">Business model</legend>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {BUSINESS_MODELS.map((model) => (
                    <label
                      key={model.value}
                      className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-sm ${
                        formData.business_model === model.value ? 'border-emerald-600 bg-emerald-50/60' : 'border-stone-300 hover:bg-stone-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="business_model"
                        value={model.value}
                        checked={formData.business_model === model.value}
                        onChange={() => setFormData({ ...formData, business_model: model.value })}
                        className="mt-0.5 accent-emerald-600"
                      />
                      <span>
                        <span className="block font-medium text-stone-900">{model.label}</span>
                        <span className="block text-xs text-stone-500">{model.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>

                {formData.business_model === 'franchise' && (
                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="franchise-discount" className={labelCls}>Discount off selling price</label>
                      <div className="relative">
                        <input
                          id="franchise-discount"
                          type="number"
                          min={0}
                          max={99.99}
                          step="0.01"
                          value={formData.franchise_discount}
                          onChange={(e) => setFormData({ ...formData, franchise_discount: e.target.value })}
                          className={`${inputCls} pr-8 tabular-nums`}
                          placeholder="30"
                          required
                        />
                        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-stone-500">%</span>
                      </div>
                      {formData.franchise_discount !== '' && Number(formData.franchise_discount) >= 0 && Number(formData.franchise_discount) < 100 && (
                        <p className="mt-1 text-xs text-stone-500">
                          An item that sells for 100.00 is supplied to this outlet for{' '}
                          <span className="font-medium tabular-nums text-stone-700">{supplyPrice(100, Number(formData.franchise_discount)).toFixed(2)}</span>.
                        </p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="payment-terms" className={labelCls}>Pays for stock</label>
                      <div className="flex gap-2">
                        <select
                          id="payment-terms"
                          value={formData.payment_terms}
                          onChange={(e) => setFormData({ ...formData, payment_terms: e.target.value as PaymentTerms })}
                          className={inputCls}
                        >
                          {PAYMENT_TERMS.map((terms) => (
                            <option key={terms.value} value={terms.value}>{terms.label}</option>
                          ))}
                        </select>
                        {formData.payment_terms === 'credit' && (
                          <div className="relative w-36 shrink-0">
                            <input
                              type="number"
                              min={1}
                              max={365}
                              value={formData.credit_days}
                              onChange={(e) => setFormData({ ...formData, credit_days: e.target.value })}
                              className={`${inputCls} pr-11 tabular-nums`}
                              aria-label="Credit days"
                              required
                            />
                            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-stone-500">days</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </fieldset>

              <fieldset>
                <legend className="mb-3 text-sm font-semibold text-stone-900">Contact</legend>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="outlet-phone" className={labelCls}>Phone</label>
                    <input
                      id="outlet-phone"
                      type="text"
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      className={inputCls}
                      placeholder="077 123 4567"
                    />
                  </div>
                  <div>
                    <label htmlFor="outlet-email" className={labelCls}>Email</label>
                    <input
                      id="outlet-email"
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="outlet-address" className={labelCls}>Address</label>
                    <textarea
                      id="outlet-address"
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      className={`${inputCls} resize-y`}
                      rows={3}
                    />
                  </div>
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-sm font-semibold text-stone-900">Outlet login</legend>
                <p className="mb-3 mt-0.5 text-sm text-stone-500">The outlet&apos;s main account, usually the manager. Each cashier gets a login of their own.</p>
                {!editingOutlet ? (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="outlet-user-name" className={labelCls}>Staff name</label>
                      <input
                        id="outlet-user-name"
                        type="text"
                        value={formData.outlet_user_name}
                        onChange={(e) => setFormData({ ...formData, outlet_user_name: e.target.value })}
                        className={inputCls}
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="outlet-user-email" className={labelCls}>Login email</label>
                      <input
                        id="outlet-user-email"
                        type="email"
                        value={formData.outlet_user_email}
                        onChange={(e) => setFormData({ ...formData, outlet_user_email: e.target.value })}
                        className={inputCls}
                        required
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="outlet-user-password" className={labelCls}>Password</label>
                      <input
                        id="outlet-user-password"
                        type="password"
                        value={formData.outlet_user_password}
                        onChange={(e) => setFormData({ ...formData, outlet_user_password: e.target.value })}
                        className={inputCls}
                        minLength={8}
                        autoComplete="new-password"
                        required
                      />
                      <p className={`mt-1 text-xs ${formData.outlet_user_password && passwordProblem(formData.outlet_user_password) ? 'text-rose-600' : 'text-stone-500'}`}>
                        At least 8 characters, with upper and lower case letters, a number and a symbol.
                      </p>
                    </div>
                  </div>
                ) : (
                  <dl className="grid grid-cols-1 gap-x-4 gap-y-2 rounded-lg bg-stone-50 px-4 py-3 text-sm sm:grid-cols-[auto_1fr]">
                    <dt className="text-stone-500">Staff name</dt>
                    <dd className="text-stone-900">{formData.outlet_user_name || 'Not linked'}</dd>
                    <dt className="text-stone-500">Login email</dt>
                    <dd className="text-stone-900">{formData.outlet_user_email || 'Not linked'}</dd>
                  </dl>
                )}
              </fieldset>
            </div>

            <div className="flex justify-end gap-3 border-t border-stone-200 px-5 py-3">
              <button
                type="button"
                onClick={closeForm}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? 'Saving…' : editingOutlet ? 'Save changes' : 'Add outlet'}
              </button>
            </div>
          </form>
        </div>
      )}

      {noticeOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-900/50 p-4" role="alertdialog" aria-modal="true" aria-labelledby="notice-title">
          <div className="w-full max-w-md rounded-xl bg-white shadow-xl">
            <div className="border-b border-stone-200 px-5 py-4">
              <h3 id="notice-title" className="text-base font-semibold text-stone-900">{noticeTitle}</h3>
            </div>
            <p className="whitespace-pre-line px-5 py-4 text-sm leading-6 text-stone-600">{noticeMessage}</p>
            <div className="flex justify-end border-t border-stone-200 px-5 py-3">
              <button
                type="button"
                onClick={() => setNoticeOpen(false)}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteConfirmOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-900/50 p-4" role="alertdialog" aria-modal="true" aria-labelledby="delete-title">
          <div className="w-full max-w-md rounded-xl bg-white shadow-xl">
            <div className="border-b border-stone-200 px-5 py-4">
              <h3 id="delete-title" className="text-base font-semibold text-stone-900">Delete outlet?</h3>
            </div>
            <p className="px-5 py-4 text-sm leading-6 text-stone-600">
              <span className="font-medium text-stone-900">{deleteTarget?.name}</span> will be removed. This can’t be undone.
            </p>
            <div className="flex justify-end gap-3 border-t border-stone-200 px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  setDeleteConfirmOpen(false);
                  setDeleteTarget(null);
                }}
                className="rounded-lg border border-stone-300 px-4 py-2 text-sm text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleting}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
