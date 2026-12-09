'use client';

/**
 * What a returned line does to stock. Matches App\Services\Distribution\ReturnService on the backend:
 *  - add_to_load: the qty goes back on the open vehicle load (or warehouse stock) to be sold again.
 *  - return_only: no stock change; recorded as a return only.
 * Either way the line still counts as a return in reports.
 */
export type ReturnStockAction = 'add_to_load' | 'return_only';

const OPTIONS: Array<{ value: ReturnStockAction; label: string; hint: string }> = [
  { value: 'add_to_load', label: 'Add to load (sell again)', hint: 'Goes back on the vehicle (or warehouse) for sale.' },
  { value: 'return_only', label: 'Return only (not for sale)', hint: 'No stock change. Recorded as a return.' },
];

/** Damaged goods are not for sale by default; anything else (exchange, normal returns) goes back to load. */
export const defaultReturnStockAction = (isDamaged: boolean): ReturnStockAction => (isDamaged ? 'return_only' : 'add_to_load');

export function ReturnStockChoice({
  name,
  value,
  onChange,
  disabled = false,
}: {
  name: string;
  value: ReturnStockAction;
  onChange: (value: ReturnStockAction) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="w-full" disabled={disabled}>
      <legend className="mb-1 block text-xs font-medium text-stone-700">Stock</legend>
      <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
        {OPTIONS.map((option) => {
          const checked = value === option.value;
          return (
            <label
              key={option.value}
              className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm transition ${
                checked
                  ? option.value === 'add_to_load'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={checked}
                onChange={() => onChange(option.value)}
                className="mt-0.5"
              />
              <span className="flex flex-col">
                <span className="font-medium">{option.label}</span>
                <span className="text-[11px] text-stone-500">{option.hint}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function ReturnStockChip({ value }: { value?: ReturnStockAction | null }) {
  if (!value) return null;
  const toLoad = value === 'add_to_load';
  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
        toLoad ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'
      }`}
    >
      {toLoad ? 'To load' : 'Not for sale'}
    </span>
  );
}
