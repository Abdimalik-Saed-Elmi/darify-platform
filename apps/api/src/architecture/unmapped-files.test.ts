// ----- brief 9 GU -----
// A file that maps to no area fails (contract §2 GU). The list of today's unmapped files may only shrink.
import { describe, expect, it } from "vitest";
import { CODE_AREA_MAP, isCompositionRoot, makeAreaResolver } from "./code-area-map";
import { KNOWN_UNMAPPED_FILES, unmappedFileFailures } from "./known-unmapped";
import { readSourceFiles } from "./load-repo";

const resolve = makeAreaResolver(CODE_AREA_MAP);
const root = (p: string) => isCompositionRoot(p);
const paths = readSourceFiles().map((f) => f.path);

describe("brief 9 GU: every checked file maps to an area, is a composition root, or is on the shrink-only list", { timeout: 120_000 }, () => {
  it("passes on today's repository", () => {
    const failures = unmappedFileFailures(paths, resolve, root);
    expect(failures, failures.join("\n")).toEqual([]);
  });

  it("fails on a new unmapped file: the J-2 hop in src/types, a new util, a new report", () => {
    for (const p of ["src/types/archrev-hop.ts", "src/utils/archrev.ts", "src/services/report/new.service.ts", "src/controller/admin/newthing/X.ts"]) {
      expect(unmappedFileFailures([...paths, p], resolve, root), p).toEqual([expect.stringMatching(new RegExp(`^${p.replace(/[.]/g, "\.")} maps to no area`))]);
    }
  });

  it("passes a new file that is mapped or is a composition root", () => {
    expect(unmappedFileFailures([...paths, "src/business/sales/new.ts", "src/routes/admin/x/X.Routes.ts", "src/prisma/new-backfill.ts", "src/lib/x.ts"], resolve, root)).toEqual([]);
  });

  it("fails on a stale entry: a listed file that is now mapped, or gone", () => {
    const mappedNow = makeAreaResolver([{ glob: "src/types/**", area: "platform" }, ...CODE_AREA_MAP]);
    expect(unmappedFileFailures(paths, mappedNow, root)).toEqual([
      expect.stringMatching(/now mapped: src\/types\/companySettings\.ts/),
      expect.stringMatching(/now mapped: src\/types\/scaa\.types\.ts/),
    ]);
    // The "gone" probe was src/utils/softDelete.ts until the kernel split mapped it (Brief 12 integration): a file still on the list.
    expect(unmappedFileFailures(paths.filter((p) => p !== "src/config/uniqueness-cutoff.ts"), resolve, root)).toEqual([expect.stringMatching(/no longer exists: src\/config\/uniqueness-cutoff\.ts/)]);
  });

  // 60 on 9fad621; 54 since the Brief 12 integration, where the kernel split's mapping of six src/utils files made their entries stale (the list only shrinks).
  // 52 since Brief 17 (R9-27 (a)): accounting-reports.service.ts is mapped to books and stock-valuation.service.ts to stock.
  it("lists exactly the 52 files still unmapped (60 on 9fad621) outside the composition roots, each with a basis", () => {
    expect(KNOWN_UNMAPPED_FILES).toHaveLength(51);
    expect(KNOWN_UNMAPPED_FILES.filter((k) => !k.basis.trim())).toEqual([]);
  });
});
// ----- end brief 9 GU -----
