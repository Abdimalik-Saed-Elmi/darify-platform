"use client";

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { BRAND } from '@/lib/brand-theme';

const DEFAULT_PRIMARY = BRAND.accent;
const DEFAULT_SECONDARY = BRAND.accentStrong;

// Global state for immediate updates (shared across all hook instances)
let globalOverrideColors: { primary?: string; secondary?: string } | null = null;
const listeners = new Set<() => void>();

const notifyListeners = () => {
  listeners.forEach(listener => listener());
};

export const useCompanyTheme = () => {
  const { data: session } = useSession();
  const [, forceUpdate] = useState({});

  // Listen for theme color updates via custom event
  useEffect(() => {
    const handleThemeUpdate = (event: CustomEvent) => {
      const { primary, secondary } = event.detail;
      globalOverrideColors = {
        primary: primary || undefined,
        secondary: secondary || undefined,
      };
      notifyListeners();
    };

    const updateListener = () => {
      forceUpdate({});
    };

    window.addEventListener('themeColorsUpdated', handleThemeUpdate as EventListener);
    listeners.add(updateListener);

    return () => {
      window.removeEventListener('themeColorsUpdated', handleThemeUpdate as EventListener);
      listeners.delete(updateListener);
    };
  }, []);

  // Use override colors if available, otherwise use session colors, then defaults
  const primaryColor = globalOverrideColors?.primary ?? session?.user?.company?.themeColors?.primary ?? DEFAULT_PRIMARY;
  const secondaryColor = globalOverrideColors?.secondary ?? session?.user?.company?.themeColors?.secondary ?? DEFAULT_SECONDARY;

  useEffect(() => {
    document.documentElement.style.setProperty('--company-primary', primaryColor);
    document.documentElement.style.setProperty('--company-secondary', secondaryColor);
    // Keep static brand tokens in sync for scrollbars / color-mix utilities
    document.documentElement.style.setProperty('--brand-accent', primaryColor);
    document.documentElement.style.setProperty('--brand-accent-strong', secondaryColor);
    document.documentElement.style.setProperty(
      '--brand-accent-muted',
      secondaryColor
    );
  }, [primaryColor, secondaryColor]);

  return {
    primary: primaryColor,
    secondary: secondaryColor,
  };
};
