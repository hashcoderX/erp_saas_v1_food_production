'use client';

import { useEffect, useRef, useState } from 'react';
import { ensureGoogleMapsLoaded, mapsLink, type GMap, type GMarker } from '@/lib/googleMaps';

export type PickedLocation = {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  source: 'gps' | 'map' | 'manual' | null;
};

const SRI_LANKA = { lat: 7.8731, lng: 80.7718 };
const fmt = (v: number | null) => (v === null ? '' : v.toFixed(6));

/**
 * Shop location: take it from the phone's GPS while standing at the shop, or pick it on Google Maps
 * (click the map or drag the pin), or type / paste coordinates.
 */
export default function LocationPicker({ value, onChange }: { value: PickedLocation; onChange: (v: PickedLocation) => void }) {
  const [mapOpen, setMapOpen] = useState(false);
  const [gpsState, setGpsState] = useState<'idle' | 'working'>('idle');
  const [message, setMessage] = useState('');
  const [latText, setLatText] = useState(fmt(value.latitude));
  const [lngText, setLngText] = useState(fmt(value.longitude));
  const mapEl = useRef<HTMLDivElement | null>(null);
  const map = useRef<GMap | null>(null);
  const marker = useRef<GMarker | null>(null);
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const has = value.latitude !== null && value.longitude !== null;

  const set = (lat: number, lng: number, source: PickedLocation['source'], accuracy: number | null = null) => {
    const v = { latitude: Number(lat.toFixed(7)), longitude: Number(lng.toFixed(7)), accuracy, source };
    setLatText(fmt(v.latitude));
    setLngText(fmt(v.longitude));
    onChange(v);
    marker.current?.setPosition({ lat: v.latitude, lng: v.longitude });
    map.current?.setCenter({ lat: v.latitude, lng: v.longitude });
  };

  // Called from map events, which hold an old closure: read the latest value through the ref.
  const setPicked = (lat: number, lng: number) => {
    const v = { latitude: Number(lat.toFixed(7)), longitude: Number(lng.toFixed(7)), accuracy: null, source: 'map' as const };
    setLatText(fmt(v.latitude));
    setLngText(fmt(v.longitude));
    onChange(v);
  };

  // Build the map the first time it is opened.
  useEffect(() => {
    if (!mapOpen || !mapEl.current || map.current) return;
    let cancelled = false;
    ensureGoogleMapsLoaded()
      .then((google) => {
        if (cancelled || !mapEl.current) return;
        const v = valueRef.current;
        const start = v.latitude !== null && v.longitude !== null ? { lat: v.latitude, lng: v.longitude } : SRI_LANKA;
        const m = new google.maps.Map(mapEl.current, {
          center: start,
          zoom: v.latitude !== null ? 17 : 8,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
          clickableIcons: false,
          gestureHandling: 'greedy',
        });
        const mk = new google.maps.Marker({ map: m, position: v.latitude !== null ? start : null, draggable: true });
        m.addListener('click', (e) => {
          if (!e.latLng) return;
          mk.setPosition({ lat: e.latLng.lat(), lng: e.latLng.lng() });
          setPicked(e.latLng.lat(), e.latLng.lng());
          if ((m.getZoom() ?? 0) < 15) m.setZoom(16);
        });
        mk.addListener('dragend', () => {
          const p = mk.getPosition();
          if (p) setPicked(p.lat(), p.lng());
        });
        map.current = m;
        marker.current = mk;
        setMessage('');
      })
      .catch((e: Error) => !cancelled && setMessage(e.message));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapOpen]);

  const useGps = () => {
    if (!navigator.geolocation) {
      setMessage('This device cannot share its location.');
      return;
    }
    setGpsState('working');
    setMessage('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsState('idle');
        set(pos.coords.latitude, pos.coords.longitude, 'gps', Math.round(pos.coords.accuracy));
        if (pos.coords.accuracy > 100) {
          setMessage(`GPS is only accurate to about ${Math.round(pos.coords.accuracy)} m here. Check the pin on the map and move it onto the shop if needed.`);
          setMapOpen(true);
        }
      },
      (err) => {
        setGpsState('idle');
        setMessage(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was refused. Allow location for this site in the browser, or pick the shop on the map.'
            : 'The location could not be found. Try again outside, or pick the shop on the map.'
        );
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  const typed = (latS: string, lngS: string) => {
    setLatText(latS);
    setLngText(lngS);
    // Accept "6.9271, 79.8612" pasted into the first box (as copied from Google Maps).
    const pasted = latS.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (pasted) {
      set(Number(pasted[1]), Number(pasted[2]), 'manual');
      return;
    }
    const lat = Number(latS);
    const lng = Number(lngS);
    if (latS.trim() && lngS.trim() && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      onChange({ latitude: lat, longitude: lng, accuracy: null, source: 'manual' });
      marker.current?.setPosition({ lat, lng });
      map.current?.setCenter({ lat, lng });
    }
  };

  const clear = () => {
    setLatText('');
    setLngText('');
    marker.current?.setPosition(null);
    onChange({ latitude: null, longitude: null, accuracy: null, source: null });
  };

  const input = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm tabular-nums text-stone-900 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200';
  const btn = 'rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50';

  return (
    <div className="rounded-lg border border-stone-200 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={useGps} disabled={gpsState === 'working'} className="rounded-md bg-stone-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-60">
          {gpsState === 'working' ? 'Finding location…' : 'Use my current location'}
        </button>
        <button type="button" onClick={() => setMapOpen((o) => !o)} className={btn}>
          {mapOpen ? 'Hide map' : 'Pick on map'}
        </button>
        {has && (
          <>
            <a href={mapsLink(value.latitude!, value.longitude!)} target="_blank" rel="noreferrer" className="text-sm text-stone-600 underline hover:text-stone-900">
              Open in Google Maps
            </a>
            <button type="button" onClick={clear} className="text-sm text-stone-500 underline hover:text-rose-700">
              Clear
            </button>
          </>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-xs text-stone-500">Latitude</span>
          <input value={latText} onChange={(e) => typed(e.target.value, lngText)} inputMode="decimal" placeholder="e.g. 6.927079" className={input} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-stone-500">Longitude</span>
          <input value={lngText} onChange={(e) => typed(latText, e.target.value)} inputMode="decimal" placeholder="e.g. 79.861244" className={input} />
        </label>
      </div>

      <p className="mt-2 text-xs text-stone-500">
        {has
          ? `Set ${value.source === 'gps' ? `from GPS${value.accuracy ? ` (about ${value.accuracy} m)` : ''}` : value.source === 'map' ? 'on the map' : 'by hand'}. ${mapOpen ? 'Click the map or drag the pin to adjust.' : ''}`
          : 'At the shop, use your current location. Otherwise pick the shop on the map, or paste coordinates copied from Google Maps.'}
      </p>
      {message && <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{message}</p>}

      {/* Kept in the page once built, so the map survives hiding and showing. */}
      <div ref={mapEl} className={mapOpen ? 'mt-3 h-72 w-full overflow-hidden rounded-md border border-stone-200 bg-stone-100' : 'hidden'} aria-label="Map to pick the shop location" />
    </div>
  );
}
