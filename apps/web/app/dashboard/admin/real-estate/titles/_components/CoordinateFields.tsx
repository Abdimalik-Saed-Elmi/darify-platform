// Follows: app/dashboard/admin/financial/invoices/auto-generate/_components/AutoGenerateInvoices.tsx:1054-1070 (catalogue row 32, NONE:
// nearest block only). A reading input with inputMode="decimal" whose value is held as the raw string the person typed.
// No latitude or longitude input exists in the app, so this is the nearest following version, not an established pattern.
"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type CoordinateText = { latitude: string; longitude: string; accuracy: string };

/**
 * The decimal places a reading was typed to, counted from the raw text, never from the parsed number
 * (run decision 8): "2.0300" is 4, though Number("2.0300") prints "2.03". Of the two axes the greater is
 * taken, as the API does (title-match-rules.ts typedDecimals); an exponent form counts as the maximum, 8.
 */
export function typedDecimals(latitudeText: string, longitudeText: string): number {
  const dp = (raw: string) => {
    const s = raw.trim();
    if (/e/i.test(s)) return 8;
    const i = s.indexOf(".");
    return i < 0 ? 0 : Math.min(8, s.length - i - 1);
  };
  return Math.max(dp(latitudeText), dp(longitudeText));
}

const NUMBER_TEXT = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/** Returns an error sentence for the text, or null when it is empty or a plain number in range. */
export function coordinateError(text: string, limit: number, axis: string): string | null {
  const s = text.trim();
  if (!s) return null;
  if (!NUMBER_TEXT.test(s)) return `${axis} must be a number such as 2.0469`;
  if (Math.abs(Number(s)) > limit) return `${axis} must be between -${limit} and ${limit}`;
  return null;
}

export function CoordinateFields({
  value,
  onChange,
  disabled,
}: {
  value: CoordinateText;
  onChange: (next: CoordinateText) => void;
  disabled?: boolean;
}) {
  const latErr = coordinateError(value.latitude, 90, "Latitude");
  const lngErr = coordinateError(value.longitude, 180, "Longitude");
  const typed = value.latitude.trim() && value.longitude.trim() ? typedDecimals(value.latitude, value.longitude) : null;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Latitude</Label>
          <Input
            inputMode="decimal"
            placeholder="e.g. 2.0469"
            aria-label="Latitude"
            value={value.latitude}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, latitude: e.target.value })}
            className={latErr ? "border-red-400" : undefined}
          />
          {latErr && <p className="text-xs text-red-600">{latErr}</p>}
        </div>
        <div className="space-y-1.5">
          <Label>Longitude</Label>
          <Input
            inputMode="decimal"
            placeholder="e.g. 45.3182"
            aria-label="Longitude"
            value={value.longitude}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, longitude: e.target.value })}
            className={lngErr ? "border-red-400" : undefined}
          />
          {lngErr && <p className="text-xs text-red-600">{lngErr}</p>}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Accuracy (metres, optional)</Label>
        <Input
          inputMode="decimal"
          placeholder="e.g. 5"
          aria-label="Accuracy in metres"
          value={value.accuracy}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, accuracy: e.target.value })}
        />
      </div>
      <p className="text-xs text-slate-500" data-testid="coordinate-precision-note">
        {typed === null
          ? "Type the reading exactly as the survey gives it. Four decimal places or more count as location evidence; fewer are kept but cannot match a double sale."
          : `Recorded to ${typed} decimal place${typed === 1 ? "" : "s"}, as typed. ${typed < 4 ? "Fewer than four places: this reading will not count as location evidence." : "Counts as location evidence."}`}
      </p>
    </div>
  );
}
