// New file (Brief 14 C, R10-C7, R10-C10). Pure rules for the map picker. Typed coordinates keep today's rules: the raw text is
// held as typed and its decimals are counted from the text (CoordinateFields.tsx, run decision 8), never from a parsed number.

import { coordinateError } from "@/app/dashboard/admin/real-estate/titles/_components/CoordinateFields";

/** The decimals a tap or drag writes. Six places is about 0.1 m: the pin never claims more than the map can show. */
export const PIN_DECIMALS = 6;

export type LatLng = { lat: number; lng: number };

/** The pin as text, the same raw-string form the typed fields hold. Longitude is wrapped into -180..180. */
export function pinToText(point: LatLng): { latitude: string; longitude: string } {
  const lng = ((((point.lng + 180) % 360) + 360) % 360) - 180;
  const lat = Math.max(-90, Math.min(90, point.lat));
  return { latitude: lat.toFixed(PIN_DECIMALS), longitude: lng.toFixed(PIN_DECIMALS) };
}

/** The point the typed text names, or null when either axis is empty, not a plain number, or out of range. */
export function textToPin(latitude: string, longitude: string): LatLng | null {
  if (!latitude.trim() || !longitude.trim()) return null;
  if (coordinateError(latitude, 90, "Latitude") || coordinateError(longitude, 180, "Longitude")) return null;
  return { lat: Number(latitude), lng: Number(longitude) };
}
