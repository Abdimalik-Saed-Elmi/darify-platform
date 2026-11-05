"use client";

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
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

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

type AuthShellProps = {
  children: React.ReactNode;
  className?: string;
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
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      initial={reduceMotion ? false : "hidden"}
      animate="visible"
      variants={slideIn}
      className={cn(
        "relative w-full overflow-hidden rounded-3xl border border-white/20 bg-white/[0.08] p-6 shadow-[0_8px_60px_rgba(0,0,0,0.35)] backdrop-blur-2xl sm:p-8",
        "before:pointer-events-none before:absolute before:inset-0 before:rounded-3xl before:bg-gradient-to-br before:from-white/15 before:via-white/[0.04] before:to-transparent",
        "after:pointer-events-none after:absolute after:inset-x-8 after:top-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-white/40 after:to-transparent",
        className,
      )}
    >
      <div className="relative mb-7 flex items-start gap-4 border-b border-white/10 pb-7">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-400 to-orange-600 text-white shadow-lg shadow-orange-500/30 ring-1 ring-white/20">
          <KeyRound className="size-5" strokeWidth={2} />
        </span>
        <div className="min-w-0 pt-0.5">
          {title && (
            <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-[1.65rem]">
              {title}
            </h1>
          )}
          {subtitle && (
            <p className="mt-1.5 text-sm leading-relaxed text-white/60">{subtitle}</p>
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
      <div className="absolute inset-0 bg-gradient-to-br from-[#002888]/88 via-[#0f2847]/72 to-[#0f2847]/45" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_90%_70%_at_70%_20%,rgba(0,120,240,0.18),transparent_55%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_20%_80%,rgba(0,40,136,0.2),transparent_50%)]" />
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
  const reduceMotion = useReducedMotion();

  return (
    <aside className="relative hidden min-h-0 flex-1 flex-col justify-between overflow-hidden px-10 py-12 xl:px-14 xl:py-14 lg:flex lg:max-w-[52%]">
      <motion.div
        custom={0}
        initial={reduceMotion ? false : "hidden"}
        animate="visible"
        variants={fadeUp}
        className="flex items-center gap-4"
      >
        <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/20 bg-white/10 p-2 shadow-xl backdrop-blur-md">
          <Image
            src="/sky-logo.png"
            alt="SkyProperty"
            width={48}
            height={48}
            className="h-full w-full object-contain"
            priority
          />
        </div>
        <div>
          <p className="text-lg font-bold tracking-tight text-white">SkyProperty</p>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/45">
            Property Management
          </p>
        </div>
      </motion.div>

      <div className="flex flex-1 flex-col justify-center py-10">
        <motion.div
          custom={0.08}
          initial={reduceMotion ? false : "hidden"}
          animate="visible"
          variants={fadeUp}
        >
          <span className="inline-flex items-center gap-2 rounded-full border border-orange-400/30 bg-orange-500/10 px-3.5 py-1.5 text-[11px] font-semibold text-orange-200 backdrop-blur-sm">
            Enterprise property platform
          </span>
          <h2 className="mt-6 max-w-lg text-3xl font-semibold leading-[1.15] tracking-tight text-white xl:text-4xl">
            Manage your skyline with clarity and control
          </h2>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-white/55">
            From tenant onboarding to rent collection and maintenance — your entire
            portfolio in one secure, role-based dashboard.
          </p>
        </motion.div>

        <motion.ul
          custom={0.16}
          initial={reduceMotion ? false : "hidden"}
          animate="visible"
          variants={fadeUp}
          className="mt-8 grid gap-2.5 sm:grid-cols-2"
        >
          {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
            <li
              key={title}
              className="group flex gap-3 rounded-2xl border border-white/10 bg-white/[0.06] p-3.5 backdrop-blur-md transition-all duration-300 hover:border-white/20 hover:bg-white/[0.1]"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-400 to-orange-600 text-white shadow-md shadow-orange-500/25">
                <Icon className="size-4" strokeWidth={2} />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">{title}</p>
                <p className="text-xs leading-relaxed text-white/45">{description}</p>
              </div>
              <ArrowRight className="mt-1 size-3.5 shrink-0 text-white/20 transition-all group-hover:translate-x-0.5 group-hover:text-orange-400" />
            </li>
          ))}
        </motion.ul>
      </div>

      <motion.div
        custom={0.24}
        initial={reduceMotion ? false : "hidden"}
        animate="visible"
        variants={fadeUp}
        className="space-y-5"
      >
        <div className="flex flex-wrap gap-6 border-t border-white/10 pt-6">
          {STATS.map(({ value, label }) => (
            <div key={label}>
              <p className="text-xl font-bold text-orange-400">{value}</p>
              <p className="text-[11px] font-medium uppercase tracking-wider text-white/40">
                {label}
              </p>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-3.5 text-orange-400" />
          <p className="text-[11px] text-white/35">
            © {new Date().getFullYear()} SkyProperty · Sky Nova Tech
          </p>
        </div>
      </motion.div>
    </aside>
  );
}

export function AuthShell({ children, className }: AuthShellProps) {
  return (
    <div
      className={cn(
        "relative flex min-h-screen w-full overflow-hidden text-white",
        className,
      )}
    >
      <AuthBackground />

      <div className="relative flex min-h-screen w-full flex-col lg:flex-row">
        <BrandPanel />

        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-center border-b border-white/10 bg-black/10 px-4 py-5 backdrop-blur-md lg:hidden">
            <div className="flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-2.5 backdrop-blur-md">
              <Image
                src="/logo.png"
                alt="SkyProperty"
                width={120}
                height={40}
                className="h-9 w-auto object-contain"
                priority
              />
            </div>
          </div>

          <div className="auth-no-scrollbar flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4 py-8 sm:px-6 lg:px-10 xl:px-14">
            <div className="my-auto w-full max-w-[440px] space-y-5">
              {children}
              <p className="text-center text-[10px] text-white/30 lg:hidden">
                © {new Date().getFullYear()} SkyProperty · Secure property portal
              </p>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
