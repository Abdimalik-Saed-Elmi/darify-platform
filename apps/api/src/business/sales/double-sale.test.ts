import { vi } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";

/**
 * Brief 8 H: the double-sale and title-chain cases on the in-memory FakePrisma (with the schema,
 * so @@unique and defaults hold). The global client, which holds are written through when the
 * caller passes a transaction, is the same fake.
 */
const h = vi.hoisted(() => ({ db: null as unknown as FakePrisma }));
vi.mock("@/lib/prisma", () => ({ default: new Proxy({}, { get: (_t, p) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[p] }) }));

import { defineDoubleSaleSuite } from "@/test-support/double-sale-suite";

h.db = new FakePrisma({ schema: true });
defineDoubleSaleSuite(
  "FakePrisma",
  () => h.db.asGlobalClient as never,
  async () => {
    h.db = new FakePrisma({ schema: true });
  },
);
