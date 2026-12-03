/**
 * Loads the Google Maps JavaScript API once per page (shared by the live-location tracker and the
 * customer location picker). Only the small part of the API we use is typed here.
 */

export type LatLngLiteral = { lat: number; lng: number };

export interface GMap {
  setCenter(p: LatLngLiteral): void;
  setZoom(z: number): void;
  getZoom(): number | undefined;
  addListener(event: string, fn: (e: { latLng?: { lat(): number; lng(): number } }) => void): unknown;
}
export interface GMarker {
  setPosition(p: LatLngLiteral | null): void;
  getPosition(): { lat(): number; lng(): number } | null | undefined;
  setMap(map: GMap | null): void;
  addListener(event: string, fn: () => void): unknown;
}
export interface GoogleMapsApi {
  maps: {
    Map: new (el: HTMLElement, opts: Record<string, unknown>) => GMap;
    Marker: new (opts: Record<string, unknown>) => GMarker;
  };
}

export const googleMapsKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';

export function getGoogle(): GoogleMapsApi | null {
  if (typeof window === 'undefined') return null;
  const g = (window as unknown as { google?: GoogleMapsApi }).google;
  return g?.maps ? g : null;
}

export function ensureGoogleMapsLoaded(apiKey: string = googleMapsKey): Promise<GoogleMapsApi> {
  return new Promise((resolve, reject) => {
    const ready = getGoogle();
    if (ready) {
      resolve(ready);
      return;
    }
    if (!apiKey) {
      reject(new Error('Google Maps key missing. Add NEXT_PUBLIC_GOOGLE_MAPS_API_KEY to the frontend settings.'));
      return;
    }
    const done = () => {
      const g = getGoogle();
      if (g) resolve(g);
      else reject(new Error('Google Maps failed to load.'));
    };
    const existing = document.getElementById('google-maps-script') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', done, { once: true });
      existing.addEventListener('error', () => reject(new Error('Google Maps failed to load.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.id = 'google-maps-script';
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}`;
    script.async = true;
    script.defer = true;
    script.onload = done;
    script.onerror = () => reject(new Error('Google Maps failed to load. Check the internet connection and the API key.'));
    document.head.appendChild(script);
  });
}

/** Link that opens a point in Google Maps (works on phones too). */
export const mapsLink = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
