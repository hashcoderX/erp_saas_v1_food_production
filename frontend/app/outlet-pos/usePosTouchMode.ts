'use client';

import { useEffect, useSyncExternalStore } from 'react';

/**
 * Touch-screen mode for the Outlet POS. It belongs to the machine (a touch till vs. a PC with a mouse), so it
 * is kept in this browser's storage. Every POS page applies it to its own <html> element, including the pages
 * shown inside the POS shell's frames, and they all switch at once when it changes.
 */
const KEY = 'outlet_pos_touch_mode';
const EVENT = 'outlet-pos-touch-mode';

const read = (): boolean => {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
};

const subscribe = (onChange: () => void) => {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) onChange();
  };
  window.addEventListener('storage', onStorage); // other pages and frames
  window.addEventListener(EVENT, onChange); // this page
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(EVENT, onChange);
  };
};

export function setPosTouchMode(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* storage blocked: the switch still works for this page */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Returns whether touch mode is on, and keeps <html data-pos-touch> in step with it. */
export function usePosTouchMode(): boolean {
  const on = useSyncExternalStore(subscribe, read, () => false);
  useEffect(() => {
    document.documentElement.dataset.posTouch = on ? 'on' : 'off';
  }, [on]);
  return on;
}
