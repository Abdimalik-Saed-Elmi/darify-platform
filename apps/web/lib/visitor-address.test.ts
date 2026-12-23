import { describe, expect, it } from "vitest";
import { visitorAddressHeader } from "./visitor-address";

describe("the visitor's address passed on at sign-in", () => {
  it("is the one the web server in front saw, not one the visitor wrote", () => {
    expect(visitorAddressHeader(new Headers({ "x-forwarded-for": "41.0.0.9" }))).toEqual({ "X-Visitor-Address": "41.0.0.9" });
    expect(visitorAddressHeader(new Headers({ "x-forwarded-for": "1.1.1.1, 41.0.0.9" }))).toEqual({ "X-Visitor-Address": "41.0.0.9" });
  });
  it("is left out when it is not known", () => {
    expect(visitorAddressHeader(new Headers())).toEqual({});
    expect(visitorAddressHeader(undefined)).toEqual({});
  });
});
