// Unit tests for the Multi-Site R1 site-deactivation decision. The orders count is done
// in the handler; the allow/block rule is the logic that can be wrong, so it is unit-
// tested here (pure, no HTTP). The end-to-end guard is covered once in
// client_locations.int.test.ts.
import { describe, it, expect } from "vitest";
import { siteDeactivationBlocked } from "../src/index";

describe("siteDeactivationBlocked", () => {
  it("blocks turning an active site off while it has open orders", () => {
    expect(siteDeactivationBlocked(1, 0, 3)).toBe(true);
    expect(siteDeactivationBlocked(true, false, 1)).toBe(true);
  });

  it("allows deactivating a site with no open orders", () => {
    expect(siteDeactivationBlocked(1, 0, 0)).toBe(false);
  });

  it("never blocks re-activation or an active-unchanged edit", () => {
    expect(siteDeactivationBlocked(0, 1, 5)).toBe(false); // off → on
    expect(siteDeactivationBlocked(1, 1, 5)).toBe(false); // stays on
    expect(siteDeactivationBlocked(0, 0, 5)).toBe(false); // already off
  });

  it("treats any non-truthy requested value as 'off'", () => {
    expect(siteDeactivationBlocked(1, 0, 2)).toBe(true);
    expect(siteDeactivationBlocked(1, false, 2)).toBe(true);
    expect(siteDeactivationBlocked(1, undefined, 2)).toBe(true);
  });
});
