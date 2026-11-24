"use client";

import { createContext } from "react";
import { DEFAULT_CURRENCY } from "@/lib/money";

/** Active Company currency code; provided by CompanyCurrencyProvider. */
export const CompanyCurrencyContext = createContext<string>(DEFAULT_CURRENCY);
