"use client";

import { useState } from "react";
import Image from "next/image";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  Building2,
  KeyRound,
  Receipt,
  ShieldCheck,
  Users,
  Wrench,
} from "lucide-react";
import { MotionConfig, motion } from "framer-motion";
import { useInBrowser } from "@/hooks/use-in-browser";
import { cn } from "@/lib/utils";

/** The year on the reader's clock (useInBrowser says why not the server's). */
function ThisYear() {
  return useInBrowser() ? <>{new Date().getFullYear()}</> : null;
}

const HIGHLIGHTS: { icon: LucideIcon; title: string; description: string }[] = [
  {
    icon: Building2,
    title: "Buildings & units",
    description: "Portfolios, floors, and availability at a glance.",
  },
  {
    icon: Users,
    title: "Tenant management",
    description: "Leases, profiles, and occupancy in one workspace.",
  },
  {
    icon: Receipt,
    title: "Rent & billing",
    description: "Payments, invoices, and balances tracked live.",
  },
  {
    icon: Wrench,
    title: "Maintenance",
    description: "Work orders and property upkeep, end to end.",
  },
];

const STATS = [
  { value: "24/7", label: "Cloud access" },
  { value: "256-bit", label: "Encryption" },
  { value: "Multi", label: "Company ready" },
];

/**
 * Whose page this is, when it is not ours.
 *
 * A page a client Company sends to its own customer carries the client's name and logo and never
 * ours (the owner, 18 November 2026, section 9). Passing `client` at all - even `null`, while the
 * client is not yet known or cannot be told - takes our panel, our logo and our footer off the page;
 * an object puts the client's own mark where ours was. Left out, the shell is exactly as it was.
 */
export type AuthShellClient = { name: string; logo: string | null };

type AuthShellProps = {
  children: React.ReactNode;
  className?: string;
  client?: AuthShellClient | null;
};

const fadeUp = {
  hidden: { opacity: 0, y: 24 },
  visible: (delay: number) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] as const },
  }),
};

const slideIn = {
  hidden: { opacity: 0, x: 32 },
  visible: {
    opacity: 1,
    x: 0,
    transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] as const },
  },
};

export function AuthCard({
  children,
  className,
  title,
  subtitle,
}: {
  children: React.ReactNode;
  className?: string;
  title?: string;
  subtitle?: string;
}) {
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={slideIn}
      className={cn(
        "relative w-full overflow-hidden rounded-[10px] border border-[color:var(--line)] bg-[var(--card)] p-6 text-[color:var(--ink)] shadow-[0_8px_60px_rgba(0,0,0,0.35)] sm:p-8",
        className,
      )}
    >
      <div className="relative mb-7 flex items-start gap-4 border-b border-[color:var(--line-soft)] pb-7">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-[10px] bg-primary text-primary-foreground">
          <KeyRound className="size-5" strokeWidth={2} />
        </span>
        <div className="min-w-0 pt-0.5">
          {title && (
            <h1 className="text-2xl font-semibold tracking-tight text-[color:var(--ink)]">
              {title}
            </h1>
          )}
          {subtitle && (
            <p className="mt-1.5 text-sm leading-relaxed text-[color:var(--ink-2)]">{subtitle}</p>
          )}
        </div>
      </div>
      <div className="relative">{children}</div>
    </motion.div>
  );
}

function AuthBackground() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <Image
        src="/building.jpg"
        alt=""
        fill
        priority
        className="object-cover object-center scale-105"
        sizes="100vw"
      />
      <div className="absolute inset-0 bg-gradient-to-br from-[var(--brand-deep)]/88 via-[var(--brand-ink)]/72 to-[var(--brand-ink)]/45" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_90%_70%_at_70%_20%,color-mix(in_srgb,var(--brand-lift)_18%,transparent),transparent_55%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_20%_80%,color-mix(in_srgb,var(--brand)_20%,transparent),transparent_50%)]" />
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: `linear-gradient(rgba(255,255,255,0.5) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255,255,255,0.5) 1px, transparent 1px)`,
          backgroundSize: "64px 64px",
        }}
      />
    </div>
  );
}

function BrandPanel() {
  return (
    <aside className="relative hidden min-h-0 flex-1 flex-col justify-between overflow-hidden px-10 py-12 xl:px-14 xl:py-14 lg:flex lg:max-w-[52%]">
      <motion.div
        custom={0}
        initial="hidden"
        animate="visible"
        variants={fadeUp}
        className="flex items-center gap-4"
      >
        {/*
          DARIFY'S MARK, NOT A CLIENT'S (his section 9). The lockup already contains the wordmark, so
          the separate name and tagline that stood here are gone - and "Property Management" would be
          wrong under it in any case, Darify being one platform for three businesses.

          The white chip is not decoration: the mark is drawn in the brand green and #0B1420 ink, and
          the ink half would be invisible on this dark panel without it.
        */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/darify-horizontal.svg"
          alt="Darify"
          width={286}
          height={92}
          className="h-11 w-auto rounded-[10px] bg-white px-3.5 py-2.5 shadow-xl"
        />
      </motion.div>

      <div className="flex flex-1 flex-col justify-center py-10">
        <motion.div
          custom={0.08}
          initial="hidden"
          animate="visible"
          variants={fadeUp}
        >
          <span className="inline-flex items-center gap-2 rounded-full border border-[color:var(--brand-mint)]/30 bg-[var(--brand-mint)]/10 px-3.5 py-1.5 text-[11px] font-semibold text-[color:var(--ink-on-rail-strong)] backdrop-blur-sm">
            Enterprise property platform
          </span>
          <h2 className="mt-6 max-w-lg text-3xl font-semibold leading-[1.15] tracking-tight text-white xl:text-4xl">
            Manage your skyline with clarity and control
          </h2>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-[color:var(--ink-on-rail)]">
            From tenant onboarding to rent collection and maintenance — your entire
            portfolio in one secure, role-based dashboard.
          </p>
        </motion.div>

        <motion.ul
          custom={0.16}
          initial="hidden"
          animate="visible"
          variants={fadeUp}
          className="mt-8 grid gap-2.5 sm:grid-cols-2"
        >
          {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
            <li
              key={title}
              className="group flex gap-3 rounded-[10px] border border-white/10 bg-white/[0.06] p-3.5 backdrop-blur-md transition-all duration-300 hover:border-white/20 hover:bg-white/[0.1]"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-mint)] text-[color:var(--brand-mint-ink)]">
                <Icon className="size-4" strokeWidth={2} />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">{title}</p>
                <p className="text-xs leading-relaxed text-[color:var(--ink-on-rail)]">{description}</p>
              </div>
              <ArrowRight className="mt-1 size-3.5 shrink-0 text-white/20 transition-all group-hover:translate-x-0.5 group-hover:text-[color:var(--brand-mint)]" />
            </li>
          ))}
        </motion.ul>
      </div>

      <motion.div
        custom={0.24}
        initial="hidden"
        animate="visible"
        variants={fadeUp}
        className="space-y-5"
      >
        <div className="flex flex-wrap gap-6 border-t border-white/10 pt-6">
          {STATS.map(({ value, label }) => (
            <div key={label}>
              <p className="text-xl font-bold text-white">{value}</p>
              <p className="text-[11px] font-medium uppercase tracking-wider text-[color:var(--ink-on-rail)]">
                {label}
              </p>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-3.5 text-[color:var(--brand-mint)]" />
          <p className="text-[11px] text-[color:var(--ink-on-rail)]">
            © <ThisYear /> Darify
          </p>
        </div>
      </motion.div>
    </aside>
  );
}

/** The client Company's own mark: its logo when it has one that loads, and its name always. */
function ClientMark({ client }: { client: AuthShellClient }) {
  const [logoFailed, setLogoFailed] = useState(false);
  const logo = client.logo && !logoFailed ? client.logo : null;

  return (
    <div className="flex shrink-0 items-center justify-center border-b border-white/10 bg-black/10 px-4 py-5 backdrop-blur-md">
      <div className="flex min-w-0 max-w-full items-center gap-3 rounded-[10px] border border-white/15 bg-white/10 px-4 py-2.5 backdrop-blur-md">
        {logo ? (
          // The logo is the client's own upload, on a host next/image is not told about.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logo}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setLogoFailed(true)}
            className="h-9 w-auto max-w-[120px] shrink-0 object-contain"
          />
        ) : null}
        <p className="min-w-0 truncate text-sm font-semibold text-white">{client.name}</p>
      </div>
    </div>
  );
}

export function AuthShell({ children, className, client }: AuthShellProps) {
  const ours = client === undefined;

  /*
   * REDUCED MOTION IS HONOURED HERE, NOT IN A RENDER BRANCH (18 November 2026).
   *
   * Every `motion` element below used `initial={reduceMotion ? false : "hidden"}`, and
   * `useReducedMotion()` returns null during server rendering and the real preference after mount. So
   * for anyone whose operating system asks for less motion, the server sent opacity 0 with a
   * translate and the client hydrated expecting opacity 1 with none - a mismatch React cannot patch
   * up, and it said so in the console: "A tree hydrated but some attributes of the server rendered
   * HTML didn't match the client properties."
   *
   * It came in with the initial web baseline, not with today's work (`git log -S useReducedMotion`),
   * and surfaced only when somebody with that preference finally opened the page.
   *
   * `initial="hidden"` is now the same on both sides, and `MotionConfig reducedMotion="user"` carries
   * the intent that the branch was there for: framer-motion reads the preference inside the animation
   * layer, after mount, where there is no server to disagree with, and makes the transitions instant
   * instead of removing the markup that describes them. The accessibility behaviour is kept; the
   * divergence is not.
   *
   * AuthShell is shared by sign-in, the invitation page and the reservation link, so all three are
   * covered from here.
   */
  return (
    <MotionConfig reducedMotion="user">
    <div
      className={cn(
        "relative flex min-h-screen w-full overflow-hidden text-white",
        className,
      )}
    >
      <AuthBackground />

      <div className="relative flex min-h-screen w-full flex-col lg:flex-row">
        {ours ? <BrandPanel /> : null}

        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {ours ? (
            <div className="flex shrink-0 items-center justify-center border-b border-white/10 bg-black/10 px-4 py-5 backdrop-blur-md lg:hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/darify-horizontal.svg"
                alt="Darify"
                width={286}
                height={92}
                className="h-9 w-auto rounded-[10px] bg-white px-3 py-2 shadow-lg"
              />
            </div>
          ) : client ? (
            <ClientMark client={client} />
          ) : null}

          <div className="auth-no-scrollbar flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 py-8 sm:px-6 lg:px-10 xl:px-14">
            <div className="my-auto w-full max-w-[440px] space-y-5">
              {children}
              {ours ? (
                <p className="text-center text-[10px] text-[color:var(--ink-on-rail)] lg:hidden">
                  © <ThisYear /> Darify · Secure property platform
                </p>
              ) : null}
            </div>
          </div>
        </main>
      </div>
    </div>
    </MotionConfig>
  );
}
