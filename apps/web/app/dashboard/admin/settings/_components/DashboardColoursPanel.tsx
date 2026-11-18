// Follows: app/dashboard/admin/settings/_components/CompanyProfilePanel.tsx (the same card, header,
// field pair, Save row and toasts; the same GET/PUT /api/v1/admin/settings/company-profile).
"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { AlertCircle, Check, Loader2, Palette, RotateCcw, Save } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateCompanyBrandingCaches } from "@/lib/admin-query-invalidation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { announceCompanyColours } from "@/hooks/useCompanyTheme";
import {
  chosenCompanyColours,
  deriveCompanyChrome,
  formatRatio,
  isCompanyDefaultPair,
  isHexColour,
  type CompanyChrome,
} from "@/lib/company-colours";

type CompanyProfile = {
  id: string;
  name: string;
  logo: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  updatedAt?: string;
};

type Draft = { primary: string; secondary: string };

async function fetchProfile(): Promise<CompanyProfile> {
  const res = await apiFetch<CompanyProfile>("/api/v1/admin/settings/company-profile");
  if (!res.success || !res.data) {
    throw new Error(formatApiError(res.error) || "Failed to load dashboard colors");
  }
  return res.data;
}

/**
 * The default pair, read from the token layer rather than written here: app/globals.css declares
 * --company-primary and --company-secondary at :root, and this asks the page what they are. It is
 * only called while the company has no colours of its own, when those two tokens ARE the default
 * (hooks/useCompanyTheme.ts removes its own values from the root element when nothing is chosen).
 */
function readDefaultPair(): Draft | null {
  const style = window.getComputedStyle(document.body);
  const primary = style.getPropertyValue("--company-primary").trim().toLowerCase();
  const secondary = style.getPropertyValue("--company-secondary").trim().toLowerCase();
  return isHexColour(primary) && isHexColour(secondary) ? { primary, secondary } : null;
}

const INVALID_HEX = "Enter the color as # and six characters, for example #1A2B3C.";

/**
 * The company's own dashboard colours: the sidebar, the buttons, the active menu item and the
 * accent. Two colours, a live preview, Save and Reset to default.
 *
 * A colour that cannot be read is refused by name with the ratio that was measured
 * (lib/company-colours.ts). The preview is made by the same function that measures, and the
 * dashboard is painted by the same recipe (app/globals.css), so what is shown here is what saves.
 */
export function DashboardColoursPanel() {
  const queryClient = useQueryClient();
  const { data: session, update: updateSession } = useSession();
  // What the admin has typed since the last save, or null when the form is untouched.
  const [edited, setEdited] = useState<Draft | null>(null);
  // The last whole colour of each field: the native picker cannot hold a half-typed value, so it
  // keeps this until the text beside it is whole again.
  const [lastWhole, setLastWhole] = useState<Partial<Draft>>({});
  const [defaults, setDefaults] = useState<Draft | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["company-profile"],
    queryFn: fetchProfile,
  });

  const stored = useMemo(
    () => (data ? chosenCompanyColours(data.primaryColor, data.secondaryColor) : null),
    [data],
  );

  // With nothing of its own stored, the form starts from the default - read off the page one
  // frame later, so a reset that has just been announced is already on it.
  useEffect(() => {
    if (!data || stored) return;
    const frame = window.requestAnimationFrame(() => setDefaults(readDefaultPair()));
    return () => window.cancelAnimationFrame(frame);
  }, [data, stored]);

  // The form starts from the company's own pair, or from the default when it has none.
  const base: Draft | null = stored ? { primary: stored.primary, secondary: stored.secondary } : defaults;
  const draft = edited ?? base;
  const hasChanges = edited !== null;

  const primaryValid = !!draft && isHexColour(draft.primary);
  const secondaryValid = !!draft && isHexColour(draft.secondary);
  const chrome: CompanyChrome | null = useMemo(
    () => (draft && primaryValid && secondaryValid ? deriveCompanyChrome(draft.primary, draft.secondary) : null),
    [draft, primaryValid, secondaryValid],
  );

  // The default is shown as the dashboard shows it - the token layer's own values - and not as
  // the recipe would make it from the same two colours. That holds for an untouched form AND for
  // a form typed back to the default pair: saving that pair stores nothing (see handleSave), so
  // the preview must not promise the recipe's darker sidebar.
  const draftIsDefault = !!draft && primaryValid && secondaryValid && isCompanyDefaultPair(draft.primary, draft.secondary);
  const showingDefault = (!stored && !hasChanges) || draftIsDefault;

  const afterWrite = async (updated: CompanyProfile, primary: string | null, secondary: string | null) => {
    announceCompanyColours(primary, secondary);
    queryClient.setQueryData(["company-profile"], updated);
    await invalidateCompanyBrandingCaches(queryClient);
    await updateSession({
      company: {
        ...session?.user?.company,
        primaryColor: primary,
        secondaryColor: secondary,
        themeColors: primary && secondary ? { primary, secondary } : null,
      },
    });
  };

  const saveMutation = useMutation({
    mutationFn: async (payload: Draft) => {
      const res = await apiFetch<CompanyProfile>("/api/v1/admin/settings/company-profile", {
        method: "PUT",
        body: JSON.stringify({
          primaryColor: payload.primary.trim().toLowerCase(),
          secondaryColor: payload.secondary.trim().toLowerCase(),
        }),
      });
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to save");
      }
      return res.data;
    },
    onSuccess: async (updated, payload) => {
      setEdited(null);
      await afterWrite(updated, payload.primary.trim().toLowerCase(), payload.secondary.trim().toLowerCase());
      adminToast({
        title: "Dashboard colors saved",
        description: "Your sidebar, buttons and accents now use your colors.",
      });
    },
    onError: (error: unknown) => {
      adminToast({
        title: "Save failed",
        description: error instanceof Error ? error.message : "Failed to save dashboard colors",
        variant: "destructive",
      });
    },
  });

  const resetMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<CompanyProfile>("/api/v1/admin/settings/company-profile", {
        method: "PUT",
        body: JSON.stringify({ primaryColor: null, secondaryColor: null }),
      });
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to reset");
      }
      return res.data;
    },
    onSuccess: async (updated) => {
      setEdited(null);
      await afterWrite(updated, null, null);
      adminToast({
        title: "Dashboard colors reset",
        description: "Your dashboard is back on the default colors.",
      });
    },
    onError: (error: unknown) => {
      adminToast({
        title: "Reset failed",
        description: error instanceof Error ? error.message : "Failed to reset dashboard colors",
        variant: "destructive",
      });
    },
  });

  const setField = (key: keyof Draft, value: string) => {
    if (!base) return;
    setEdited((prev) => ({ ...(prev ?? base), [key]: value }));
    if (isHexColour(value)) setLastWhole((prev) => ({ ...prev, [key]: value.trim().toLowerCase() }));
  };

  const handleSave = () => {
    if (!draft) return;
    if (!chrome) {
      adminToast({ title: "Colors not saved", description: INVALID_HEX, variant: "destructive" });
      return;
    }
    if (chrome.refusals.length > 0) {
      adminToast({
        title: "Colors not saved",
        description: chrome.refusals.join(" "),
        variant: "destructive",
      });
      return;
    }
    // The default pair is not a choice (lib/company-colours.ts, isCompanyDefaultPair). Saving it
    // is a reset: nothing is stored, and the dashboard stays exactly as it was.
    if (draftIsDefault) {
      if (stored) resetMutation.mutate();
      else setEdited(null);
      return;
    }
    saveMutation.mutate(draft);
  };

  const handleReset = () => {
    if (stored) {
      resetMutation.mutate();
      return;
    }
    // Nothing is stored, so there is nothing to write: put the form back on the default.
    setEdited(null);
  };

  if (isLoading || !draft) {
    return (
      <div className="flex min-h-[24vh] items-center justify-center gap-2 text-slate-600">
        <Loader2 className="h-5 w-5 animate-spin" />
        Loading dashboard colors…
      </div>
    );
  }

  const busy = saveMutation.isPending || resetMutation.isPending;
  // A record can hold a pair this screen would refuse (written before the check, or by a form
  // that does not run it). The dashboard ignores it; say so rather than show the default silently.
  const recordPrimary = data?.primaryColor;
  const recordSecondary = data?.secondaryColor;
  const storedButUnreadable =
    !stored &&
    isHexColour(recordPrimary) &&
    isHexColour(recordSecondary) &&
    deriveCompanyChrome(recordPrimary, recordSecondary).refusals.length > 0;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white shadow-md">
              <Palette className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Dashboard colors</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                The sidebar, buttons, active menu item and accents everyone in your company sees
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <ColourField
                id="dash-primary"
                label="Primary color"
                hint="The sidebar, buttons and the active menu item."
                value={draft.primary}
                pickerValue={primaryValid ? draft.primary.trim().toLowerCase() : (lastWhole.primary ?? base?.primary ?? "")}
                valid={primaryValid}
                onChange={(v) => setField("primary", v)}
                refusals={chrome ? chrome.checks.filter((c) => c.about === "primary" && c.refuses && !c.passes) : []}
              />
              <ColourField
                id="dash-secondary"
                label="Secondary color"
                hint="The accent: the avatar chip and the accent rule."
                value={draft.secondary}
                pickerValue={
                  secondaryValid ? draft.secondary.trim().toLowerCase() : (lastWhole.secondary ?? base?.secondary ?? "")
                }
                valid={secondaryValid}
                onChange={(v) => setField("secondary", v)}
                refusals={chrome ? chrome.checks.filter((c) => c.about === "secondary" && c.refuses && !c.passes) : []}
              />

              {chrome ? (
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-4">
                  <p className="text-sm font-medium text-slate-900">Measured contrast</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Text needs at least 4.5:1 to be read. A color that falls below it is not saved.
                  </p>
                  <ul className="mt-3 space-y-2">
                    {chrome.checks.map((c) => (
                      <li key={c.name} className="flex items-start justify-between gap-3 text-xs">
                        <span className="text-slate-700">{c.name}</span>
                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 font-medium tabular-nums",
                            c.passes ? "text-emerald-700" : c.refuses ? "text-red-600" : "text-amber-700",
                          )}
                        >
                          {c.passes ? <Check className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
                          {formatRatio(c.ratio)}:1
                          <span className="sr-only">
                            {c.passes ? "passes" : c.refuses ? "fails and cannot be saved" : "is hard to see"}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {chrome.checks.some((c) => !c.refuses && !c.passes) ? (
                    <p className="mt-3 text-xs text-amber-700">
                      Your secondary color is close to the sidebar&apos;s own color, so the avatar chip
                      will be hard to pick out. It can still be saved.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label>Preview</Label>
              <ChromePreview chrome={showingDefault ? null : chrome} companyName={data?.name ?? "Your company"} />
              <p className="text-xs text-slate-500">
                {showingDefault
                  ? "These are the default colors. Nothing changes on your dashboard until you save."
                  : "Nothing changes on your dashboard until you save."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
            <Button
              onClick={handleSave}
              disabled={!hasChanges || busy}
              className="bg-slate-900 hover:bg-slate-800 gap-2"
            >
              {saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save colors
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleReset}
              disabled={busy || (!stored && !hasChanges)}
              className="gap-2"
            >
              {resetMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )}
              Reset to default
            </Button>
            {hasChanges && <span className="text-xs text-amber-700">Unsaved changes</span>}
          </div>
        </div>
      </div>

      {storedButUnreadable ? (
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            The colors on your company record ({data?.primaryColor} and {data?.secondaryColor}) cannot
            be read on a dashboard, so the default colors are shown instead. Choose a pair here to
            replace them.
          </AlertDescription>
        </Alert>
      ) : null}

      <Alert>
        <Check className="h-4 w-4" />
        <AlertDescription>
          These two colors are also what your invoices, receipts and other PDFs use when PDF settings
          do not set their own. Your logo is changed under Company Profile.
        </AlertDescription>
      </Alert>
    </div>
  );
}

function ColourField({
  id,
  label,
  hint,
  value,
  pickerValue,
  valid,
  onChange,
  refusals,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
  /** What the native picker shows: the value when it is whole, the last whole one when it is not. */
  pickerValue: string;
  valid: boolean;
  onChange: (value: string) => void;
  refusals: { name: string; ratio: number; required: number }[];
}) {
  const describedBy = `${id}-hint`;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="color"
          value={pickerValue}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-14 p-1"
          aria-describedby={describedBy}
        />
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`${label} as a hex value`}
          aria-invalid={!valid || refusals.length > 0}
          maxLength={7}
          spellCheck={false}
        />
      </div>
      <p id={describedBy} className="text-xs text-slate-500">
        {hint}
      </p>
      {!valid ? (
        <p role="alert" className="text-xs text-red-600">
          {INVALID_HEX}
        </p>
      ) : null}
      {refusals.map((r) => (
        <p key={r.name} role="alert" className="text-xs text-red-600">
          {r.name} measures {formatRatio(r.ratio)}:1. It needs at least {r.required}:1 to be read, so
          this color cannot be saved.
        </p>
      ))}
    </div>
  );
}

/**
 * A small dashboard, drawn with the same tokens the real chrome reads (MainSidebar, SidebarItem,
 * SidebarDropdown, SidebarUserAvatar, NavbarCompanyChip). With `chrome` it re-declares those tokens
 * on its own element from the draft, so the draft shows here and nowhere else; without it, it
 * shows whatever the page is wearing - the default.
 */
function ChromePreview({ chrome, companyName }: { chrome: CompanyChrome | null; companyName: string }) {
  const style = chrome
    ? ({
        ...chrome.tokens,
        // var() resolves where it is declared, so the two that are built from the others are
        // declared again here, exactly as the client scope in globals.css builds them.
        "--rail": "var(--company-primary-deep)",
        "--rail-image":
          "linear-gradient(185deg, var(--rail-top) 0%, var(--company-primary-deep) 55%, var(--rail-bottom) 100%)",
      } as React.CSSProperties)
    : undefined;

  return (
    <div
      aria-hidden="true"
      style={style}
      className="flex h-[236px] overflow-hidden rounded-xl border border-slate-200 bg-[var(--bg)] select-none"
    >
      <div className="flex w-[132px] shrink-0 flex-col bg-[var(--rail)] [background-image:var(--rail-image)] p-2">
        <p className="truncate px-2 pt-1 pb-2 text-[11px] font-semibold text-white">{companyName}</p>
        <p className="px-2 pt-1 pb-1 text-[9px] font-bold tracking-[0.17em] uppercase text-[var(--ink-on-rail-faint)]">
          Property
        </p>
        <span className="rounded-[5px] bg-[linear-gradient(90deg,var(--rail-pill-from),var(--rail-pill-to))] px-2 py-1.5 text-[11px] font-semibold text-white">
          Dashboard
        </span>
        <span className="px-2 py-1.5 text-[11px] text-[color:var(--ink-on-rail-strong)]">Units</span>
        <span className="px-2 py-1.5 text-[11px] text-[var(--ink-on-rail-muted)]">Leases</span>
        <span className="px-2 py-1.5 text-[11px] text-[var(--ink-on-rail-muted)]">Invoices</span>
        <div className="mt-auto flex items-center gap-2 px-1 pb-1">
          <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-[var(--company-secondary)] text-[11px] font-extrabold text-[color:var(--company-on-secondary)]">
            AB
          </span>
          <span className="truncate text-[10px] font-semibold tracking-[0.14em] uppercase text-[var(--ink-on-rail)]">
            Admin
          </span>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-[var(--line)] bg-[var(--card)] px-3 py-2">
          <span className="flex h-5 w-5 flex-none items-center justify-center rounded-[5px] bg-[var(--company-primary-tint)] text-[10px] font-bold text-[var(--company-primary-text)]">
            {companyName.slice(0, 1).toUpperCase()}
          </span>
          <span className="truncate text-[11.5px] font-[650] text-[var(--ink-2)]">{companyName}</span>
        </div>
        <div className="flex-1 space-y-2.5 p-3">
          <div className="relative overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--card)] p-3">
            <div className="absolute inset-y-0 left-0 w-[3px] bg-[var(--company-secondary)]" />
            <p className="text-[11px] text-[var(--ink-3)]">Collected this month</p>
            <p className="text-[15px] font-semibold text-[var(--ink)] tabular-nums">12,500</p>
            <p className="mt-1 text-xs font-[650] text-[color:var(--company-primary-text)]">View all</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-[var(--company-primary)] px-2.5 py-1.5 text-xs font-[650] text-white">
              New invoice
            </span>
            <span className="rounded-lg bg-[var(--company-primary-lift)] px-2.5 py-1.5 text-xs font-[650] text-white">
              Hover
            </span>
            <span className="rounded-full bg-[var(--company-primary-tint)] px-2 py-1 text-[11px] font-medium text-[color:var(--company-primary-text)]">
              Chip
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
