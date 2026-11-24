"use client";

import { forwardRef } from "react";
import {
  Banknote,
  CircleDollarSign,
  DollarSign,
  Euro,
  PoundSterling,
  type LucideProps,
} from "lucide-react";
import { useCompanyCurrency } from "@/hooks/useCompanyCurrency";

/**
 * Money glyph that follows the Company currency: $ for USD, € / £ for EUR / GBP,
 * a banknote for shilling currencies (KES, SOS) and anything else.
 * Drop-in for lucide's `DollarSign` (same props, usable as `icon={CurrencyIcon}`).
 */
export const CurrencyIcon = forwardRef<SVGSVGElement, Omit<LucideProps, "ref">>(
  function CurrencyIcon(props, ref) {
    const code = useCompanyCurrency();
    const Icon =
      code === "USD" ? DollarSign : code === "EUR" ? Euro : code === "GBP" ? PoundSterling : Banknote;
    return <Icon ref={ref} {...props} />;
  },
);

/** Circled variant (lucide `CircleDollarSign` for USD, banknote otherwise). */
export const CircleCurrencyIcon = forwardRef<SVGSVGElement, Omit<LucideProps, "ref">>(
  function CircleCurrencyIcon(props, ref) {
    const code = useCompanyCurrency();
    const Icon = code === "USD" ? CircleDollarSign : Banknote;
    return <Icon ref={ref} {...props} />;
  },
);
