import type { Metadata } from "next";
import { Inter } from "next/font/google";

/**
 * The public page a reservation link opens (app/reservation-link/[token]/page.tsx).
 *
 * Follows: app/auth/layout.tsx - the same shell class and the same font. Two things differ, both on
 * purpose:
 *
 *  - The page scrolls. The auth layout pins the screen to one viewport and hides what overflows,
 *    which suits a short sign-in card; this card carries a photograph and the terms and is opened on
 *    a phone, where it can be taller than the screen.
 *  - Nothing in the head is ours. The root layout titles every page "... | Sukaan" and describes the
 *    platform, and a messaging app shows exactly those two lines as the preview of a link. This page
 *    is the client Company's, sent to its own customer (the owner, 18 November 2026, section 9), so
 *    the title is absolute and the description says nothing about us. The address is the secret, so
 *    no search engine is to keep it and no other site is told it.
 */
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-auth-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: { absolute: "Your offer" },
  description: "The unit and the terms you were offered.",
  applicationName: null,
  keywords: null,
  authors: null,
  creator: null,
  appleWebApp: { capable: false },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ReservationLinkLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={`auth-shell ${inter.variable} min-h-screen antialiased`}
      style={{
        fontFamily: 'var(--font-auth-inter), Inter, "Inter Fallback", sans-serif',
      }}
    >
      {children}
    </div>
  );
}
