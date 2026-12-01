'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { ui, type Asset } from '../_lib/assets';
import { Modal } from './ui';

type LabelCodes = { id: number; qr: string; barcode: string };
type LabelMode = 'both' | 'qr' | 'barcode';

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Build a QR data URL and a Code 128 barcode SVG for one asset code. */
const buildCodes = async (asset: Asset): Promise<LabelCodes> => {
  const qr = await QRCode.toDataURL(asset.asset_code, { margin: 1, width: 240, errorCorrectionLevel: 'M' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  JsBarcode(svg, asset.asset_code, { format: 'CODE128', width: 1.6, height: 42, displayValue: false, margin: 0 });
  return { id: asset.id, qr, barcode: svg.outerHTML };
};

export default function AssetLabels({ assets, companyName, onClose }: { assets: Asset[]; companyName?: string; onClose: () => void }) {
  const [codes, setCodes] = useState<Record<number, LabelCodes>>({});
  const [mode, setMode] = useState<LabelMode>('both');

  useEffect(() => {
    let active = true;
    Promise.all(assets.map(buildCodes)).then((list) => {
      if (active) setCodes(Object.fromEntries(list.map((c) => [c.id, c])));
    });
    return () => {
      active = false;
    };
  }, [assets]);

  const ready = assets.every((a) => codes[a.id]);

  const labelHtml = (asset: Asset) => {
    const c = codes[asset.id];
    if (!c) return '';
    const showQr = mode !== 'barcode';
    const showBar = mode !== 'qr';
    return `
      <div class="label">
        ${showQr ? `<img class="qr" src="${c.qr}" alt="" />` : ''}
        <div class="info">
          ${companyName ? `<div class="company">${escapeHtml(companyName)}</div>` : ''}
          <div class="name">${escapeHtml(asset.name)}</div>
          <div class="code">${escapeHtml(asset.asset_code)}</div>
          ${showBar ? `<div class="bar">${c.barcode}</div>` : ''}
          <div class="meta">${escapeHtml([asset.company?.name, asset.department?.name].filter(Boolean).join(' · '))}</div>
        </div>
      </div>`;
  };

  const print = () => {
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return;
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Asset labels</title>
      <style>
        @page { margin: 8mm; }
        * { box-sizing: border-box; }
        body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #111; }
        .sheet { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4mm; }
        .label { display: flex; gap: 3mm; align-items: center; border: 1px dashed #999; padding: 3mm; height: 34mm; page-break-inside: avoid; }
        .qr { width: 26mm; height: 26mm; flex-shrink: 0; }
        .info { min-width: 0; flex: 1; }
        .company { font-size: 7pt; text-transform: uppercase; letter-spacing: .04em; color: #555; }
        .name { font-size: 9pt; font-weight: bold; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .code { font-size: 11pt; font-family: 'Courier New', monospace; font-weight: bold; margin-top: 1mm; }
        .bar svg { width: 100%; height: 9mm; margin-top: 1mm; }
        .meta { font-size: 7pt; color: #555; margin-top: 1mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      </style></head><body><div class="sheet">${assets.map(labelHtml).join('')}</div>
      <script>window.onload = function () { window.focus(); window.print(); };</script></body></html>`);
    win.document.close();
  };

  return (
    <Modal
      title={assets.length === 1 ? 'Asset label' : `${assets.length} asset labels`}
      subtitle="Stick these on the assets. Scanning the code opens the asset during verification."
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" onClick={onClose} className={ui.secondaryButton}>
            Close
          </button>
          <button type="button" onClick={print} disabled={!ready} className={ui.primaryButton}>
            Print labels
          </button>
        </>
      }
    >
      <div className="mb-4 inline-flex rounded-md border border-stone-200 p-0.5 text-sm">
        {(
          [
            ['both', 'QR + barcode'],
            ['qr', 'QR only'],
            ['barcode', 'Barcode only'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setMode(value)}
            className={`rounded px-3 py-1 ${mode === value ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-50'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {!ready ? (
        <p className="py-8 text-center text-sm text-stone-500">Generating codes…</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {assets.map((asset) => {
            const c = codes[asset.id];
            return (
              <div key={asset.id} className="flex items-center gap-3 rounded-md border border-dashed border-stone-300 p-3">
                {mode !== 'barcode' && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.qr} alt={`QR code for ${asset.asset_code}`} className="h-24 w-24 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  {companyName && <p className="text-[10px] uppercase tracking-wide text-stone-500">{companyName}</p>}
                  <p className="truncate text-sm font-semibold text-stone-900">{asset.name}</p>
                  <p className="font-mono text-base font-bold text-stone-900">{asset.asset_code}</p>
                  {mode !== 'qr' && <div className="mt-1 [&_svg]:h-10 [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: c.barcode }} />}
                  <p className="truncate text-xs text-stone-500">{[asset.company?.name, asset.department?.name].filter(Boolean).join(' · ')}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
