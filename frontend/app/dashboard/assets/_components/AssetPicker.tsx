'use client';

import { useMemo, useState } from 'react';
import { isClosed, money, ui, type Asset } from '../_lib/assets';
import { Modal } from './ui';

/** Lets the user search for and choose one open (not disposed) asset. */
export default function AssetPicker({
  assets,
  title,
  onPick,
  onClose,
}: {
  assets: Asset[];
  title: string;
  onPick: (asset: Asset) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return assets
      .filter((a) => !isClosed(a))
      .filter((a) => !q || [a.asset_code, a.name, a.serial_number, a.category].some((v) => String(v || '').toLowerCase().includes(q)))
      .slice(0, 50);
  }, [assets, query]);

  return (
    <Modal title={title} subtitle="Search by code, name, serial number or category." onClose={onClose}>
      <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search assets…" className={ui.input} />
      <ul className="mt-3 max-h-80 divide-y divide-stone-100 overflow-y-auto rounded-md border border-stone-200">
        {results.map((asset) => (
          <li key={asset.id}>
            <button type="button" onClick={() => onPick(asset)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-stone-50">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-stone-900">{asset.name}</span>
                <span className="block text-xs text-stone-500">
                  {asset.asset_code} · {asset.company?.name || 'No branch'}
                </span>
              </span>
              <span className="shrink-0 text-xs text-stone-500">{money(asset.book_value)}</span>
            </button>
          </li>
        ))}
        {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-stone-500">No matching active assets.</li>}
      </ul>
    </Modal>
  );
}
