"use client";

// New file (Brief 14 C, R10-C7/C10). Follows: app/dashboard/admin/real-estate/titles/_components/CoordinateFields.tsx, which it
// REUSES unchanged beside the map: typed latitude, longitude and accuracy stay available and keep today's precision rules,
// so a person whose map will not load can still type the reading. Tap or drag places the pin; typed text is kept as typed.
// Not yet wired into the registration forms or the title chain (waits on C5/C6).

import dynamic from "next/dynamic";
import { useCallback, useMemo, useState } from "react";
import { CoordinateFields, type CoordinateText } from "@/app/dashboard/admin/real-estate/titles/_components/CoordinateFields";
import { pinToText, textToPin, type LatLng } from "@/lib/map-picker-rules";

const MapPickerCanvas = dynamic(() => import("./map-picker-canvas"), {
  ssr: false,
  loading: () => <div className="h-80 w-full animate-pulse rounded-md border border-slate-200 bg-slate-50" aria-busy />,
});

export function MapPicker({
  country,
  value,
  onChange,
  centre,
  disabled,
  onPinZoom,
}: {
  /** The selected country's English name: the map opens on it. */
  country: string;
  value: CoordinateText;
  onChange: (next: CoordinateText) => void;
  /** Opens the map here without placing a pin. */
  centre?: LatLng | null;
  disabled?: boolean;
  /** The zoom a pin was placed at, for the precision rule (C6) that a consumer applies later. */
  onPinZoom?: (zoom: number) => void;
}) {
  const [tilesFailed, setTilesFailed] = useState(false);
  const pin = useMemo(() => textToPin(value.latitude, value.longitude), [value.latitude, value.longitude]);
  const onPick = useCallback(
    (p: LatLng, zoom: number) => {
      if (disabled) return;
      onChange({ ...value, ...pinToText(p) });
      onPinZoom?.(zoom);
    },
    [disabled, onChange, onPinZoom, value],
  );
  return (
    <div className="space-y-3">
      <MapPickerCanvas country={country} pin={pin} centre={centre} onPick={onPick} onTileError={() => setTilesFailed(true)} />
      <p className="text-xs text-slate-500" data-testid="map-picker-hint">
        {tilesFailed
          ? "The map could not load. Type the latitude and longitude below instead."
          : "Tap the map to place the pin, then drag it to adjust. Or type the latitude and longitude below."}
      </p>
      <CoordinateFields value={value} onChange={onChange} disabled={disabled} />
    </div>
  );
}
