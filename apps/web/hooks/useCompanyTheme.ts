"use client";

import { useEffect, useState } from 'react';
import { useCompanyBranding } from '@/hooks/useCompanyBranding';
import { chosenCompanyColours, type CompanyColourChoice } from '@/lib/company-colours';
import { companyThemeOverrideHolds } from '@/lib/company-theme-key';

/**
 * A company's own dashboard colours, applied.
 *
 * Called once, from app/sidebar/_components/ClientChrome.tsx - the wrapper of every client
 * dashboard - so the sidebar, the top bar, the active menu item and the accents follow the
 * company. (Its only caller used to be the chat page, so the colours reached one screen.)
 *
 * WHAT CHANGED ON 18 NOVEMBER 2026, AND WHY:
 *  - The default is no longer an orange from lib/brand-theme.ts written over the tokens. A company
 *    that has chosen nothing gets NOTHING from this hook, and sees the client scope's own values
 *    in app/globals.css (the navy). The default lives in the token layer, in one place.
 *  - The record's pair is read through chosenCompanyColours(), which answers null for the column
 *    defaults (#000000 / #FFFFFF: "nobody chose") and for a pair that cannot be read.
 *  - It no longer writes --brand-accent*. The custom block in globals.css makes the whole family
 *    from --company-primary and --company-secondary, with the same recipe the contrast check
 *    measures; this hook supplies those two and the measured text colour for the accent.
 *
 * AND ON THE SAME DAY AT 21:10 (three layers that must never be confused): this hook writes the
 * company's layer and only that - --company-primary, --company-secondary and the computed
 * --company-on-secondary, on the root element, where globals.css declares their defaults
 * (#00467a and #ea9e18). Removing them is what "reset to the default" means. It never writes a
 * --brand* token, which is Darify's, and never a meaning colour, which is nobody's to set.
 * harness/colour-layers.mjs holds this file to exactly that: it may name the three --company-*
 * tokens below and the three retired names it clears, each pinned by name, and ANY other
 * --brand*, --company-* or meaning token in a string here fails the guard. (When this comment was
 * first written that sentence was false - the file was exempt whole - and a reviewer's three
 * plants proved it. The exemption is per token now and the guard's self-test plants all three.)
 *
 * ITEM P, DONE ON 19 NOVEMBER 2026 (it was noted here as outside that change and left as it was).
 * hooks/useCompanyBranding.ts, which this hook reads the pair through, cached under a CONSTANT query
 * key - no companyId, no theme updatedAt - so "a key that is only the company id is a key that never
 * notices a change" was not even what it was. The key is companyId + Company.updatedAt now
 * (lib/company-theme-key.ts), and the override below is no longer permanent: see announceCompanyColours.
 */

type Override = {
  primary: string | null;
  secondary: string | null;
  /**
   * The Company.updatedAt the save came back with. The override is a bridge until the fetch catches
   * up to it, not a standing opinion - see companyThemeOverrideHolds.
   */
  updatedAt: string | null;
};

// Global state for immediate updates (shared across all hook instances)
let globalOverrideColors: Override | null = null;
const listeners = new Set<() => void>();

const notifyListeners = () => {
  listeners.forEach(listener => listener());
};

export const THEME_COLORS_UPDATED_EVENT = 'themeColorsUpdated';

/**
 * Tells every mounted dashboard in THIS tab that the company's colours have just been saved, so the
 * change shows without a reload. Pass nulls for "reset to the default".
 *
 * `updatedAt` is the Company.updatedAt the save returned, and it ends the override: the announced
 * pair wins only until a fetch brings back branding that is as new. It used to win outright for the
 * life of the page, which meant a tab that had saved could never see a save made anywhere else - a
 * value that never notices a change, the same fault as the constant cache key, one layer up.
 *
 * OTHER TABS are not reached from here and need nothing new: the panel's save also calls NextAuth's
 * update(), which posts to BroadcastChannel("next-auth"), every other tab refetches the session from
 * the shared cookie, and the new updatedAt moves the query key there (lib/company-theme-key.ts).
 */
export function announceCompanyColours(
  primary: string | null,
  secondary: string | null,
  updatedAt: string | null,
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(THEME_COLORS_UPDATED_EVENT, { detail: { primary, secondary, updatedAt } }),
  );
}

const COMPANY_PROPERTIES = ['--company-primary', '--company-secondary', '--company-on-secondary'] as const;
// Written by this hook before 18 November 2026; cleared so an old value cannot outlive a deploy
// in a tab that stays open.
const RETIRED_PROPERTIES = ['--brand-accent', '--brand-accent-strong', '--brand-accent-muted'] as const;

export const useCompanyTheme = (): {
  /** The company's chosen pair with its derived chrome, or null when it sees the default. */
  choice: CompanyColourChoice | null;
  isCustom: boolean;
} => {
  // The live company profile once it has loaded, the sign-in session until then: the same read
  // SidebarLogo makes for the logo, so a colleague sees a change without signing in again.
  const branding = useCompanyBranding();
  const [, forceUpdate] = useState({});

  // Listen for theme color updates via custom event
  useEffect(() => {
    const handleThemeUpdate = (event: CustomEvent) => {
      const { primary, secondary, updatedAt } = event.detail ?? {};
      globalOverrideColors = {
        primary: primary || null,
        secondary: secondary || null,
        updatedAt: updatedAt || null,
      };
      notifyListeners();
    };

    const updateListener = () => {
      forceUpdate({});
    };

    window.addEventListener(THEME_COLORS_UPDATED_EVENT, handleThemeUpdate as EventListener);
    listeners.add(updateListener);

    return () => {
      window.removeEventListener(THEME_COLORS_UPDATED_EVENT, handleThemeUpdate as EventListener);
      listeners.delete(updateListener);
    };
  }, []);

  // A save made in this tab wins until the fetch catches up to it - including a reset, which is why
  // the override carries nulls rather than falling through to a session not yet refreshed. Once
  // branding as new as the save has arrived (its own save coming back, or a later one from another
  // tab), the override is dropped and the record is the only opinion again.
  // Asked, never written: render changes no module state, so a double render decides the same thing.
  const override =
    globalOverrideColors !== null &&
    companyThemeOverrideHolds(globalOverrideColors.updatedAt, branding.updatedAt)
      ? globalOverrideColors
      : null;
  const rawPrimary = override ? override.primary : branding.primaryColor;
  const rawSecondary = override ? override.secondary : branding.secondaryColor;
  const choice = chosenCompanyColours(rawPrimary, rawSecondary);

  const primary = choice?.primary ?? null;
  const secondary = choice?.secondary ?? null;
  const onSecondary = choice?.chrome.tokens['--company-on-secondary'] ?? null;

  // "Applied as CSS custom properties on the root element, one object, set once" (the owner, 21:10
  // §3). One object: the two the company chose and the one computed for it, built together so a
  // half-applied theme cannot exist. Set once: this effect, on the root element, and nowhere else.
  useEffect(() => {
    const style = document.documentElement.style;
    RETIRED_PROPERTIES.forEach(name => style.removeProperty(name));
    const theme: Record<string, string> | null =
      primary && secondary && onSecondary
        ? {
            '--company-primary': primary,
            '--company-secondary': secondary,
            '--company-on-secondary': onSecondary,
          }
        : null;
    if (theme) {
      for (const [name, value] of Object.entries(theme)) style.setProperty(name, value);
    } else {
      // Reset to the default in one click: the properties come off and app/globals.css's own
      // values at :root are what the dashboard sees again.
      COMPANY_PROPERTIES.forEach(name => style.removeProperty(name));
    }
  }, [primary, secondary, onSecondary]);

  return { choice, isCustom: choice !== null };
};
