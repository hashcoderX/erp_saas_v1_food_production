'use client';

import { useState } from 'react';
import {
  api,
  CONDITION_LABELS,
  DISPOSAL_METHODS,
  employeeName,
  errorMessage,
  MAINTENANCE_TYPES,
  money,
  today,
  ui,
  type Asset,
  type Lookups,
} from '../_lib/assets';
import { Modal, Notice } from './ui';

export type AssetAction = 'revalue' | 'impair' | 'transfer' | 'maintenance' | 'dispose' | 'verify';

const TITLES: Record<AssetAction, string> = {
  revalue: 'Revalue asset',
  impair: 'Record impairment',
  transfer: 'Transfer asset',
  maintenance: 'Log maintenance',
  dispose: 'Dispose of asset',
  verify: 'Verify asset',
};

const SUBMIT_LABELS: Record<AssetAction, string> = {
  revalue: 'Save revaluation',
  impair: 'Record impairment',
  transfer: 'Transfer',
  maintenance: 'Save record',
  dispose: 'Dispose',
  verify: 'Confirm verification',
};

export default function AssetActionModal({
  action,
  asset,
  lookups,
  onClose,
  onDone,
}: {
  action: AssetAction;
  asset: Asset;
  lookups: Lookups;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState<Record<string, string>>(() => ({
    date: today(),
    new_value: asset.current_market_value ? String(Number(asset.current_market_value)) : '',
    impairment_amount: '',
    to_company_id: asset.company_id ? String(asset.company_id) : '',
    to_department_id: asset.department_id ? String(asset.department_id) : '',
    responsible_employee_id: asset.responsible_employee_id ? String(asset.responsible_employee_id) : '',
    maintenance_type: 'preventive',
    vendor: '',
    cost: '',
    next_due_date: '',
    status_after: 'active',
    condition_after: '',
    method: 'sale',
    sale_amount: '',
    buyer: '',
    found: '1',
    location_matches: '1',
    condition: asset.condition,
    notes: '',
  }));
  const set = (key: string, value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const buildPayload = () => {
    switch (action) {
      case 'revalue':
        return { revaluation_date: form.date, new_value: form.new_value, notes: form.notes || null };
      case 'impair':
        return { impairment_date: form.date, amount: form.impairment_amount, notes: form.notes };
      case 'transfer':
        return {
          transfer_date: form.date,
          to_company_id: form.to_company_id || null,
          to_department_id: form.to_department_id || null,
          responsible_employee_id: form.responsible_employee_id || null,
          reason: form.notes || null,
        };
      case 'maintenance':
        return {
          maintenance_date: form.date,
          maintenance_type: form.maintenance_type,
          vendor: form.vendor || null,
          cost: form.cost || null,
          description: form.notes,
          next_due_date: form.next_due_date || null,
          status_after: form.status_after || null,
          condition_after: form.condition_after || null,
        };
      case 'dispose':
        return {
          disposal_date: form.date,
          method: form.method,
          sale_amount: form.method === 'sale' ? form.sale_amount || 0 : null,
          buyer: form.buyer || null,
          notes: form.notes || null,
        };
      case 'verify':
        return {
          verification_date: form.date,
          found: form.found === '1',
          location_matches: form.location_matches === '1',
          condition: form.condition,
          notes: form.notes || null,
        };
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post(`/api/assets/${asset.id}/${action}`, buildPayload());
      onDone(`${TITLES[action].replace(' asset', '')} saved for ${asset.asset_code}.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const proceeds = Number(form.sale_amount || 0);
  const estimatedGain = action === 'dispose' && form.method === 'sale' ? proceeds - Number(asset.book_value) : null;

  return (
    <Modal
      title={TITLES[action]}
      subtitle={`${asset.asset_code} · ${asset.name}`}
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={saving} className={ui.secondaryButton}>
            Cancel
          </button>
          <button type="submit" form="asset-action-form" disabled={saving} className={action === 'dispose' ? ui.dangerButton : ui.primaryButton}>
            {saving ? 'Saving…' : SUBMIT_LABELS[action]}
          </button>
        </>
      }
    >
      <form id="asset-action-form" onSubmit={submit} className="space-y-4">
        <Notice message={error} onClose={() => setError('')} />

        <dl className="grid grid-cols-2 gap-3 rounded-md bg-stone-50 px-4 py-3 text-sm">
          <div>
            <dt className="text-xs text-stone-500">Book value</dt>
            <dd className="font-medium text-stone-900">{money(asset.book_value)}</dd>
          </div>
          <div>
            <dt className="text-xs text-stone-500">Location</dt>
            <dd className="font-medium text-stone-900">
              {asset.company?.name || 'No branch'}
              {asset.department?.name ? ` · ${asset.department.name}` : ''}
            </dd>
          </div>
        </dl>

        <label className="block">
          <span className={ui.label}>Date</span>
          <input type="date" value={form.date} onChange={(e) => set('date', e.target.value)} className={ui.input} required />
        </label>

        {action === 'revalue' && (
          <>
            <label className="block">
              <span className={ui.label}>New value (Rs.)</span>
              <input type="number" min="0" step="0.01" value={form.new_value} onChange={(e) => set('new_value', e.target.value)} className={ui.input} required />
            </label>
            <p className="text-xs text-stone-500">
              Depreciation is brought up to this date first. Future depreciation is then spread over the remaining useful life.
            </p>
          </>
        )}

        {action === 'impair' && (
          <>
            <label className="block">
              <span className={ui.label}>Impairment loss (Rs.)</span>
              <input type="number" min="0.01" max={Number(asset.book_value)} step="0.01" value={form.impairment_amount} onChange={(e) => set('impairment_amount', e.target.value)} className={ui.input} required />
            </label>
            <p className="text-xs text-stone-500">
              Use this when the asset is damaged, obsolete or worth less than its book value. It lowers the net book value and is kept separately from
              depreciation. Depreciation is brought up to this date first.
            </p>
          </>
        )}

        {action === 'transfer' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label>
              <span className={ui.label}>To branch</span>
              <select value={form.to_company_id} onChange={(e) => set('to_company_id', e.target.value)} className={ui.input}>
                <option value="">Not assigned</option>
                {lookups.companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={ui.label}>To department</span>
              <select value={form.to_department_id} onChange={(e) => set('to_department_id', e.target.value)} className={ui.input}>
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
                <option value="">Keep current</option>
                {lookups.employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {employeeName(emp)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {action === 'maintenance' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label>
              <span className={ui.label}>Type</span>
              <select value={form.maintenance_type} onChange={(e) => set('maintenance_type', e.target.value)} className={ui.input}>
                {Object.entries(MAINTENANCE_TYPES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={ui.label}>Cost (Rs.)</span>
              <input type="number" min="0" step="0.01" value={form.cost} onChange={(e) => set('cost', e.target.value)} className={ui.input} />
            </label>
            <label>
              <span className={ui.label}>Done by (vendor / technician)</span>
              <input value={form.vendor} onChange={(e) => set('vendor', e.target.value)} className={ui.input} />
            </label>
            <label>
              <span className={ui.label}>Next service due</span>
              <input type="date" value={form.next_due_date} onChange={(e) => set('next_due_date', e.target.value)} className={ui.input} />
            </label>
            <label>
              <span className={ui.label}>Status after</span>
              <select value={form.status_after} onChange={(e) => set('status_after', e.target.value)} className={ui.input}>
                <option value="active">Back in use</option>
                <option value="in_maintenance">Still in maintenance</option>
                <option value="idle">Idle</option>
              </select>
            </label>
            <label>
              <span className={ui.label}>Condition after</span>
              <select value={form.condition_after} onChange={(e) => set('condition_after', e.target.value)} className={ui.input}>
                <option value="">No change</option>
                {Object.entries(CONDITION_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {action === 'dispose' && (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label>
                <span className={ui.label}>Method</span>
                <select value={form.method} onChange={(e) => set('method', e.target.value)} className={ui.input}>
                  {Object.entries(DISPOSAL_METHODS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {form.method === 'sale' && (
                <label>
                  <span className={ui.label}>Sale amount (Rs.)</span>
                  <input type="number" min="0" step="0.01" value={form.sale_amount} onChange={(e) => set('sale_amount', e.target.value)} className={ui.input} required />
                </label>
              )}
              {(form.method === 'sale' || form.method === 'donation') && (
                <label className="sm:col-span-2">
                  <span className={ui.label}>{form.method === 'sale' ? 'Buyer' : 'Given to'}</span>
                  <input value={form.buyer} onChange={(e) => set('buyer', e.target.value)} className={ui.input} />
                </label>
              )}
            </div>
            {estimatedGain !== null && form.sale_amount !== '' && (
              <p className={`text-sm ${estimatedGain >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                Estimated {estimatedGain >= 0 ? 'gain' : 'loss'} of {money(Math.abs(estimatedGain))} against today&apos;s book value. The final figure
                is calculated after depreciation up to the disposal date.
              </p>
            )}
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              This closes the asset. It stays in history and reports but can no longer be changed.
            </p>
          </>
        )}

        {action === 'verify' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label>
              <span className={ui.label}>Asset found?</span>
              <select value={form.found} onChange={(e) => set('found', e.target.value)} className={ui.input}>
                <option value="1">Yes</option>
                <option value="0">No</option>
              </select>
            </label>
            <label>
              <span className={ui.label}>Right location?</span>
              <select value={form.location_matches} onChange={(e) => set('location_matches', e.target.value)} className={ui.input}>
                <option value="1">Yes</option>
                <option value="0">No</option>
              </select>
            </label>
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
          </div>
        )}

        <label className="block">
          <span className={ui.label}>
            {action === 'maintenance' ? 'Work done *' : action === 'impair' ? 'Reason and evidence *' : action === 'transfer' ? 'Reason' : 'Notes'}
          </span>
          <textarea
            value={form.notes}
            onChange={(e) => set('notes', e.target.value)}
            rows={3}
            required={action === 'maintenance' || action === 'impair'}
            className={`${ui.input} resize-none`}
          />
        </label>
      </form>
    </Modal>
  );
}
