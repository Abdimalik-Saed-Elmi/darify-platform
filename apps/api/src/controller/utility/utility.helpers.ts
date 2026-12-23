import { randomInt } from "crypto";
import { Response } from "express";
import { UtilityType } from "@prisma/client";
import { requestedProvider } from "@/business/utility/portal-settings/domain/portal-settings";
import prisma from "@/lib/prisma";
import type { AuthRequest } from "@/middlewares/auth";
import { findUtilityContext, type UtilityContext } from "@/services/utility/utility-context.service";

export const DEFAULT_UNIT_LABEL: Record<UtilityType, string> = {
  ELECTRICITY: "KW",
  WATER: "m³",
  WASTE: "fee",
};

export const METERED_UTILITY_TYPES: UtilityType[] = [
  UtilityType.ELECTRICITY,
  UtilityType.WATER,
];

export function isMeteredUtility(type: UtilityType): boolean {
  return type === UtilityType.ELECTRICITY || type === UtilityType.WATER;
}

export function isWasteUtility(type: UtilityType): boolean {
  return type === UtilityType.WASTE;
}

export type { UtilityContext };

/** The provider the request is for (findUtilityContext), or null with the 403 already answered. */
export async function resolveUtilityContext(
  req: AuthRequest,
  res: Response,
): Promise<UtilityContext | null> {
  const found = await findUtilityContext(req.user!.id, requestedProvider(req.headers, req.query));
  if (found.ok) return found.ctx;
  res.status(403).json({
    success: false,
    error: found.error,
  });
  return null;
}

export async function generateBillNumber(utilityCompanyId: string): Promise<string> {
  const year = String(new Date().getFullYear()).slice(-2);
  const maxAttempts = 20;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const digits = String(randomInt(0, 10000)).padStart(4, "0");
    const billNumber = `Bill-${year}-${digits}`;

    const existing = await prisma.utilityBill.findFirst({
      where: { utilityCompanyId, billNumber },
      select: { id: true },
    });
    if (!existing) {
      return billNumber;
    }
  }

  throw new Error("Unable to generate a unique bill number");
}
