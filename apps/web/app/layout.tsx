import type { Metadata, Viewport } from "next";
import { Inter, Playfair_Display } from "next/font/google";
import "./globals.css";
import "./print-styles.css";
import { ReactQueryProvider } from "@/components/providers/query-provider";
import SessionProviderWrapper from "@/components/providers/SessionProviderWrapper";
import { Toaster } from "react-hot-toast";
import PWARegistration from "@/components/pwa-registration";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
});

const BRAND = {
  name: "Sukaan",
  tagline: "Smart Property & Payment Platform",
  /** Vibrant sky blue from brand mark */
  themeColor: "#0078f0",
  /** Dark navy from brand mark */
  backgroundColor: "#002888",
  accentTeal: "#00a86b",
} as const;

export const metadata: Metadata = {
  applicationName: BRAND.name,
  title: {
    default: `${BRAND.name} — ${BRAND.tagline}`,
    template: `%s | ${BRAND.name}`,
  },
  description:
    "Sukaan is a smart property & payment platform for property management companies and owners. Manage buildings, tenants, rent collection, maintenance, and tenant Messages in one place.",
  keywords: [
    "Sukaan",
    "property management",
    "rent collection",
    "tenant portal",
    "smart payments",
  ],
  authors: [{ name: "Sukaan" }],
  creator: "Sukaan",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: BRAND.name,
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
    shortcut: ["/favicon.ico"],
  },
  other: {
    "msapplication-TileColor": BRAND.themeColor,
    "msapplication-config": "/icons/browserconfig.xml",
    "mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  // TOPBAR-AND-DARK.md section 2, rule 1: the top bar's two segments are the only switch, and
  // light is the default on every machine. A prefers-color-scheme pair here would hand native
  // widgets (scrollbars, date pickers) to the OS instead, so the scheme is declared light and
  // the theme module moves it with the switch.
  themeColor: BRAND.themeColor,
  colorScheme: "light",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning data-qb-installed="true">
      <body
        className={`${inter.variable} ${playfair.variable} font-sans antialiased`}
        suppressHydrationWarning
      >
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <ReactQueryProvider>
          <SessionProviderWrapper>
            {children}
            <PWARegistration />
          </SessionProviderWrapper>
          <Toaster
            position="top-right"
            reverseOrder={false}
            gutter={8}
            containerClassName=""
            containerStyle={{}}
            toastOptions={{
              duration: 4000,
              style: {
                background: "#363636",
                color: "#fff",
              },
              success: {
                duration: 3000,
                style: {
                  background: "#10B981",
                },
              },
              error: {
                duration: 4000,
                style: {
                  background: "#EF4444",
                },
              },
              loading: {
                duration: Infinity,
                style: {
                  background: "#3B82F6",
                },
              },
            }}
          />
        </ReactQueryProvider>
      </body>
    </html>
  );
}
