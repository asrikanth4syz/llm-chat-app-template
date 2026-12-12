// Unit test for the Multi-Site R1 order-site lock rule (PRD §6/§139): an order's site
// may change only while DRAFT and is locked at first submission. Pure, so the rule is
// pinned in one place; the end-to-end behaviour (validation + re-pricing + 409 lock) is
// covered in order_location.int.test.ts.
import { describe, it, expect } from "vitest";
import { orderSiteChangeAllowed } from "../src/index";

describe("orderSiteChangeAllowed", () => {
  it("allows a site change only on a DRAFT order", () => {
    expect(orderSiteChangeAllowed("DRAFT")).toBe(true);
  });

  it("locks the site in every post-submission state", () => {
    for (const s of ["PENDING_PRICING", "SUBMITTED", "PENDING_APPROVAL", "APPROVED",
                     "ACKNOWLEDGED", "IN_SHIPMENT", "PARTIALLY_CLOSED", "CLOSED", "CANCELLED"]) {
      expect(orderSiteChangeAllowed(s)).toBe(false);
    }
  });

  it("treats unknown/empty status as locked", () => {
    expect(orderSiteChangeAllowed("")).toBe(false);
    expect(orderSiteChangeAllowed(undefined)).toBe(false);
    expect(orderSiteChangeAllowed(null)).toBe(false);
  });
});
