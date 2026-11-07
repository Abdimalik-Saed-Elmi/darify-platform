import { describe, expect, it } from "vitest";
import {
  addressKey,
  datesClose,
  dealStanding,
  describePlot,
  distanceMetres,
  identityKeys,
  matchDescription,
  matchLocation,
  normaliseIdentityNumber,
  normaliseIdKey,
  MATCH_THRESHOLDS,
} from "./title-match-rules";

const P = { latitude: 2.0469, longitude: 45.3182 };
const north = (m: number) => ({ latitude: P.latitude + m / 111_320, longitude: P.longitude });

describe("coordinates", () => {
  it("measures metres on the ground", () => {
    expect(distanceMetres(P, north(3))).toBeCloseTo(3, 1);
    expect(distanceMetres(P, north(500))).toBeCloseTo(500, -1);
  });
  it("matches 3 m and 14 m; not 16 m or 500 m (radius 15 m with no accuracy recorded)", () => {
    expect(matchLocation(P, north(3))).toMatchObject({ radiusM: 15, identical: false });
    expect(matchLocation(P, P)).toMatchObject({ identical: true, distanceM: 0 });
    expect(matchLocation(P, north(14))).not.toBeNull();
    expect(matchLocation(P, north(16))).toBeNull();
    expect(matchLocation(P, north(500))).toBeNull();
  });
  it("widens to the sum of recorded accuracies, capped at 50 m", () => {
    expect(matchLocation({ ...P, accuracyM: 20 }, { ...north(35), accuracyM: 20 })).toMatchObject({ radiusM: 40 });
    expect(matchLocation({ ...P, accuracyM: 500 }, { ...north(60), accuracyM: 500 })).toBeNull();
    expect(matchLocation({ ...P, accuracyM: 500 }, { ...north(49), accuracyM: 500 })).toMatchObject({ radiusM: MATCH_THRESHOLDS.maxLocationRadiusM });
  });
  it("cannot match without valid coordinates on both sides", () => {
    expect(matchLocation(P, null)).toBeNull();
    expect(matchLocation({ latitude: 91, longitude: 0 }, P)).toBeNull();
  });
});

describe("plot descriptions", () => {
  const d = describePlot;
  it("normalises plot and parcel numbers", () => {
    expect(normaliseIdKey("Plot No. 012")).toBe("12");
    expect(normaliseIdKey("BN/0457-K")).toBe(normaliseIdKey("bn 457 k"));
  });
  it("matches the same plot described two ways, in either direction", () => {
    const a = d({ plotNumber: "Plot No. 012", description: "Plot 12, Block C, Hodan district", address: { locality: "Hodan", city: "Mogadishu" } });
    const b = d({ description: "Hodan - block 'C', plot no. 12" });
    expect(matchDescription(a, b)).toMatchObject({ reason: "SAME_DESCRIPTION" });
    expect(matchDescription(b, a)).toMatchObject({ reason: "SAME_DESCRIPTION" });
  });
  it("matches Somali and English wording of one plot", () => {
    const a = d({ description: "Degmada Wadajir, Xaafadda Dayax, dhul lambar 34" });
    const b = d({ description: "plot 34, Dayax area, Wadajir district" });
    expect(matchDescription(a, b)).toMatchObject({ reason: "SAME_DESCRIPTION" });
  });
  it("does not match plot 12 in Hodan with plot 12 in Wadajir (same city), nor plot 12 with plot 13", () => {
    const hodan = d({ plotNumber: "12", description: "Plot 12, Hodan", address: { locality: "Hodan", city: "Mogadishu" } });
    const wadajir = d({ plotNumber: "12", description: "Plot 12, Wadajir", address: { locality: "Wadajir", city: "Mogadishu" } });
    expect(matchDescription(hodan, wadajir)).toBeNull();
    expect(matchDescription(d({ description: "Plot 12 Hodan" }), d({ description: "Plot 13 Hodan" }))).toBeNull();
  });
  it("matches one plot number when one side names no locality (err toward refusing)", () => {
    expect(matchDescription(d({ plotNumber: "12", address: { locality: "Hodan" } }), d({ plotNumber: "012" }))).toMatchObject({ reason: "SAME_PLOT_NUMBER" });
  });
  it("normalises an Address for comparison; one with no line or street gives no key", () => {
    expect(addressKey({ line: "Maka Al Mukarama Rd, 14", locality: "Hodan" })).toBe(addressKey({ line: "maka al-mukarama road 014", locality: "HODAN" }));
    expect(addressKey({ locality: "Hodan" })).toBe("");
  });
});

describe("identity numbers", () => {
  it("normalises spacing, case and punctuation; ignores placeholders and short values", () => {
    expect(normaliseIdentityNumber("so-0012 3456")).toBe("SO00123456");
    expect(normaliseIdentityNumber("N/A")).toBe("");
    expect(normaliseIdentityNumber("0000")).toBe("");
    expect(normaliseIdentityNumber("123")).toBe("");
    expect(identityKeys({ nationalId: "SO 1", passportNumber: "p-7654321" })).toEqual(["P7654321"]);
  });
});

describe("dates", () => {
  const day = (s: string) => new Date(`${s}T00:00:00Z`);
  it("is close within 30 days, widened by year precision; unknown is never close", () => {
    expect(datesClose({ date: day("2019-01-01"), precision: "DAY" }, { date: day("2019-01-13"), precision: "DAY" })).toMatchObject({ close: true, days: 12 });
    expect(datesClose({ date: day("2019-01-01"), precision: "DAY" }, { date: day("2019-03-01"), precision: "DAY" }).close).toBe(false);
    expect(datesClose({ date: day("2019-01-01"), precision: "YEAR" }, { date: day("2019-09-01"), precision: "DAY" })).toMatchObject({ close: true, windowDays: 396 });
    expect(datesClose({ date: null, precision: "DAY" }, { date: day("2019-01-01"), precision: "DAY" })).toMatchObject({ close: false, days: null });
  });
});

describe("deal standing", () => {
  it("treats an unknown state as live", () => {
    expect(dealStanding("WITHDRAWN")).toBe("DEAD");
    expect(dealStanding("closed")).toBe("CLOSED");
    expect(dealStanding("RESERVATION")).toBe("LIVE");
    expect(dealStanding("SOMETHING_NEW")).toBe("LIVE");
    expect(dealStanding(null)).toBe("LIVE");
  });
});
