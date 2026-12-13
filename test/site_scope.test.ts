// Unit test for the R2 per-site scope decision. End-to-end enforcement (assignment API +
// the order site-change gate) is in order_location.int.test.ts.
import { describe, it, expect } from "vitest";
import { siteInScope } from "../src/index";

describe("siteInScope", () => {
  it("allows everything when R2 is off (no behaviour change)", () => {
    expect(siteInScope(false, [], "locZ")).toBe(true);
    expect(siteInScope(false, ["locA"], "locZ")).toBe(true);
  });
  it("treats null scope as unrestricted (internal/ops roles)", () => {
    expect(siteInScope(true, null, "anything")).toBe(true);
  });
  it("when R2 is on, allows only assigned sites", () => {
    expect(siteInScope(true, ["locA", "locB"], "locA")).toBe(true);
    expect(siteInScope(true, ["locA", "locB"], "locC")).toBe(false);
    expect(siteInScope(true, [], "locA")).toBe(false);
  });
});
