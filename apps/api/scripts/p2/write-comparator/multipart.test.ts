/*
 * Issue #141: a scenario request may carry a MULTIPART body (text fields and small committed fixture files), so
 * the building picture uploads (B2/B3, #107) can be compared. These prove the pure half (multipart.ts) both ways:
 * what a declaration must be, the encoding itself, the boundary both arms share, and the one-byte plant. The
 * impure half - reading the fixture files and sending the bytes to each arm - is proved live by the upload
 * runs and the upload-byte-flipped plant (scripts/p2/write-comparator/evidence-141/).
 */
import { describe, expect, it } from "vitest";
import { boundaryFor, encodeMultipart, flipLastByteOfFirstFile, multipartContentType, multipartProblems, type ResolvedPart } from "./multipart";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02]);
const parts: ResolvedPart[] = [
  { name: "caption", value: Buffer.from("Front, from the road", "utf8") },
  { name: "image", value: png, filename: "cover.png", contentType: "image/png" },
];

describe("multipartProblems", () => {
  it("accepts text fields and fixture files, in the order written", () => {
    expect(multipartProblems([{ name: "caption", value: "x" }, { name: "image", file: "building-cover.png", contentType: "image/png" }])).toEqual([]);
    expect(multipartProblems([{ name: "image", file: "a.png", filename: "Cover photo.png", contentType: "image/png" }])).toEqual([]);
  });
  it("refuses anything but a non-empty array of parts", () => {
    expect(multipartProblems(undefined)).toEqual(["multipart is not a non-empty array of parts"]);
    expect(multipartProblems([])).toEqual(["multipart is not a non-empty array of parts"]);
    expect(multipartProblems({ name: "x", value: "y" })).toEqual(["multipart is not a non-empty array of parts"]);
  });
  it("names a part that is neither exactly a text field nor exactly a file", () => {
    expect(multipartProblems([{ name: "x" }])).toEqual(["multipart[0] declares neither value nor file"]);
    expect(multipartProblems([{ name: "x", value: "y", file: "a.png", contentType: "image/png" }])).toEqual(["multipart[0] declares both value and file"]);
    expect(multipartProblems([{ name: "x", value: 3 }])).toEqual(["multipart[0].value is not a string"]);
    expect(multipartProblems([{ name: "x", value: "y", contentType: "text/plain" }])).toEqual(["multipart[0] is a text field and declares contentType or filename"]);
  });
  it("names a part name or file name that could break the encoding", () => {
    expect(multipartProblems([{ name: "", value: "y" }])).toEqual(["multipart[0].name is not a non-empty string without quotes or line breaks"]);
    expect(multipartProblems([{ name: 'a"b', value: "y" }])).toEqual(["multipart[0].name is not a non-empty string without quotes or line breaks"]);
    expect(multipartProblems([{ name: "img", file: "a.png", filename: "a\r\nb.png", contentType: "image/png" }])).toEqual([
      "multipart[0].filename is not a non-empty string without quotes or line breaks",
    ]);
  });
  it("refuses a file that is not a bare name inside the fixtures directory", () => {
    for (const file of ["../run.ts", "sub/a.png", "C:\\x.png", ".hidden", ""]) {
      expect(multipartProblems([{ name: "img", file, contentType: "image/png" }])).toEqual([`multipart[0].file ${JSON.stringify(file)} is not a bare file name in the fixtures directory`]);
    }
  });
  it("requires a file part's content type, and a plain type/subtype", () => {
    expect(multipartProblems([{ name: "img", file: "a.png" }])).toEqual(["multipart[0].contentType is not a type/subtype"]);
    expect(multipartProblems([{ name: "img", file: "a.png", contentType: "image/png\r\nX-Evil: 1" }])).toEqual(["multipart[0].contentType is not a type/subtype"]);
  });
});

describe("encodeMultipart", () => {
  it("writes RFC 7578 form-data: each part in order, CRLF line ends, the closing delimiter", () => {
    const body = encodeMultipart(parts, "BOUND");
    const expected = Buffer.concat([
      Buffer.from('--BOUND\r\nContent-Disposition: form-data; name="caption"\r\n\r\nFront, from the road\r\n', "utf8"),
      Buffer.from('--BOUND\r\nContent-Disposition: form-data; name="image"; filename="cover.png"\r\nContent-Type: image/png\r\n\r\n', "utf8"),
      png,
      Buffer.from("\r\n--BOUND--\r\n", "utf8"),
    ]);
    expect(body.equals(expected)).toBe(true);
  });
  it("is byte-identical for the same parts and boundary (what each arm is sent)", () => {
    expect(encodeMultipart(parts, "B1").equals(encodeMultipart(parts, "B1"))).toBe(true);
  });
  it("refuses a boundary that occurs inside a part, which would cut the part short", () => {
    expect(() => encodeMultipart([{ name: "x", value: Buffer.from("a--BOUNDb") }], "BOUND")).toThrow(/boundary BOUND occurs inside part x/);
  });
});

describe("boundaryFor", () => {
  it("is derived from the parts, so it is the same on both arms and on every run", () => {
    expect(boundaryFor(parts)).toBe(boundaryFor(parts.map((p) => ({ ...p, value: Buffer.from(p.value) }))));
    expect(boundaryFor(parts)).toMatch(/^----p2-write-comparator-[0-9a-f]{32}$/);
  });
  it("differs when a part differs", () => {
    expect(boundaryFor(parts)).not.toBe(boundaryFor([parts[0]]));
  });
  it("is the content type's boundary", () => {
    expect(multipartContentType("B1")).toBe("multipart/form-data; boundary=B1");
  });
});

describe("flipLastByteOfFirstFile (the upload-byte-flipped plant)", () => {
  it("changes exactly one byte of the first file part and nothing else", () => {
    const planted = flipLastByteOfFirstFile(parts);
    expect(planted).not.toBeNull();
    const p = planted!;
    expect(p[0].value.equals(parts[0].value)).toBe(true);
    expect(p[1].value.length).toBe(png.length);
    const changed = [...p[1].value].map((b, i) => (b !== png[i] ? i : -1)).filter((i) => i >= 0);
    expect(changed).toEqual([png.length - 1]);
    // the scenario's own parts are untouched (the MongoDB arm is sent them)
    expect(parts[1].value.equals(png)).toBe(true);
  });
  it("answers null when there is no file part (the plant cannot land)", () => {
    expect(flipLastByteOfFirstFile([parts[0]])).toBeNull();
  });
});
