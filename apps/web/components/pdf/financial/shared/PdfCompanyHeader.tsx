import React from "react";
import { Image, Text, View } from "@react-pdf/renderer";
import type { CompanyPdfInfo } from "../types";
import { pdfStyles } from "./styles";

type Props = {
  company: CompanyPdfInfo;
  docTitle: string;
  metaLines?: string[];
  badge?: { label: string; tone?: "success" | "warning" | "danger" | "muted" };
};

export function PdfCompanyHeader({
  company,
  docTitle,
  metaLines = [],
  badge,
}: Props) {
  const initial = (company.name || "S").charAt(0).toUpperCase();

  return (
    <>
      <View style={pdfStyles.headerBand}>
        <View style={pdfStyles.headerLeft}>
          {company.logoSrc ? (
            <Image src={company.logoSrc} style={pdfStyles.logo} />
          ) : (
            <View style={pdfStyles.logoFallback}>
              <Text style={pdfStyles.logoFallbackText}>{initial}</Text>
            </View>
          )}
          <View>
            <Text style={pdfStyles.companyName}>{company.name}</Text>
            {company.address ? (
              <Text style={pdfStyles.companyMeta}>{company.address}</Text>
            ) : null}
            {company.phone ? (
              <Text style={pdfStyles.companyMeta}>{company.phone}</Text>
            ) : null}
            {company.email ? (
              <Text style={pdfStyles.companyMeta}>{company.email}</Text>
            ) : null}
          </View>
        </View>

        <View style={pdfStyles.headerRight}>
          <Text style={pdfStyles.docTitle}>{docTitle}</Text>
          {metaLines.map((line) => (
            <Text key={line} style={pdfStyles.docMeta}>
              {line}
            </Text>
          ))}
          {badge ? (
            <View
              style={[
                pdfStyles.badge,
                badge.tone === "warning" ? pdfStyles.badgeWarning : {},
                badge.tone === "danger" ? pdfStyles.badgeDanger : {},
                badge.tone === "muted" ? pdfStyles.badgeMuted : {},
              ]}
            >
              <Text style={pdfStyles.badgeText}>{badge.label}</Text>
            </View>
          ) : null}
        </View>
      </View>
      <View style={pdfStyles.headerAccent} />
    </>
  );
}
