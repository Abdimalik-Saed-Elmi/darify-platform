"use client";

import { useEffect, useState } from 'react';
import { useCompanyBranding } from '@/hooks/useCompanyBranding';
import { chosenCompanyColours, type CompanyColourChoice } from '@/lib/company-colours';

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
 */

type Override = { primary: string | null; secondary: string | null };

// Global state for immediate updates (shared across all hook instances)
let globalOverrideColors: Override | null = null;
const listeners = new Set<() => void>();

const notifyListeners = () => {
  listeners.forEach(listener => listener());
};

export const THEME_COLORS_UPDATED_EVENT = 'themeColorsUpdated';

/**
 * Tells every mounted dashboard the company's colours have just been saved, so the change shows
 * without a reload. Pass nulls for "reset to the default".
 */
export function announceCompanyColours(primary: string | null, secondary: string | null): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(THEME_COLORS_UPDATED_EVENT, { detail: { primary, secondary } }),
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
      const { primary, secondary } = event.detail ?? {};
      globalOverrideColors = {
        primary: primary || null,
        secondary: secondary || null,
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

  // A save made in this tab wins outright - including a reset, which is why the override carries
  // nulls rather than falling through to a session that has not been refreshed yet.
  const rawPrimary = globalOverrideColors ? globalOverrideColors.primary : branding.primaryColor;
  const rawSecondary = globalOverrideColors ? globalOverrideColors.secondary : branding.secondaryColor;
  const choice = chosenCompanyColours(rawPrimary, rawSecondary);

  const primary = choice?.primary ?? null;
  const secondary = choice?.secondary ?? null;
  const onSecondary = choice?.chrome.tokens['--on-highlight'] ?? null;

  useEffect(() => {
    const style = document.documentElement.style;
    RETIRED_PROPERTIES.forEach(name => style.removeProperty(name));
    if (primary && secondary && onSecondary) {
      style.setProperty('--company-primary', primary);
      style.setProperty('--company-secondary', secondary);
      style.setProperty('--company-on-secondary', onSecondary);
    } else {
      COMPANY_PROPERTIES.forEach(name => style.removeProperty(name));
    }
  }, [primary, secondary, onSecondary]);

  return { choice, isCustom: choice !== null };
};
