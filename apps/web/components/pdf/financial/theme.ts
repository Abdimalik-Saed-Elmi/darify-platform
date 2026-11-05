/** SkyProperty financial PDF brand palette */
export const PDF_COLORS = {
  slate900: "#0f172a",
  slate800: "#1e293b",
  slate700: "#334155",
  slate500: "#64748b",
  slate400: "#94a3b8",
  slate200: "#e2e8f0",
  slate100: "#f1f5f9",
  slate50: "#f8fafc",
  blue600: "#2563eb",
  blue500: "#3b82f6",
  blue50: "#eff6ff",
  emerald600: "#059669",
  emerald700: "#047857",
  emerald50: "#ecfdf5",
  amber600: "#d97706",
  amber50: "#fffbeb",
  red600: "#dc2626",
  red50: "#fef2f2",
  white: "#ffffff",
} as const;

export const PDF_BRAND = {
  accent: PDF_COLORS.blue600,
  headerBg: PDF_COLORS.slate900,
  headerAccent: PDF_COLORS.blue600,
  paid: PDF_COLORS.emerald600,
  partial: PDF_COLORS.amber600,
  overdue: PDF_COLORS.red600,
} as const;
