'use client';

import { useMemo, useState } from 'react';
import {
  api,
  CONDITION_LABELS,
  employeeName,
  errorMessage,
  today,
  ui,
  type Asset,
  type Lookups,
} from '../_lib/assets';
import { Drawer, Notice } from './ui';

type PendingFile = { file: File; type: 'invoice' | 'warranty' | 'photo' | 'other' };

const emptyForm = (nextCode: string) => ({
  asset_code: nextCode,
  name: '',
  category: '',
  company_id: '',
  department_id: '',
  purchase_date: today(),
  purchase_cost: '',
  supplier_id: '',
  serial_number: '',
  useful_life_years: '',
  depreciation_method: 'straight_line',
  depreciation_rate: '',
  residual_value: '0',
  current_market_value: '',
  condition: 'new',
  responsible_employee_id: '',
  status: 'active',
  notes: '',
});

const fromAsset = (a: Asset) => ({
  asset_code: a.asset_code,
  name: a.name,
  category: a.category,
  company_id: a.company_id ? String(a.company_id) : '',
  department_id: a.department_id ? String(a.department_id) : '',
  purchase_date: a.purchase_date,
  purchase_cost: String(Number(a.purchase_cost)),
  supplier_id: a.supplier_id ? String(a.supplier_id) : '',
  serial_number: a.serial_number || '',
  useful_life_years: String(Number(a.useful_life_years)),
  depreciation_method: a.depreciation_method,
  depreciation_rate: a.depreciation_rate ? String(Number(a.depreciation_rate)) : '',
  residual_value: String(Number(a.residual_value)),
  current_market_value: a.current_market_value ? String(Number(a.current_market_value)) : '',
  condition: a.condition,
  responsible_employee_id: a.responsible_employee_id ? String(a.responsible_employee_id) : '',
  status: ['active', 'in_maintenance', 'idle'].includes(a.status) ? a.status : 'active',
  notes: a.notes || '',
});

export default function AssetForm({
  asset,
  lookups,
  onClose,
  onSaved,
}: {
  asset?: Asset | null;
  lookups: Lookups;
  onClose: () => void;
  onSaved: (asset: Asset) => void;
}) {
  const editing = Boolean(asset);
  const [form, setForm] = useState(() => (asset ? fromAsset(asset) : emptyForm(lookups.nextCode)));
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (key: keyof ReturnType<typeof emptyForm>, value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const annualDepreciation = useMemo(() => {
    const cost = Number(form.purchase_cost || 0);
    const residual = Number(form.residual_value || 0);
    const life = Number(form.useful_life_years || 0);
    if (form.depreciation_method === 'straight_line') {
      return life > 0 ? Math.max(0, (cost - residual) / life) : 0;
    }
    return cost * (Number(form.depreciation_rate || 0) / 100);
  }, [form.purchase_cost, form.residual_value, form.useful_life_years, form.depreciation_method, form.depreciation_rate]);

  const addFiles = (list: FileList | null, type: PendingFile['type']) => {
    if (!list) return;
    setFiles((prev) => [...prev, ...Array.from(list).map((file) => ({ file, type }))].slice(0, 10));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload: Record<string, string> = { ...form };
      if (payload.depreciation_method !== 'declining_balance') payload.depreciation_rate = '';

      let saved: Asset;
      if (editing && asset) {
        const res = await api.put(`/api/assets/${asset.id}`, Object.fromEntries(Object.entries(payload).map(([k, v]) => [k, v === '' ? null : v])));
        saved = res.data;
        if (files.length) {
          const fd = new FormData();
          files.forEach((f, i) => {
            fd.append(`attachments[${i}]`, f.file);
            fd.append(`attachment_types[${i}]`, f.type);
          });
          await api.post(`/api/assets/${asset.id}/attachments`, fd);
        }
      } else {
        const fd = new FormData();
        Object.entries(payload).forEach(([key, value]) => {
          if (value !== '') fd.append(key, value);
        });
        files.forEach((f, i) => {
          fd.append(`attachments[${i}]`, f.file);
          fd.append(`attachment_types[${i}]`, f.type);
        });
        const res = await api.post('/api/assets', fd);
        saved = res.data;
      }
      onSaved(saved);
    } catch (err) {
      setError(errorMessage(err, 'Could not save the asset.'));
    } finally {
      setSaving(false);
    }
  };

  const section = 'space-y-4 border-t border-stone-200 pt-5 first:border-t-0 first:pt-0';
  const grid = 'grid grid-cols-1 gap-4 sm:grid-cols-2';

  return (
    <Drawer
      title={editing ? `Edit ${asset?.asset_code}` : 'Register asset'}
      subtitle={editing ? 'Branch and department are changed with a transfer, so history stays accurate.' : 'Record a new fixed asset.'}
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={saving} className={ui.secondaryButton}>
            Cancel
          </button>
          <button type="submit" form="asset-form" disabled={saving} className={ui.primaryButton}>
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Register asset'}
          </button>
        </>
      }
    >
      <form id="asset-form" onSubmit={submit} className="space-y-5">
        <Notice message={error} onClose={() => setError('')} />

        <div className={section}>
          <h4 className="text-sm font-semibold text-stone-900">Identification</h4>
          <div className={grid}>
            <label>
              <span className={ui.label}>Asset code</span>
              <input value={form.asset_code} onChange={(e) => set('asset_code', e.target.value)} disabled={editing} className={ui.input} placeholder="AST00001" />
              {!editing && <span className="mt-1 block text-xs text-stone-400">Leave as suggested or enter your own.</span>}
            </label>
            <label>
              <span className={ui.label}>Asset name *</span>
              <input value={form.name} onChange={(e) => set('name', e.target.value)} className={ui.input} placeholder="Industrial Mixing Machine" required />
            </label>
            <label>
              <span className={ui.label}>Category *</span>
              <select value={form.category} onChange={(e) => set('category', e.target.value)} className={ui.input} required>
                <option value="">Select category</option>
                {lookups.categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                {form.category && !lookups.categories.includes(form.category) && <option value={form.category}>{form.category}</option>}
              </select>
            </label>
            <label>
              <span className={ui.label}>Serial number</span>
              <input value={form.serial_number} onChange={(e) => set('serial_number', e.target.value)} className={ui.input} placeholder="MX-10025" />
            </label>
          </div>
        </div>

        <div className={section}>
          <h4 className="text-sm font-semibold text-stone-900">Location & responsibility</h4>
          <div className={grid}>
            <label>
              <span className={ui.label}>Branch</span>
              <select value={form.company_id} onChange={(e) => set('company_id', e.target.value)} disabled={editing} className={ui.input}>
                <option value="">Not assigned</option>
                {lookups.companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={ui.label}>Department</span>
              <select value={form.department_id} onChange={(e) => set('department_id', e.target.value)} disabled={editing} className={ui.input}>
                <option value="">Not assigned</option>
                {lookups.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="sm:col-span-2">
              <span className={ui.label}>Responsible employee</span>
              <select value={form.responsible_employee_id} onChange={(e) => set('responsible_employee_id', e.target.value)} className={ui.input}>
                <option value="">Not assigned</option>
                {lookups.employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {employeeName(emp)}
                    {emp.employee_code ? ` (${emp.employee_code})` : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className={section}>
          <h4 className="text-sm font-semibold text-stone-900">Purchase</h4>
          <div className={grid}>
            <label>
              <span className={ui.label}>Purchase date *</span>
              <input type="date" value={form.purchase_date} onChange={(e) => set('purchase_date', e.target.value)} className={ui.input} required />
            </label>
            <label>
              <span className={ui.label}>Purchase cost (Rs.) *</span>
              <input type="number" min="0" step="0.01" value={form.purchase_cost} onChange={(e) => set('purchase_cost', e.target.value)} className={ui.input} required />
            </label>
            <label className="sm:col-span-2">
              <span className={ui.label}>Supplier</span>
              <select value={form.supplier_id} onChange={(e) => set('supplier_id', e.target.value)} className={ui.input}>
                <option value="">Not recorded</option>
                {lookups.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className={section}>
          <h4 className="text-sm font-semibold text-stone-900">Depreciation & value</h4>
          <div className={grid}>
            <label>
              <span className={ui.label}>Useful life (years) *</span>
              <input type="number" min="0.1" step="0.1" value={form.useful_life_years} onChange={(e) => set('useful_life_years', e.target.value)} className={ui.input} required />
            </label>
            <label>
              <span className={ui.label}>Depreciation method *</span>
              <select value={form.depreciation_method} onChange={(e) => set('depreciation_method', e.target.value)} className={ui.input}>
                <option value="straight_line">Straight line</option>
                <option value="declining_balance">Declining balance</option>
              </select>
            </label>
            {form.depreciation_method === 'declining_balance' && (
              <label>
                <span className={ui.label}>Rate per year (%) *</span>
                <input type="number" min="0.01" max="100" step="0.01" value={form.depreciation_rate} onChange={(e) => set('depreciation_rate', e.target.value)} className={ui.input} required />
              </label>
            )}
            <label>
              <span className={ui.label}>Residual value (Rs.)</span>
              <input type="number" min="0" step="0.01" value={form.residual_value} onChange={(e) => set('residual_value', e.target.value)} className={ui.input} />
            </label>
            <label>
              <span className={ui.label}>Current market value (Rs.)</span>
              <input type="number" min="0" step="0.01" value={form.current_market_value} onChange={(e) => set('current_market_value', e.target.value)} className={ui.input} />
            </label>
          </div>
          {annualDepreciation > 0 && (
            <p className="text-xs text-stone-500">
              Roughly Rs. {annualDepreciation.toLocaleString('en-LK', { maximumFractionDigits: 2 })} depreciation in the first year.
            </p>
          )}
        </div>

        <div className={section}>
          <h4 className="text-sm font-semibold text-stone-900">Condition & status</h4>
          <div className={grid}>
            <label>
              <span className={ui.label}>Condition</span>
              <select value={form.condition} onChange={(e) => set('condition', e.target.value)} className={ui.input}>
                {Object.entries(CONDITION_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={ui.label}>Status</span>
              <select value={form.status} onChange={(e) => set('status', e.target.value)} className={ui.input}>
                <option value="active">Active</option>
                <option value="in_maintenance">In maintenance</option>
                <option value="idle">Idle</option>
              </select>
            </label>
            <label className="sm:col-span-2">
              <span className={ui.label}>Notes</span>
              <textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} className={`${ui.input} resize-none`} />
            </label>
          </div>
        </div>

        <div className={section}>
          <h4 className="text-sm font-semibold text-stone-900">Attachments</h4>
          <p className="text-xs text-stone-500">Invoice, warranty card, photos. PDF, images, Word or Excel, up to 10 MB each.</p>
          <div className="flex flex-wrap gap-2">
            {(['invoice', 'warranty', 'photo', 'other'] as const).map((type) => (
              <label key={type} className={`${ui.secondaryButton} cursor-pointer px-3 py-1.5 text-xs capitalize`}>
                + {type}
                <input
                  type="file"
                  multiple
                  className="sr-only"
                  accept={type === 'photo' ? 'image/*' : '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx'}
                  onChange={(e) => {
                    addFiles(e.target.files, type);
                    e.target.value = '';
                  }}
                />
              </label>
            ))}
          </div>
          {files.length > 0 && (
            <ul className="divide-y divide-stone-100 rounded-md border border-stone-200">
              {files.map((f, i) => (
                <li key={`${f.file.name}-${i}`} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 truncate">
                    <span className="mr-2 rounded bg-stone-100 px-1.5 py-0.5 text-xs capitalize text-stone-600">{f.type}</span>
                    {f.file.name}
                  </span>
                  <button type="button" onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))} className="text-xs text-stone-500 hover:text-rose-600">
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </form>
    </Drawer>
  );
}
