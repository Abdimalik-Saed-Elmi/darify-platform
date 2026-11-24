"use client";

import { useMemo, useState } from "react";
import { Link2, Unlink } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { DEFAULT_PDF_CONTEXT } from "./types";
import { PdfDocumentHeaderPreview } from "./shared/PdfDocumentHeaderPreview";
import {
  clampPdfLogoPx,
  DEFAULT_PDF_LOGO_HEIGHT,
  DEFAULT_PDF_LOGO_WIDTH,
  MAX_PDF_LOGO_PX,
  MIN_PDF_LOGO_PX,
} from "./shared/pdf-logo-size";

type Props = {
  width: number;
  height: number;
  onChange: (next: { width: number; height: number }) => void;
  logoUrl: string | null;
  companyName: string;
  brandColor: string;
  accentColor: string;
  subtitle?: string | null;
  showSubtitle?: boolean;
};

const SIZE_PRESETS = [
  { label: "Compact", size: 32 },
  { label: "Default", size: DEFAULT_PDF_LOGO_WIDTH },
  { label: "Large", size: 88 },
  { label: "XL", size: 128 },
] as const;

function SizeInput({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-500">
        {label}
      </Label>
      <div className="relative">
        <Input
          id={id}
          type="number"
          min={MIN_PDF_LOGO_PX}
          max={MAX_PDF_LOGO_PX}
          value={value}
          onChange={(e) => onChange(clampPdfLogoPx(e.target.value))}
          className="h-10 pr-9 font-mono tabular-nums"
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[11px] text-slate-400">
          px
        </span>
      </div>
    </div>
  );
}

export function PdfLogoSizeControls({
  width,
  height,
  onChange,
  logoUrl,
  companyName,
  brandColor,
  accentColor,
  subtitle,
  showSubtitle = true,
}: Props) {
  const [lockOverride, setLockOverride] = useState<boolean | null>(null);
  const lockSquare = lockOverride ?? width === height;
  const headerContext = useMemo(
    () => ({
      ...DEFAULT_PDF_CONTEXT,
      companyName,
      logoUrl,
      brandColor,
      accentColor,
      subtitle: subtitle ?? null,
      show: {
        ...DEFAULT_PDF_CONTEXT.show,
        logo: true,
        subtitle: showSubtitle,
        website: false,
        taxId: false,
      },
      logoWidth: width,
      logoHeight: height,
    }),
    [
      accentColor,
      brandColor,
      companyName,
      height,
      logoUrl,
      showSubtitle,
      subtitle,
      width,
    ],
  );

  const setBoth = (size: number) => {
    const next = clampPdfLogoPx(size);
    onChange({ width: next, height: next });
  };

  const setWidth = (nextWidth: number) => {
    const w = clampPdfLogoPx(nextWidth);
    onChange({ width: w, height: lockSquare ? w : height });
  };

  const setHeight = (nextHeight: number) => {
    const h = clampPdfLogoPx(nextHeight);
    onChange({ width: lockSquare ? h : width, height: h });
  };

  const activePreset = lockSquare
    ? SIZE_PRESETS.find((preset) => preset.size === width)
    : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
          Printed header crop
        </p>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-600">
          {width} × {height} px
        </span>
      </div>

      <PdfDocumentHeaderPreview context={headerContext} />
      <p className="text-[11px] leading-relaxed text-slate-500">
        Same header the invoice and receipt templates print. Adjust size here,
        then save to apply on live documents.
      </p>

      <div className="space-y-2">
        <Label className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-500">
          Presets
        </Label>
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1">
          {SIZE_PRESETS.map((preset) => {
            const active = activePreset?.size === preset.size;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setLockOverride(true);
                  setBoth(preset.size);
                }}
                className={cn(
                  "rounded-lg px-2 py-2 text-xs font-medium transition-colors",
                  active
                    ? "bg-slate-900 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900",
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => {
            if (!lockSquare) {
              setLockOverride(true);
              setBoth(Math.round((width + height) / 2));
            }
          }}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
            lockSquare
              ? "bg-slate-900 text-white shadow-sm"
              : "text-slate-600 hover:text-slate-900",
          )}
        >
          <Link2 className="h-3.5 w-3.5" />
          Square
        </button>
        <button
          type="button"
          onClick={() => {
            if (lockSquare) setLockOverride(false);
          }}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
            !lockSquare
              ? "bg-slate-900 text-white shadow-sm"
              : "text-slate-600 hover:text-slate-900",
          )}
        >
          <Unlink className="h-3.5 w-3.5" />
          Free size
        </button>
      </div>

      {lockSquare ? (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-medium text-slate-700">Size</Label>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {width} × {height} px
            </span>
          </div>
          <Slider
            min={MIN_PDF_LOGO_PX}
            max={MAX_PDF_LOGO_PX}
            step={1}
            value={[width]}
            onValueChange={([v]) => setBoth(v ?? DEFAULT_PDF_LOGO_WIDTH)}
          />
          <div className="flex justify-between text-[10px] text-slate-400">
            <span>{MIN_PDF_LOGO_PX}px</span>
            <span>Default {DEFAULT_PDF_LOGO_HEIGHT}px</span>
            <span>{MAX_PDF_LOGO_PX}px</span>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium text-slate-700">Width</Label>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {width}px
              </span>
            </div>
            <Slider
              min={MIN_PDF_LOGO_PX}
              max={MAX_PDF_LOGO_PX}
              step={1}
              value={[width]}
              onValueChange={([v]) => setWidth(v ?? DEFAULT_PDF_LOGO_WIDTH)}
            />
          </div>
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium text-slate-700">
                Height
              </Label>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {height}px
              </span>
            </div>
            <Slider
              min={MIN_PDF_LOGO_PX}
              max={MAX_PDF_LOGO_PX}
              step={1}
              value={[height]}
              onValueChange={([v]) => setHeight(v ?? DEFAULT_PDF_LOGO_HEIGHT)}
            />
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <SizeInput id="pdfLogoWidth" label="Width" value={width} onChange={setWidth} />
        <SizeInput
          id="pdfLogoHeight"
          label="Height"
          value={height}
          onChange={setHeight}
        />
      </div>
      <p className="text-[11px] text-slate-400">
        Range {MIN_PDF_LOGO_PX}–{MAX_PDF_LOGO_PX} px. Square lock keeps width and
        height equal.
      </p>
    </div>
  );
}
