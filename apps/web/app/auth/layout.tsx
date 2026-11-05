import { Inter } from "next/font/google";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-auth-inter",
  display: "swap",
});

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={`auth-shell ${inter.variable} min-h-screen h-screen overflow-hidden antialiased`}
      style={{
        fontFamily: 'var(--font-auth-inter), Inter, "Inter Fallback", sans-serif',
      }}
    >
      {children}
    </div>
  );
}
