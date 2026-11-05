"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import "react-easy-crop/react-easy-crop.css";
import { Crop, ImageIcon, Loader2, Save, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { getCroppedLogoFile } from "@/lib/crop-image";
import { safeImageSrc } from "@/lib/decode-html-entities";

type AspectMode = "square" | "original";

type Props = {
  currentLogoUrl: string | null;
  companyName: string;
  isSaving: boolean;
  onSave: (file: File) => void;
  onError: (message: string) => void;
};

function mimeFromFile(file: File): "image/png" | "image/jpeg" {
  return file.type === "image/png" ? "image/png" : "image/jpeg";
}

export function CompanyLogoEditor({
  currentLogoUrl,
  companyName,
  isSaving,
  onSave,
  onError,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sourceUrlRef = useRef<string | null>(null);

  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [aspectMode, setAspectMode] = useState<AspectMode>("square");
  const [mediaAspect, setMediaAspect] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [isEncoding, setIsEncoding] = useState(false);

  const savedLogo = safeImageSrc(currentLogoUrl);
  const hasPending = Boolean(sourceUrl && sourceFile);

  const resetPending = useCallback(() => {
    if (sourceUrlRef.current) {
      URL.revokeObjectURL(sourceUrlRef.current);
      sourceUrlRef.current = null;
    }
    setSourceUrl(null);
    setSourceFile(null);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
    setAspectMode("square");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  useEffect(() => {
    return () => {
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    };
  }, []);

  const onPickFile = (file: File | undefined) => {
    if (!file) return;
    const allowed = ["image/jpeg", "image/jpg", "image/png"];
    if (!allowed.includes(file.type)) {
      onError("Use a JPEG or PNG image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onError("Logo must be 5MB or smaller.");
      return;
    }
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    const url = URL.createObjectURL(file);
    sourceUrlRef.current = url;
    setSourceFile(file);
    setSourceUrl(url);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
  };

  const handleSave = async () => {
    if (!sourceUrl || !sourceFile || !croppedAreaPixels) return;
    setIsEncoding(true);
    try {
      const file = await getCroppedLogoFile(
        sourceUrl,
        croppedAreaPixels,
        mimeFromFile(sourceFile),
      );
      onSave(file);
    } catch (error) {
      onError(
        error instanceof Error ? error.message : "Could not crop the logo",
      );
    } finally {
      setIsEncoding(false);
    }
  };

  const previewSrc = sourceUrl ?? savedLogo;
  const aspect = aspectMode === "square" ? 1 : mediaAspect || 1;
  const busy = isSaving || isEncoding;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-slate-200 bg-white shadow-sm">
          {previewSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewSrc}
              alt={companyName || "Company logo"}
              className="h-full w-full object-contain p-1.5"
            />
          ) : (
            <ImageIcon className="h-8 w-8 text-slate-300" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Company logo</h3>
            {hasPending && (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                Unsaved crop
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Shown on invoices, receipts, and branded PDFs. Pick a file, crop it,
            then Save. PNG or JPEG, up to 5MB.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              {savedLogo || hasPending ? "Choose image" : "Upload logo"}
            </Button>
            <Button
              type="button"
              size="sm"
              className="gap-1.5 bg-slate-900 hover:bg-slate-800"
              disabled={!hasPending || !croppedAreaPixels || busy}
              onClick={() => void handleSave()}
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Save logo
            </Button>
            {hasPending && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="gap-1.5 text-slate-600"
                disabled={busy}
                onClick={resetPending}
              >
                <X className="h-3.5 w-3.5" />
                Discard
              </Button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/jpg,image/png,.jpg,.jpeg,.png"
              className="hidden"
              onChange={(e) => {
                onPickFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
        </div>
      </div>

      {hasPending && sourceUrl && (
        <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <Crop className="h-4 w-4 text-slate-500" />
              Crop before saving
            </div>
            <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {(
                [
                  ["square", "Square"],
                  ["original", "Free"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setAspectMode(mode)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    aspectMode === mode
                      ? "bg-slate-900 text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative h-72 overflow-hidden rounded-xl bg-slate-900">
            <Cropper
              image={sourceUrl}
              crop={crop}
              zoom={zoom}
              aspect={aspect}
              objectFit="contain"
              showGrid
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={(_, pixels) => setCroppedAreaPixels(pixels)}
              onMediaLoaded={(size) => {
                if (size.naturalHeight > 0) {
                  setMediaAspect(size.naturalWidth / size.naturalHeight);
                }
              }}
              classes={{
                containerClassName: "rounded-xl",
              }}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium text-slate-700">Zoom</Label>
              <span className="font-mono text-[11px] text-slate-500">
                {zoom.toFixed(1)}×
              </span>
            </div>
            <Slider
              min={1}
              max={3}
              step={0.05}
              value={[zoom]}
              onValueChange={([v]) => setZoom(v ?? 1)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
