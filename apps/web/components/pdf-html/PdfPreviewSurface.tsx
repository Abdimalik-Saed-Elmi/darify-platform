"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  children: ReactNode;
  className?: string;
  /** CSS zoom factor — 0.55 fits A4 in a dialog; 0.45 for narrower panels. */
  zoom?: number;
  maxHeight?: string;
  /** `studio` adds paper chrome, desk, and zoom/fit controls. */
  variant?: "plain" | "studio";
  pageLabel?: string;
};

const A4_WIDTH_PX = (210 * 96) / 25.4;
const ZOOM_MIN = 0.35;
const ZOOM_MAX = 1;
const ZOOM_STEP = 0.05;
const DESK_PAD_PX = 40;

function clampZoom(value: number) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));
}

function fitZoomFor(width: number) {
  return clampZoom((width - DESK_PAD_PX) / A4_WIDTH_PX);
}

/**
 * Scaled scrollable preview for A4 HTML PDF templates.
 * Uses CSS `zoom` so layout shrinks naturally (unlike transform: scale).
 */
export function PdfPreviewSurface({
  children,
  className,
  zoom = 0.55,
  maxHeight = "420px",
  variant = "plain",
  pageLabel = "A4 · 210 × 297 mm",
}: Props) {
  if (variant === "studio") {
    return (
      <StudioPreviewSurface
        className={className}
        maxHeight={maxHeight}
        pageLabel={pageLabel}
        initialZoom={zoom}
      >
        {children}
      </StudioPreviewSurface>
    );
  }

  return (
    <div
      className={cn(
        "rounded-xl border border-slate-200 bg-slate-100/60 p-3",
        className,
      )}
    >
      <div
        className="overflow-auto rounded-lg bg-white shadow-inner"
        style={{ maxHeight }}
      >
        <div style={{ zoom } as React.CSSProperties}>{children}</div>
      </div>
    </div>
  );
}

function StudioPreviewSurface({
  children,
  className,
  maxHeight,
  pageLabel,
  initialZoom,
}: {
  children: ReactNode;
  className?: string;
  maxHeight: string;
  pageLabel: string;
  initialZoom: number;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(initialZoom);
  const [fitMode, setFitMode] = useState(true);

  const applyFit = useCallback(() => {
    const width = frameRef.current?.clientWidth ?? 0;
    if (width < 80) return;
    setZoom(fitZoomFor(width));
  }, []);

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    applyFit();
    const observer = new ResizeObserver(() => {
      if (fitMode) applyFit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [applyFit, fitMode]);

  const bump = (delta: number) => {
    setFitMode(false);
    setZoom((prev) => clampZoom(prev + delta));
  };

  return (
    <div
      ref={frameRef}
      className={cn(
        "overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/90 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex items-center gap-1" aria-hidden>
            <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
            <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
            <span className="h-1.5 w-1.5 rounded-full bg-teal-500/80" />
          </span>
          <p className="truncate text-[11px] font-medium text-slate-500">
            {pageLabel}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-slate-600"
            onClick={() => bump(-ZOOM_STEP)}
            disabled={zoom <= ZOOM_MIN}
            aria-label="Zoom out"
          >
            <Minus className="h-3.5 w-3.5" />
          </Button>
          <span className="w-10 text-center font-mono text-[11px] tabular-nums text-slate-600">
            {Math.round(zoom * 100)}%
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-slate-600"
            onClick={() => bump(ZOOM_STEP)}
            disabled={zoom >= ZOOM_MAX}
            aria-label="Zoom in"
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn(
              "ml-1 h-7 gap-1 px-2 text-[11px]",
              fitMode && "border-teal-200 bg-teal-50 text-teal-800",
            )}
            onClick={() => {
              setFitMode(true);
              applyFit();
            }}
          >
            <Maximize2 className="h-3 w-3" />
            Fit
          </Button>
        </div>
      </div>

      <div
        className="relative overflow-auto bg-slate-100"
        style={{
          maxHeight,
          backgroundImage:
            "radial-gradient(ellipse at top, rgba(13,148,136,0.08), transparent 55%), linear-gradient(180deg, #f1f5f9 0%, #e2e8f0 100%)",
        }}
      >
        <div className="flex justify-center px-5 py-6">
          <div
            className="bg-white ring-1 ring-slate-900/10"
            style={{
              boxShadow:
                "0 1px 1px rgba(15,23,42,0.04), 0 10px 24px -8px rgba(15,23,42,0.18), 0 28px 48px -16px rgba(15,23,42,0.22)",
            }}
          >
            <div style={{ zoom } as React.CSSProperties}>{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
