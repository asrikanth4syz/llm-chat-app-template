// Unit test for the Multi-Site R1 master kill switch. It defaults ON (the ring shipped
// live), so only an explicit "0" disables it. The end-to-end gating and the admin toggle
// endpoint are covered in order_location.int.test.ts.
import { describe, it, expect } from "vitest";
import { multisiteFlagOn } from "../src/index";

describe("multisiteFlagOn", () => {
  it("is on by default (absent / empty / unset)", () => {
    expect(multisiteFlagOn("1")).toBe(true);
    expect(multisiteFlagOn("")).toBe(true);
    expect(multisiteFlagOn(null)).toBe(true);
    expect(multisiteFlagOn(undefined)).toBe(true);
  });

  it("is off only for an explicit \"0\"", () => {
    expect(multisiteFlagOn("0")).toBe(false);
  });

  it("treats any other value as on", () => {
    expect(multisiteFlagOn("on")).toBe(true);
    expect(multisiteFlagOn("true")).toBe(true);
  });
});
