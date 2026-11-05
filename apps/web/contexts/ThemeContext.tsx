"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';

// Default colors matching the current theme
const DEFAULT_PRIMARY = '#2563eb'; // blue-600
const DEFAULT_SECONDARY = '#0ea5e9'; // sky-500

interface ThemeContextType {
  primary: string;
  secondary: string;
  updateColors: (primary: string | null, secondary: string | null) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  const { data: session } = useSession();
  const [overrideColors, setOverrideColors] = useState<{ primary?: string; secondary?: string } | null>(null);

  // Get colors from override (immediate updates) or session (persistent) or defaults
  const primaryColor = overrideColors?.primary ?? session?.user?.company?.themeColors?.primary ?? DEFAULT_PRIMARY;
  const secondaryColor = overrideColors?.secondary ?? session?.user?.company?.themeColors?.secondary ?? DEFAULT_SECONDARY;

  // Update colors function - sets override which takes precedence
  const updateColors = useCallback((primary: string | null, secondary: string | null) => {
    setOverrideColors({
      primary: primary || undefined,
      secondary: secondary || undefined,
    });
  }, []);

  // Apply CSS variables whenever colors change
  useEffect(() => {
    document.documentElement.style.setProperty('--company-primary', primaryColor);
    document.documentElement.style.setProperty('--company-secondary', secondaryColor);
  }, [primaryColor, secondaryColor]);

  // Listen for session updates to clear overrides when session changes
  useEffect(() => {
    if (session?.user?.company?.themeColors) {
      // If session has colors, use them (but keep override if it exists)
      // This allows session updates to work
    }
  }, [session]);

  return (
    <ThemeContext.Provider value={{ primary: primaryColor, secondary: secondaryColor, updateColors }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useCompanyTheme = () => {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useCompanyTheme must be used within a ThemeProvider');
  }
  return context;
};
