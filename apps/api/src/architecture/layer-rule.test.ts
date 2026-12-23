import { describe, expect, it } from "vitest";
import { readSourceFiles } from "./load-repo";
import { layerRuleFailures } from "./layer-rule";
import type { SourceFile } from "./code-check";

/**
 * Issue #103 / ADR-057: the dependency rule holds in every layered module on disk, and each part of it
 * reddens on a plant - a copy of the real files with one bad import added - so a pass is not blindness.
 */
const FAC = "src/business/core/facility";

const plant = (files: readonly SourceFile[], path: string, line: string): SourceFile[] => {
  const hit = files.find((f) => f.path === path);
  if (!hit) throw new Error(`plant target missing: ${path}`);
  return files.map((f) => (f.path === path ? { path, text: `${line}\n${f.text}` } : f));
};

describe("ADR-057 dependency rule in layered NestJS modules", () => {
  const files = readSourceFiles();

  it("the facility module is layered and on disk (so the rule has something to judge)", () => {
    for (const layer of ["domain", "application", "presentation", "infrastructure"]) {
      expect(files.some((f) => f.path.startsWith(`${FAC}/${layer}/`)), layer).toBe(true);
    }
  });

  it("holds on the real files", () => {
    expect(layerRuleFailures(files)).toEqual([]);
  });

  it.each([
    ["domain imports NestJS", `${FAC}/domain/facility.ts`, `import { Injectable } from "@nestjs/common";`, /domain layer imports nothing/],
    ["domain imports Express", `${FAC}/domain/facility.ts`, `import type { Request } from "express";`, /domain layer imports nothing/],
    ["domain imports http", `${FAC}/domain/facility.ts`, `import http from "http";`, /domain layer imports nothing/],
    ["application imports Prisma", `${FAC}/application/create-facility.ts`, `import prisma from "@/lib/prisma";`, /application layer imports only/],
    ["application imports infrastructure", `${FAC}/application/create-facility.ts`, `import { PrismaFacilityRepository } from "../infrastructure/prisma-facility.repository";`, /application layer imports only/],
    ["presentation imports infrastructure", `${FAC}/presentation/facility.controller.ts`, `import { PrismaFacilityRepository } from "../infrastructure/prisma-facility.repository";`, /presentation never imports infrastructure/],
    ["presentation imports @prisma/client", `${FAC}/presentation/facility.controller.ts`, `import { PrismaClient } from "@prisma/client";`, /presentation never imports Prisma/],
    ["presentation reaches the Prisma client through a util", `${FAC}/presentation/facility.controller.ts`, `import { createAuditLog } from "@/lib/audit-log-writer";`, /reaches src\/lib\/prisma\.ts/],
  ])("a plant reddens it: %s", (_name, path, line, message) => {
    const failures = layerRuleFailures(plant(files, path, line));
    expect(failures.some((f) => message.test(f)), failures.join("\n")).toBe(true);
  });
});
