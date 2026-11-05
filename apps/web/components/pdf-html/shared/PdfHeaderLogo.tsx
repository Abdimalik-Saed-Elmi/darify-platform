"use client";

import type { CompanyPdfContext } from "../types";
import { brandGradient } from "./helpers";
import { resolvePdfLogoSize } from "./pdf-logo-size";
import { safeImageSrc } from "@/lib/decode-html-entities";

export function PdfHeaderLogo({ context }: { context: CompanyPdfContext }) {
  const { width, height } = resolvePdfLogoSize(context);
  const logoSrc = safeImageSrc(context.logoUrl);
  const headerGradient = brandGradient(context.brandColor, context.accentColor);
  const fallback = Math.min(width, height);

  if (context.show.logo && logoSrc) {
    return (
      <div
        className="pdf-logo-wrap flex items-center justify-center shrink-0"
        style={{ width: `${width}px`, height: `${height}px` }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={logoSrc}
          alt={context.companyName}
          className="h-full w-full object-contain"
          loading="eager"
          decoding="sync"
          style={{
            maxWidth: "100%",
            maxHeight: "100%",
            display: "block",
          }}
        />
      </div>
    );
  }

  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-xl"
      style={{
        width: `${fallback}px`,
        height: `${fallback}px`,
        background: headerGradient,
        color: "#ffffff",
      }}
    >
      <span
        style={{
          fontSize: Math.max(14, Math.round(fallback * 0.38)),
          fontWeight: 700,
        }}
      >
        {context.companyName.charAt(0).toUpperCase()}
      </span>
    </div>
  );
}
