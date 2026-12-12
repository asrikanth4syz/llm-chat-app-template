// Unit tests for the Multi-Site R1 site_code derivation. Kept as a pure unit test on
// purpose: the derivation is the logic that can actually be wrong, and the full HTTP
// round-trip through the add-location handler pushes the shared Workers test pool toward
// a known workerd marshalling-crash threshold. The handler/column round-trip is covered
// by a single light case in client_locations.int.test.ts.
import { describe, it, expect } from "vitest";
import { deriveSiteCode } from "../src/index";

describe("deriveSiteCode", () => {
  it("takes the first three letters, upper-cased", () => {
    expect(deriveSiteCode("Hyderabad")).toBe("HYD");
    expect(deriveSiteCode("chennai")).toBe("CHE");
  });

  it("drops spaces before taking three characters", () => {
    expect(deriveSiteCode("Bengaluru West")).toBe("BEN");
    expect(deriveSiteCode("  a b c  ")).toBe("ABC");
  });

  it("pads short names with whatever letters exist", () => {
    expect(deriveSiteCode("Jo")).toBe("JO");
    expect(deriveSiteCode("X")).toBe("X");
  });

  it("returns null for an empty or space-only name", () => {
    expect(deriveSiteCode("")).toBeNull();
    expect(deriveSiteCode("   ")).toBeNull();
    expect(deriveSiteCode(null)).toBeNull();
    expect(deriveSiteCode(undefined)).toBeNull();
  });
});
