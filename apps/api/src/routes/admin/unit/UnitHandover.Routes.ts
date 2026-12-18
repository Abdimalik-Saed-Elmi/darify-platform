import { Router } from "express";
import { getUnitHistory } from "@/controller/admin/unit/UnitHandoverController";
import type { HandoverPorts } from "@/areas/core/unit-handover";
import { salesHandoverSource } from "@/areas/sales/unit-handover-source";
import { makePmHandover } from "@/areas/pm/unit-handover";
import { NO_MANDATE_YET } from "@/areas/pm/management-mandate.port";
import { readTenancyDisclosure } from "@/areas/pm/tenancy-encumbrance";
import { assocHandoverTarget } from "@/areas/assoc/unit-handover-target";
import { readCompanyTimeZone } from "@/areas/platform/company-time-zone";
// ----- brief 9 SW -----
import { requireModulesFrom, type SwitchedModule } from "@/middlewares/module-switch";
// ----- end brief 9 SW -----

/**
 * Composition root for the unit handover (brief 8 section I; ADR-041(c)). The three Modules never
 * read each other; this file is where they meet, as CODE_UNCHECKED_GLOBS ("src/routes/**") allows.
 * It wires each Module's port into the core handover and holds no logic of its own.
 *
 * Step 8 replaces NO_MANDATE_YET with the Management Mandate.
 */
const pm = makePmHandover(NO_MANDATE_YET);

export const UNIT_HANDOVER_PORTS: HandoverPorts = {
  source: salesHandoverSource,
  targets: { pm: pm.target, assoc: assocHandoverTarget },
  listeners: [pm.listener],
  // Brief 9 B1 (R6-LR-I-1): pm's tenancy disclosure, passed through as a plain value.
  tenancyDisclosure: readTenancyDisclosure,
  // Brief 14 G8 (R9-32c): platform's reader of the Company's zone, for the business-day check.
  companyTimeZone: readCompanyTimeZone,
};

// ----- brief 9 SW -----
// The handover is gated on its SOURCE and TARGET Modules (contract §4): the source is always sales
// (salesHandoverSource), and the target is the body's `to`. pm is not switched (ADR-027), so a
// handover to pm requires sales only. Each must pass layers 0 to 3 for a write; the first refusal
// answers, with its own code. An unknown `to` requires sales only, and the handler's validation then
// answers 400 as before.
export function handoverModules(body: unknown): SwitchedModule[] {
  const to = (body as { to?: unknown } | null | undefined)?.to;
  return to === "assoc" ? ["sales", "assoc"] : ["sales"];
}
// ----- end brief 9 SW -----

/** #207: the handover's Module switch, as this file's router ran it in front of the handler; the NestJS binder
 * (src/routes/nest/binders/ownership.ts) puts it in front of the controller. */
export const unitHandoverSwitch = () => requireModulesFrom((req) => handoverModules(req.body));

// #207 (P3 M05): POST /units/:unitId/handover is served by NestJS (src/areas/core/ownership-writes, through
// src/routes/nest/binders/ownership.ts, behind the same Module switch: requireModulesFrom(handoverModules)). The ports and
// the Module rule stay here, read by the binder and the golden master.

export const unitHistoryRoutes = Router({ mergeParams: true });
unitHistoryRoutes.get("/", getUnitHistory);
