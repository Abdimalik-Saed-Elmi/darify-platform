import fs from "fs";
import os from "os";
import path from "path";
import { Decimal128, Double, Int32, Long } from "mongodb";
import { describe, expect, it } from "vitest";
import { environment } from "./load/prepare";
import { FILE, migrationsHash } from "./verify/guards";
import { shape } from "./verify/models";
import { cellDiffers, differs, numbersInside } from "./verify/numbers";
import { localTarget } from "./verify/postgres";
import { plain } from "./verify/totals";
import { verdictOf, type Item } from "./verify/verify";

type Kind = "float" | "whole";

describe("one number of the source beside one of PostgreSQL", () => {
  const same: [string, Kind, unknown, string | null, (string | null)?][] = [
    ["a double", "float", new Double(0.1), "0.1"],
    ["a whole number", "float", new Int32(5), "5"],
    ["a long", "float", Long.fromNumber(2 ** 40), "1099511627776"],
    ["a long in a whole column", "whole", Long.fromNumber(7), "7"],
    ["a double in a whole column", "whole", new Double(7), "7"],
    ["-0 in a double column", "float", new Double(-0), "-0"],
    ["-0 in a whole column, which has none", "whole", new Double(-0), "0"],
    ["nothing, and nothing", "float", null, null],
    ["no field, and nothing", "float", undefined, null],
    ["no field, and the standard value", "float", undefined, "0", "0"],
  ];
  it.each(same)("is the same: %s", (_what, kind, source, target, standard) =>
    expect(differs(kind, source, target, standard)).toBeUndefined(),
  );

  const LONG = "9007199254740993";
  const infinite = "the source holds a number that is not finite";
  const other: [string, Kind, unknown, string | null, string, (string | null)?][] = [
    ["the last digit", "float", new Double(0.1 + 0.2), "0.3", "another number"],
    ["-0 and 0", "float", new Double(-0), "0", "another number"],
    ["nothing and 0", "float", null, "0", "empty in the source"],
    ["0 and nothing", "float", new Int32(0), null, "empty in PostgreSQL"],
    ["the standard value is not there", "float", null, null, "empty", "0"],
    ["another than the standard value", "float", null, "1", "not the standard value", "0"],
    ["NaN", "float", new Double(NaN), "NaN", infinite],
    ["infinity", "float", new Double(Infinity), "Infinity", infinite],
    ["text", "float", "12", "12", "the source holds not a number"],
    ["a decimal", "float", Decimal128.fromString("12"), "12", "the source holds a decimal"],
    [
      "a long too long for a double",
      "float",
      Long.fromString(LONG),
      "9007199254740992",
      "another number",
    ],
  ];
  it.each(other)("is not the same: %s", (_what, kind, source, target, why, standard) =>
    expect(differs(kind, source, target, standard)).toBe(why),
  );

  it("finds a number that changed or moved inside JSON, and ignores new ids and -0", () => {
    const stored = { b: [new Double(1.5), { note: "2" }], a: new Int32(0), c: new Double(-0) };
    expect(numbersInside(stored)).toBe(numbersInside({ a: 0, b: [1.5, { note: "x" }], c: 0 }));
    for (const changed of [
      { a: 0, b: [1.51], c: 0 },
      { a: 1.5, b: [0], c: 0 },
      { a: 0, b: [1.5] },
    ])
      expect(numbersInside(stored)).not.toBe(numbersInside(changed));
    const [before, after] = ["a".repeat(24), `c${"z".repeat(24)}`];
    expect(numbersInside({ [before]: 1 })).toBe(numbersInside({ [after]: 1 }));
    const column = { field: "x", column: "x", kind: "inside" } as const;
    expect(cellDiffers(column, null, [])).toBeUndefined();
    expect(cellDiffers(column, [Decimal128.fromString("1")], [1])).toBe("other numbers inside");
  });

  it("writes a large sum of MongoDB as PostgreSQL does", () => {
    const written = ["1.2E+20", "-3E+2", "-0", "0E+3", "17", "NaN"].map((text) =>
      plain(Decimal128.fromString(text)),
    );
    expect(written).toEqual(["120000000000000000000", "-300", "0", "0", "17", "NaN"]);
  });
});

describe("the verification", () => {
  it("answers go only when every check passed", () => {
    const of = (...answers: Item["answer"][]) =>
      verdictOf({
        items: answers.map((answer) => ({ name: "", answer, facts: [], wrong: [], seconds: 0 })),
        models: [],
        seconds: 0,
      });
    expect(of("pass", "pass")).toEqual(["GO", 0]);
    expect(of("pass", "could not answer")).toEqual(["COULD NOT ANSWER", 2]);
    expect(of("could not answer", "stop")).toEqual(["STOP", 1]);
    expect(of()).toEqual(["COULD NOT ANSWER", 2]);
  });

  it("compares 133 currency columns, and has a company for all but the plans and codes", () => {
    const models = [...shape().models.values()].filter((m) => m.currency.length);
    expect(models.reduce((sum, m) => sum + m.currency.length, 0)).toBe(133);
    const without = models.filter((m) => !m.company).map((m) => m.model);
    expect(without.sort()).toEqual(["PromoCode", "SubscriptionPlan", "SubscriptionPlanVersion"]);
  });

  it("describes the newest migration in guards.json", () => {
    // verify.postgres.test.ts renews it, and says how.
    expect(JSON.parse(fs.readFileSync(FILE, "utf8")).migrations).toBe(migrationsHash());
  });

  it("takes a PostgreSQL address of this computer only, without its options", () => {
    const given = "postgresql://u:p@localhost:5432/a";
    expect(localTarget(`${given}?host=far&schema=b`, "a")).toBe(given);
    for (const url of ["postgresql://db.example.test/a", "postgresql://127.0.0.1.example.test/a"])
      expect(() => localTarget(url, "a")).toThrow("on this computer");
    expect(() => localTarget("postgresql://localhost/a", "b")).toThrow("--target");
  });
});

it("hides every name of a local .env file from the prepare scripts", () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "import-env-"));
  const file = path.join(folder, ".env");
  const names = ["JWT_SECRET_KEY", "PLANTED", "DATABASE_URL"];
  fs.writeFileSync(file, names.map((name) => `${name}=from-the-file\n`).join(""));
  try {
    const env = environment({ uri: "the copy" }, "folder", file);
    expect(names.map((name) => env[name])).toEqual(["", "", "the copy"]);
  } finally {
    fs.rmSync(folder, { recursive: true });
  }
});
