import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import { countChangeNote, documentCountNote } from "../../scripts/golden-master/compare";

/** The compare tool explains, but never decides: a document-count NOTE is text only. */

describe("golden-master compare: document-count NOTE", () => {
  it("names each collection whose count changed, with both counts", () => {
    expect(countChangeNote({ Invoice: 41, Unit: 42 }, { Invoice: 42, Unit: 42 })).toBe(
      "NOTE: document count changed: Invoice 41 -> 42; R1 id labels are creation ordinals, so every later id label shifts and the diff will look much larger than the change",
    );
    expect(countChangeNote({ Invoice: 41 }, { FinancialPayment: 3, Invoice: 40 })).toContain("FinancialPayment 0 -> 3, Invoice 41 -> 40");
  });

  it("says nothing when every count is the same", () => {
    expect(countChangeNote({ Invoice: 41 }, { Invoice: 41 })).toBeNull();
  });

  it("reads the counts from each run's manifest.json", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "gm-compare-"));
    const write = (side: string, counts: Record<string, number>) => {
      fs.mkdirSync(path.join(root, side));
      fs.writeFileSync(path.join(root, side, "manifest.json"), JSON.stringify({ documentCounts: counts }));
    };
    write("a", { Invoice: 41 });
    write("b", { Invoice: 42 });
    expect(documentCountNote(path.join(root, "a"), path.join(root, "b"))).toContain("Invoice 41 -> 42");
    fs.rmSync(root, { recursive: true, force: true });
  });
});
