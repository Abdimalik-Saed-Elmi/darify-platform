"use client";

import type { CompanyPdfContext } from "../types";
import { PdfHeaderLogo } from "./PdfHeaderLogo";
import { cn } from "@/lib/utils";

type SubtitleState = "shown" | "hidden" | "empty";

export function resolvePdfSubtitleState(context: CompanyPdfContext): SubtitleState {
  if (!context.show.subtitle) return "hidden";
  if (!(context.subtitle ?? "").trim()) return "empty";
  return "shown";
}

export function PdfDocumentHeaderPreview({
  context,
  documentLabel,
  className,
}: {
  context: CompanyPdfContext;
  documentLabel?: string;
  className?: string;
}) {
  const subtitleState = resolvePdfSubtitleState(context);
  const subtitle = (context.subtitle ?? "").trim();

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border border-slate-200 bg-white",
        className,
      )}
    >
      <div
        className="absolute inset-y-0 left-0 w-0.5"
        style={{ backgroundColor: context.brandColor }}
        aria-hidden
      />
      <div className="flex items-start justify-between gap-4 px-4 py-3.5 pl-5">
        <div className="flex min-w-0 items-center gap-3.5">
          <PdfHeaderLogo context={context} />
          <div className="min-w-0">
            <p
              className="truncate text-[15px] font-bold uppercase tracking-wide text-slate-900"
              style={{ letterSpacing: "0.02em" }}
            >
              {context.companyName}
            </p>
            {subtitleState === "shown" ? (
              <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                {subtitle}
              </p>
            ) : (
              <p
                className={cn(
                  "mt-0.5 text-[11px] leading-snug",
                  subtitleState === "hidden"
                    ? "text-slate-400 line-through decoration-slate-300"
                    : "italic text-slate-400",
                )}
              >
                {subtitleState === "hidden"
                  ? "Tagline hidden on documents"
                  : "No bio — company name prints alone"}
              </p>
            )}
            {context.show.website && context.contact.website ? (
              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                {context.contact.website}
              </p>
            ) : null}
            {context.show.taxId && context.taxId ? (
              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                Tax ID: {context.taxId}
              </p>
            ) : null}
          </div>
        </div>
        {documentLabel ? (
          <div className="shrink-0 text-right">
            <p
              className="text-lg font-bold tracking-tight text-slate-900"
              style={{ letterSpacing: "0.02em" }}
            >
              {documentLabel}
            </p>
            <p className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-slate-400">
              Header crop
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
