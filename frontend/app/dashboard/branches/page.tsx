'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import BranchSnapshot from './BranchSnapshot';

interface Company {
  id: number;
  name: string;
  email: string;
  address: string;
  phone: string;
  website: string;
  created_at: string;
  updated_at: string;
}

type ApiError = { response?: { data?: { message?: string; errors?: Record<string, string[]> } } };

const errorMessage = (err: unknown, fallback: string) => {
  const data = (err as ApiError)?.response?.data;
  return (data?.errors && Object.values(data.errors).flat()[0]) || data?.message || fallback;
};

const emptyForm = { name: '', email: '', phone: '', address: '', website: '' };

const primaryButton =
  'inline-flex items-center justify-center rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50';
const secondaryButton =
  'inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50';
const smallButton =
  'inline-flex items-center justify-center rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-50';
const inputClass =
  'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 placeholder-stone-400 outline-none transition focus:border-stone-500 focus:ring-2 focus:ring-emerald-600/20';
const labelClass = 'mb-1 block text-sm font-medium text-stone-700';

export default function Branches() {
  const router = useRouter();
  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';

  const [token, setToken] = useState('');
  const [companies, setCompanies] = useState<Company[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [search, setSearch] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [deleting, setDeleting] = useState<Company | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [notice, setNotice] = useState('');
  const [viewing, setViewing] = useState<Company | null>(null);

  const loadCompanies = useCallback(
    async (authToken: string) => {
      try {
        const response = await axios.get(`${API_URL}/api/companies`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        const rows = response.data?.data || response.data || [];
        setCompanies(Array.isArray(rows) ? rows : []);
        setListError('');
      } catch (err) {
        setListError(errorMessage(err, 'Could not load branches.'));
      } finally {
        setListLoading(false);
      }
    },
    [API_URL],
  );

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }
    Promise.resolve().then(() => {
      setToken(storedToken);
      loadCompanies(storedToken);
    });
  }, [router, loadCompanies]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return companies;
    return companies.filter((c) =>
      [c.name, c.email, c.phone, c.address, c.website].some((v) => String(v || '').toLowerCase().includes(q)),
    );
  }, [companies, search]);

  const set = (key: keyof typeof emptyForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const openCreate = () => {
    setEditingCompany(null);
    setForm(emptyForm);
    setFormError('');
    setShowForm(true);
  };

  const openEdit = (company: Company) => {
    setEditingCompany(company);
    setForm({
      name: company.name || '',
      email: company.email || '',
      phone: company.phone || '',
      address: company.address || '',
      website: company.website || '',
    });
    setFormError('');
    setShowForm(true);
  };

  const closeForm = () => {
    if (saving) return;
    setShowForm(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const headers = { Authorization: `Bearer ${token}` };
      if (editingCompany) {
        await axios.put(`${API_URL}/api/companies/${editingCompany.id}`, form, { headers });
      } else {
        await axios.post(`${API_URL}/api/companies`, form, { headers });
      }
      setShowForm(false);
      setNotice(editingCompany ? `${form.name} was updated.` : `${form.name} was added.`);
      await loadCompanies(token);
    } catch (err) {
      setFormError(errorMessage(err, 'Could not save the branch. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await axios.delete(`${API_URL}/api/companies/${deleting.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setNotice(`${deleting.name} was deleted.`);
      setDeleting(null);
      await loadCompanies(token);
    } catch (err) {
      setDeleteError(errorMessage(err, 'Could not delete the branch.'));
    } finally {
      setDeleteBusy(false);
    }
  };

  if (!token) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <div className="w-full px-4 py-6 sm:px-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Branches</h1>
            <p className="mt-1 text-sm text-stone-500">Your business locations and their contact details. Select a branch to see its performance.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => router.push('/dashboard')} className={secondaryButton}>
              Back to dashboard
            </button>
            <button type="button" onClick={openCreate} className={primaryButton}>
              Add branch
            </button>
          </div>
        </div>

        {notice && (
          <div className="mt-5 flex items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')} className="text-emerald-700 hover:text-emerald-900" aria-label="Dismiss">
              ✕
            </button>
          </div>
        )}

        {/* Toolbar */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-stone-500">
            {listLoading
              ? 'Loading…'
              : search
                ? `${filtered.length} of ${companies.length} branches`
                : `${companies.length} ${companies.length === 1 ? 'branch' : 'branches'}`}
          </p>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, phone or address"
            className={`${inputClass} sm:w-80`}
          />
        </div>

        {/* List */}
        <div className="mt-3 overflow-hidden rounded-lg border border-stone-200 bg-white">
          {listError ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm text-rose-700">{listError}</p>
              <button
                type="button"
                onClick={() => {
                  setListLoading(true);
                  loadCompanies(token);
                }}
                className={`${secondaryButton} mt-4`}
              >
                Try again
              </button>
            </div>
          ) : listLoading ? (
            <p className="px-5 py-10 text-center text-sm text-stone-500">Loading branches…</p>
          ) : companies.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm font-medium text-stone-800">No branches yet</p>
              <p className="mt-1 text-sm text-stone-500">Add your first location to use it on documents and reports.</p>
              <button type="button" onClick={openCreate} className={`${primaryButton} mt-4`}>
                Add branch
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-stone-500">No branches match “{search}”.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="border-b border-stone-200 bg-stone-50 text-left text-xs font-medium text-stone-500">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Branch</th>
                    <th className="px-5 py-2.5 font-medium">Phone</th>
                    <th className="px-5 py-2.5 font-medium">Address</th>
                    <th className="px-5 py-2.5 font-medium">Website</th>
                    <th className="px-5 py-2.5 text-right font-medium">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filtered.map((company) => (
                    <tr key={company.id} onClick={() => setViewing(company)} className="cursor-pointer align-top hover:bg-stone-50">
                      <td className="px-5 py-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewing(company);
                          }}
                          className="text-left font-medium text-stone-900 underline-offset-2 hover:underline"
                        >
                          {company.name}
                        </button>
                        <p className="text-xs text-stone-500">{company.email}</p>
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-stone-700">
                        {company.phone || <span className="text-stone-400">—</span>}
                      </td>
                      <td className="max-w-xs px-5 py-3 text-stone-700">
                        {company.address || <span className="text-stone-400">—</span>}
                      </td>
                      <td className="px-5 py-3">
                        {company.website ? (
                          <a
                            href={company.website}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="text-stone-700 underline decoration-stone-300 underline-offset-2 hover:text-emerald-700"
                          >
                            {company.website.replace(/^https?:\/\//, '')}
                          </a>
                        ) : (
                          <span className="text-stone-400">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex gap-2">
                          <button type="button" onClick={() => setViewing(company)} className={smallButton}>
                            Snapshot
                          </button>
                          <button type="button" onClick={() => openEdit(company)} className={smallButton}>
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError('');
                              setDeleting(company);
                            }}
                            className="inline-flex items-center justify-center rounded-md border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {viewing && <BranchSnapshot branchId={viewing.id} branchName={viewing.name} token={token} onClose={() => setViewing(null)} />}

      {/* Add / edit */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="branch-form-title">
          <div className="absolute inset-0 bg-stone-900/40" onClick={closeForm} />
          <div className="relative w-full max-w-lg rounded-lg border border-stone-200 bg-white">
            <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4">
              <h2 id="branch-form-title" className="text-base font-semibold">
                {editingCompany ? `Edit ${editingCompany.name}` : 'Add branch'}
              </h2>
              <button type="button" onClick={closeForm} className="text-stone-400 hover:text-stone-700" aria-label="Close">
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="space-y-4 px-5 py-5">
                <div>
                  <label htmlFor="branch-name" className={labelClass}>
                    Branch name
                  </label>
                  <input id="branch-name" type="text" value={form.name} onChange={set('name')} className={inputClass} required autoFocus />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="branch-email" className={labelClass}>
                      Email
                    </label>
                    <input id="branch-email" type="email" value={form.email} onChange={set('email')} className={inputClass} required />
                  </div>
                  <div>
                    <label htmlFor="branch-phone" className={labelClass}>
                      Phone <span className="font-normal text-stone-400">(optional)</span>
                    </label>
                    <input id="branch-phone" type="tel" value={form.phone} onChange={set('phone')} className={inputClass} />
                  </div>
                </div>
                <div>
                  <label htmlFor="branch-address" className={labelClass}>
                    Address <span className="font-normal text-stone-400">(optional)</span>
                  </label>
                  <textarea id="branch-address" value={form.address} onChange={set('address')} rows={3} className={inputClass} />
                </div>
                <div>
                  <label htmlFor="branch-website" className={labelClass}>
                    Website <span className="font-normal text-stone-400">(optional)</span>
                  </label>
                  <input
                    id="branch-website"
                    type="url"
                    value={form.website}
                    onChange={set('website')}
                    placeholder="https://"
                    className={inputClass}
                  />
                </div>
                {formError && <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>}
              </div>

              <div className="flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
                <button type="button" onClick={closeForm} className={secondaryButton}>
                  Cancel
                </button>
                <button type="submit" disabled={saving} className={primaryButton}>
                  {saving ? 'Saving…' : editingCompany ? 'Save changes' : 'Add branch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete confirm */}
      {deleting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-labelledby="branch-delete-title">
          <div className="absolute inset-0 bg-stone-900/40" onClick={() => !deleteBusy && setDeleting(null)} />
          <div className="relative w-full max-w-md rounded-lg border border-stone-200 bg-white">
            <div className="px-5 py-5">
              <h2 id="branch-delete-title" className="text-base font-semibold">
                Delete {deleting.name}?
              </h2>
              <p className="mt-2 text-sm text-stone-600">This removes the branch and its details. It cannot be undone.</p>
              {deleteError && <p className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{deleteError}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
              <button type="button" onClick={() => setDeleting(null)} disabled={deleteBusy} className={secondaryButton}>
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleteBusy}
                className="inline-flex items-center justify-center rounded-md bg-rose-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {deleteBusy ? 'Deleting…' : 'Delete branch'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
