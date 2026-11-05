"use client";

import type { ElementType, ReactNode } from "react";
import {
  AlertCircle,
  AlignLeft,
  Building2,
  Eye,
  ImageIcon,
  Loader2,
  Palette,
  Phone,
  RotateCcw,
  Save,
  ScrollText,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { PdfLogoSizeControls } from "./PdfLogoSizeControls";
import type { CompanyPdfContext } from "./types";

export type PdfBrandingForm = {
  pdfBrandColor: string | null;
  pdfAccentColor: string | null;
  pdfHeaderLogoUrl: string | null;
  pdfCompanyName: string | null;
  pdfContactPhone: string | null;
  pdfContactPhoneAlt: string | null;
  pdfContactEmail: string | null;
  pdfContactAddress: string | null;
  pdfWebsite: string | null;
  pdfTaxId: string | null;
  pdfFooterText: string | null;
  pdfBankDetails: string | null;
  pdfSubtitle: string | null;
  pdfShowLogo: boolean;
  pdfShowQrCode: boolean;
  pdfShowBankDetails: boolean;
  pdfShowFooterContact: boolean;
  pdfShowTaxId: boolean;
  pdfShowWebsite: boolean;
  pdfShowPaidStamp: boolean;
  pdfShowSubtitle: boolean;
  pdfLogoWidth: number;
  pdfLogoHeight: number;
};

type Props = {
  form: PdfBrandingForm;
  previewContext: CompanyPdfContext;
  companyNameFallback?: string | null;
  hasChanges: boolean;
  formValid: boolean;
  brandColorValid: boolean;
  accentColorValid: boolean;
  saving: boolean;
  resetting: boolean;
  onUpdate: <K extends keyof PdfBrandingForm>(
    key: K,
    value: PdfBrandingForm[K],
  ) => void;
  onLogoSizeChange: (next: { width: number; height: number }) => void;
  onSave: () => void;
  onReset: () => void;
  readOnly?: boolean;
};

function isValidHex(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

function SectionCard({
  eyebrow,
  title,
  description,
  icon: Icon,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  icon: ElementType;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-start gap-3 border-b border-slate-100 bg-linear-to-r from-teal-50/70 to-white px-5 py-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-teal-700 to-teal-500 text-white shadow-sm">
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
            {eyebrow}
          </p>
          <h2 className="mt-0.5 text-sm font-semibold text-slate-900">{title}</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
            {description}
          </p>
        </div>
      </header>
      <div className="space-y-5 p-5">{children}</div>
    </section>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  trailing,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={htmlFor} className="text-xs font-medium text-slate-700">
          {label}
        </Label>
        {trailing}
      </div>
      {children}
      {hint ? <p className="text-[11px] leading-relaxed text-slate-500">{hint}</p> : null}
    </div>
  );
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex cursor-pointer items-start justify-between gap-4 rounded-xl border p-4 transition-colors",
        checked
          ? "border-teal-200 bg-teal-50/70"
          : "border-slate-200 bg-slate-50/80",
      )}
    >
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-900">{label}</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">{description}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function ColorPickerField({
  id,
  label,
  value,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  hint?: string;
}) {
  const safe = isValidHex(value) ? value : "#2563eb";
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs font-medium text-slate-700">
        {label}
      </Label>
      <div className="flex items-center gap-2">
        <label
          htmlFor={`${id}-picker`}
          className="relative flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-slate-200 shadow-inner"
          style={{ backgroundColor: safe }}
        >
          <input
            id={`${id}-picker`}
            type="color"
            value={safe}
            onChange={(e) => onChange(e.target.value)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            aria-label={`${label} picker`}
          />
        </label>
        <Input
          id={id}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder="#2563eb"
          className="h-10 font-mono uppercase"
          maxLength={7}
        />
      </div>
      {hint ? <p className="text-[11px] leading-relaxed text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function PdfBrandingEditorColumn({
  form,
  previewContext,
  companyNameFallback,
  hasChanges,
  formValid,
  brandColorValid,
  accentColorValid,
  saving,
  resetting,
  onUpdate,
  onLogoSizeChange,
  onSave,
  onReset,
  readOnly = false,
}: Props) {
  const subtitleLength = (form.pdfSubtitle ?? "").length;

  return (
    <div className="space-y-5">
      <fieldset disabled={readOnly} className={cn("space-y-5", readOnly && "opacity-80")}>
      <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
          Branding editor
        </p>
        <h2 className="mt-1 text-sm font-semibold text-slate-900">
          Company identity for invoices and receipts
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-500">
          Sections below drive the live document on the right. Save to print
          these defaults on every branded PDF.
        </p>
      </div>

      <SectionCard
        eyebrow="01 · Header"
        title="Company name & logo"
        description="Identity printed at the top of invoices and receipts."
        icon={Building2}
      >
        <div className="grid gap-4">
          <Field
            label="Company name"
            htmlFor="pdfCompanyName"
            hint="Leave blank to use the name from your company profile."
          >
            <Input
              id="pdfCompanyName"
              value={form.pdfCompanyName ?? ""}
              onChange={(e) => onUpdate("pdfCompanyName", e.target.value)}
              placeholder={companyNameFallback ?? "Your company"}
            />
          </Field>
          <Field
            label="Header logo URL"
            htmlFor="pdfHeaderLogoUrl"
            hint="High-resolution print logo. Falls back to the company logo if blank."
          >
            <Input
              id="pdfHeaderLogoUrl"
              value={form.pdfHeaderLogoUrl ?? ""}
              onChange={(e) => onUpdate("pdfHeaderLogoUrl", e.target.value)}
              placeholder="https://…/logo.png"
            />
          </Field>
        </div>
      </SectionCard>

      <SectionCard
        eyebrow="02 · Logo size"
        title="Logo size"
        description="How large the logo prints in the document header."
        icon={ImageIcon}
      >
        <PdfLogoSizeControls
          width={form.pdfLogoWidth}
          height={form.pdfLogoHeight}
          onChange={onLogoSizeChange}
          logoUrl={previewContext.logoUrl}
          companyName={previewContext.companyName}
          brandColor={previewContext.brandColor}
          accentColor={previewContext.accentColor}
          subtitle={previewContext.subtitle}
          showSubtitle={previewContext.show.subtitle}
        />
      </SectionCard>

      <SectionCard
        eyebrow="03 · Bio"
        title="Bio / tagline"
        description="Optional line printed directly under the company name. Address stays in the footer."
        icon={AlignLeft}
      >
        <Field
          label="Bio / tagline"
          htmlFor="pdfSubtitle"
          hint="Example: Luxury residences in Westlands. Leave blank if you do not want a line."
          trailing={
            <span className="font-mono text-[11px] tabular-nums text-slate-400">
              {subtitleLength}/240
            </span>
          }
        >
          <Textarea
            id="pdfSubtitle"
            rows={3}
            maxLength={240}
            value={form.pdfSubtitle ?? ""}
            onChange={(e) => onUpdate("pdfSubtitle", e.target.value)}
            placeholder="e.g. Premium apartments in Westlands"
            className="min-h-[84px] resize-y"
          />
        </Field>
        <ToggleRow
          id="pdfShowSubtitle"
          label="Show under company name"
          description="When off, invoices and receipts hide this line after you save. Address is never printed here."
          checked={form.pdfShowSubtitle}
          onChange={(v) => onUpdate("pdfShowSubtitle", v)}
        />
      </SectionCard>

      <SectionCard
        eyebrow="04 · Colors"
        title="Brand colors"
        description="Header gradient, totals, and footer stroke on every branded PDF."
        icon={Palette}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <ColorPickerField
            id="pdfBrandColor"
            label="Brand color"
            value={form.pdfBrandColor ?? "#2563eb"}
            onChange={(v) => onUpdate("pdfBrandColor", v)}
            hint="Primary header color and emphasis."
          />
          <ColorPickerField
            id="pdfAccentColor"
            label="Accent color"
            value={form.pdfAccentColor ?? "#7c3aed"}
            onChange={(v) => onUpdate("pdfAccentColor", v)}
            hint="Secondary gradient stop and footer stroke."
          />
        </div>
        {(!brandColorValid || !accentColorValid) && (
          <p className="text-xs text-rose-600">
            Colors must be 6-digit hex values like <code>#2563eb</code>.
          </p>
        )}
      </SectionCard>

      <SectionCard
        eyebrow="05 · Contact"
        title="Contact information"
        description="Footer contact strip on invoices and receipts."
        icon={Phone}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Primary phone" htmlFor="pdfContactPhone">
            <Input
              id="pdfContactPhone"
              value={form.pdfContactPhone ?? ""}
              onChange={(e) => onUpdate("pdfContactPhone", e.target.value)}
              placeholder="+254 700 000 000"
            />
          </Field>
          <Field label="Secondary phone" htmlFor="pdfContactPhoneAlt">
            <Input
              id="pdfContactPhoneAlt"
              value={form.pdfContactPhoneAlt ?? ""}
              onChange={(e) => onUpdate("pdfContactPhoneAlt", e.target.value)}
              placeholder="Optional"
            />
          </Field>
          <Field label="Email address" htmlFor="pdfContactEmail">
            <Input
              id="pdfContactEmail"
              type="email"
              value={form.pdfContactEmail ?? ""}
              onChange={(e) => onUpdate("pdfContactEmail", e.target.value)}
              placeholder="billing@company.com"
            />
          </Field>
          <Field
            label="Website"
            htmlFor="pdfWebsite"
            hint="Shown in the header when “Website in header” is on."
          >
            <Input
              id="pdfWebsite"
              value={form.pdfWebsite ?? ""}
              onChange={(e) => onUpdate("pdfWebsite", e.target.value)}
              placeholder="company.com"
            />
          </Field>
        </div>
        <Field
          label="Address"
          htmlFor="pdfContactAddress"
          hint="Printed in the footer contact strip, not under the company name."
        >
          <Textarea
            id="pdfContactAddress"
            rows={2}
            value={form.pdfContactAddress ?? ""}
            onChange={(e) => onUpdate("pdfContactAddress", e.target.value)}
            placeholder="Street, City, Country"
          />
        </Field>
      </SectionCard>

      <SectionCard
        eyebrow="06 · Footer"
        title="Legal & payment"
        description="Tax ID, payment instructions, and the small print at the bottom of every PDF."
        icon={ScrollText}
      >
        <Field
          label="Tax ID"
          htmlFor="pdfTaxId"
          hint="Shown in the footer when “Tax ID in footer” is enabled."
        >
          <Input
            id="pdfTaxId"
            value={form.pdfTaxId ?? ""}
            onChange={(e) => onUpdate("pdfTaxId", e.target.value)}
            placeholder="VAT / KRA PIN / etc."
          />
        </Field>
        <Field
          label="Bank details"
          htmlFor="pdfBankDetails"
          hint="Appears in the Payment Instructions block of unpaid invoices when that block is enabled."
        >
          <Textarea
            id="pdfBankDetails"
            rows={4}
            value={form.pdfBankDetails ?? ""}
            onChange={(e) => onUpdate("pdfBankDetails", e.target.value)}
            placeholder={
              "Bank: ABC Bank\nAccount: 1234567890\nSWIFT: ABCDEFGH"
            }
          />
        </Field>
        <Field
          label="Footer text"
          htmlFor="pdfFooterText"
          hint="Optional small text shown at the very bottom of every PDF."
        >
          <Textarea
            id="pdfFooterText"
            rows={3}
            value={form.pdfFooterText ?? ""}
            onChange={(e) => onUpdate("pdfFooterText", e.target.value)}
            placeholder="Thank you for choosing us. Terms & conditions apply."
          />
        </Field>
      </SectionCard>

      <SectionCard
        eyebrow="07 · Visibility"
        title="Document sections"
        description="Show or hide blocks across all branded PDFs."
        icon={Eye}
      >
        <div className="grid gap-3">
          <ToggleRow
            id="pdfShowLogo"
            label="Show logo"
            description="Display the header logo when a logo URL is available."
            checked={form.pdfShowLogo}
            onChange={(v) => onUpdate("pdfShowLogo", v)}
          />
          <ToggleRow
            id="pdfShowFooterContact"
            label="Footer contact strip"
            description="Phone, email, and address block above the legal footer."
            checked={form.pdfShowFooterContact}
            onChange={(v) => onUpdate("pdfShowFooterContact", v)}
          />
          <ToggleRow
            id="pdfShowBankDetails"
            label="Bank / payment block"
            description="Print bank details on unpaid invoices."
            checked={form.pdfShowBankDetails}
            onChange={(v) => onUpdate("pdfShowBankDetails", v)}
          />
          <ToggleRow
            id="pdfShowTaxId"
            label="Tax ID in footer"
            description="Reveal your tax ID under Legal."
            checked={form.pdfShowTaxId}
            onChange={(v) => onUpdate("pdfShowTaxId", v)}
          />
          <ToggleRow
            id="pdfShowWebsite"
            label="Website in header"
            description="Print your website under the company name."
            checked={form.pdfShowWebsite}
            onChange={(v) => onUpdate("pdfShowWebsite", v)}
          />
          <ToggleRow
            id="pdfShowPaidStamp"
            label="PAID stamp"
            description="Highlight paid invoices with a stamp accent."
            checked={form.pdfShowPaidStamp}
            onChange={(v) => onUpdate("pdfShowPaidStamp", v)}
          />
          <ToggleRow
            id="pdfShowQrCode"
            label="QR code"
            description="Reserved for future QR payment links."
            checked={form.pdfShowQrCode}
            onChange={(v) => onUpdate("pdfShowQrCode", v)}
          />
        </div>
      </SectionCard>
      </fieldset>

      {!readOnly ? (
      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-md backdrop-blur supports-backdrop-filter:bg-white/85">
        <Button
          onClick={onSave}
          disabled={!hasChanges || saving || !formValid}
          className="gap-2 bg-slate-900 hover:bg-slate-800"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Save changes
        </Button>
        <Button
          variant="outline"
          type="button"
          disabled={resetting}
          onClick={onReset}
          className="gap-2"
        >
          {resetting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RotateCcw className="h-4 w-4" />
          )}
          Reset to defaults
        </Button>
        {hasChanges ? (
          <div className="ml-auto flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            Unsaved changes
          </div>
        ) : null}
      </div>
      ) : null}
    </div>
  );
}
