"use client";

// New file (Brief 14 C, R10-C7/C9). No analogue: the app has no map. Built on the already-installed leaflet and react-leaflet.
// Loaded only through map-picker.tsx (client only). Tiles come from the OpenStreetMap tile server with its attribution; the
// tile URL is configuration (NEXT_PUBLIC_MAP_TILE_URL) so a paid or self-hosted provider can be swapped in.
// There is no search here: the API has no search proxy yet, and the browser must not call Nominatim itself.

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo } from "react";
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { findCountry, DEFAULT_COUNTRY_NAME } from "@/lib/countries";
import type { LatLng } from "@/lib/map-picker-rules";

const TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

// A drawn pin, so no marker image has to be bundled.
const PIN_ICON = L.divIcon({
  className: "",
  html: '<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;background:#0f172a;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);transform:rotate(-45deg)"></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 22],
});

function Recentre({ country, centre, pin }: { country: string; centre?: LatLng | null; pin: LatLng | null }) {
  const map = useMap();
  // The view follows the country (or a given centre) while there is no pin; a pin outside the view is brought into it.
  useEffect(() => {
    if (pin) return;
    if (centre) {
      map.setView([centre.lat, centre.lng], 15);
      return;
    }
    const c = findCountry(country) ?? findCountry(DEFAULT_COUNTRY_NAME)!;
    map.setView([c.lat, c.lng], c.zoom);
  }, [map, country, centre, pin]);
  useEffect(() => {
    if (pin && !map.getBounds().contains([pin.lat, pin.lng])) map.panTo([pin.lat, pin.lng]);
  }, [map, pin]);
  return null;
}

function TapToPlace({ onPick }: { onPick: (p: LatLng, zoom: number) => void }) {
  const map = useMapEvents({
    click(e) {
      onPick({ lat: e.latlng.lat, lng: e.latlng.lng }, map.getZoom());
    },
  });
  return null;
}

function DraggablePin({ pin, onPick }: { pin: LatLng; onPick: (p: LatLng, zoom: number) => void }) {
  const map = useMap();
  return (
    <Marker
      position={[pin.lat, pin.lng]}
      icon={PIN_ICON}
      draggable
      eventHandlers={{
        dragend(e) {
          const ll = (e.target as L.Marker).getLatLng();
          onPick({ lat: ll.lat, lng: ll.lng }, map.getZoom());
        },
      }}
    />
  );
}

export default function MapPickerCanvas({
  country,
  pin,
  centre,
  onPick,
  onTileError,
  height = 320,
}: {
  country: string;
  pin: LatLng | null;
  /** Centres the map without placing a pin (R10-C8: a Building's pin opens the picker, it never pre-fills a Unit). */
  centre?: LatLng | null;
  onPick: (p: LatLng, zoom: number) => void;
  onTileError: () => void;
  height?: number;
}) {
  const start = useMemo(() => findCountry(country) ?? findCountry(DEFAULT_COUNTRY_NAME)!, [country]);
  return (
    <MapContainer
      center={[start.lat, start.lng]}
      zoom={start.zoom}
      scrollWheelZoom
      style={{ height, width: "100%" }}
      className="z-0 rounded-md border border-slate-200"
      aria-label="Map: tap to place the pin"
    >
      <TileLayer url={TILE_URL} attribution={ATTRIBUTION} eventHandlers={{ tileerror: onTileError }} />
      <Recentre country={country} centre={centre} pin={pin} />
      <TapToPlace onPick={onPick} />
      {pin ? <DraggablePin pin={pin} onPick={onPick} /> : null}
    </MapContainer>
  );
}
