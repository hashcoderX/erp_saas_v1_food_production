'use client';

import { useEffect, useState } from 'react';
import axios from '@/lib/http';

/** Only paths saved by the upload endpoint point at a real file. */
export const hasStoredPhoto = (photoPath?: string | null) => String(photoPath || '').startsWith('employee-photos/');

/**
 * Loads a private employee photo with the user's token and returns an object URL.
 * `version` changes (e.g. the stored path) force a reload after an upload.
 */
export function useEmployeePhoto(employeeId: number | null | undefined, token: string, version?: string | null) {
  const [loaded, setLoaded] = useState<{ key: string; url: string | null }>({ key: '', url: null });
  const enabled = !!employeeId && !!token && hasStoredPhoto(version);
  const key = enabled ? `${employeeId}|${version}` : '';

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let objectUrl: string | null = null;
    axios
      .get(`/api/hr/employees/${employeeId}/photo`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob',
      })
      .then((res) => {
        objectUrl = URL.createObjectURL(res.data as Blob);
        if (active) setLoaded({ key, url: objectUrl });
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => {
        if (active) setLoaded({ key, url: null });
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [enabled, employeeId, token, key]);

  return enabled && loaded.key === key ? loaded.url : null;
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('') || '?';

export function EmployeeAvatar({
  name,
  src,
  size = 'lg',
  onOpen,
}: {
  name: string;
  src: string | null;
  size?: 'sm' | 'lg';
  onOpen?: () => void;
}) {
  const dims = size === 'lg' ? 'h-20 w-20 text-2xl' : 'h-9 w-9 text-sm';
  const inner = src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={`${name} profile picture`} className="h-full w-full object-cover" />
  ) : (
    <span className="font-semibold text-stone-600">{initialsOf(name)}</span>
  );
  const base = `${dims} flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-stone-200 bg-stone-100`;

  if (src && onOpen) {
    return (
      <button
        type="button"
        onClick={onOpen}
        title="View larger"
        className={`${base} cursor-zoom-in ring-offset-2 transition hover:ring-2 hover:ring-stone-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600`}
      >
        {inner}
      </button>
    );
  }
  return <div className={base}>{inner}</div>;
}

export function PhotoLightbox({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={`${name} profile picture`}>
      <div className="absolute inset-0 bg-stone-950/80" onClick={onClose} />
      <figure className="relative flex max-h-full flex-col items-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={`${name} profile picture`} className="max-h-[80vh] max-w-[90vw] rounded-lg object-contain shadow-2xl" />
        <figcaption className="mt-3 text-sm text-stone-200">{name}</figcaption>
        <button
          type="button"
          onClick={onClose}
          className="absolute -right-3 -top-3 flex h-8 w-8 items-center justify-center rounded-full bg-white text-stone-700 shadow hover:bg-stone-100"
          aria-label="Close"
        >
          ✕
        </button>
      </figure>
    </div>
  );
}
