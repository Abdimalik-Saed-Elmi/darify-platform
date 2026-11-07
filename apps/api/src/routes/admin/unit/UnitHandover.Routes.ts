import { Router } from "express";
import { getUnitHistory, makeUnitHandoverHandler } from "@/controller/admin/unit/UnitHandoverController";
import type { HandoverPorts } from "@/areas/core/unit-handover";
import { salesHandoverSource } from "@/areas/sales/unit-handover-source";
import { makePmHandover } from "@/areas/pm/unit-handover";
import { NO_MANDATE_YET } from "@/areas/pm/management-mandate.port";
import { readTenancyDisclosure } from "@/areas/pm/tenancy-encumbrance";
import { assocHandoverTarget } from "@/areas/assoc/unit-handover-target";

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
};

export const unitHandoverRoutes = Router({ mergeParams: true });
unitHandoverRoutes.post("/", makeUnitHandoverHandler(UNIT_HANDOVER_PORTS));

export const unitHistoryRoutes = Router({ mergeParams: true });
unitHistoryRoutes.get("/", getUnitHistory);
