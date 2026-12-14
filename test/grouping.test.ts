// Multi-Site R1b (PRD §13): unit tests for the pure "prepare the grouping" signal helpers.
// Kept pure so the candidate/billing logic — the part that can actually be wrong — is tested
// without the Workers HTTP pool. The endpoint round-trip is covered lightly in grouping.int.test.ts.
import { describe, it, expect } from "vitest";
import { panFromGstin, emailDomain, legalNameStem, groupingSignals, proposeBillingMode, multisiteGroupingEnabled, canApproveGrouping, groupingStateCanTransition, reconcileSnapshots } from "../src/index";

describe("panFromGstin", () => {
  it("extracts the 10-char PAN embedded at positions 3–12 of a GSTIN", () => {
    expect(panFromGstin("29AAUCS0795B1ZW")).toBe("AAUCS0795B");   // the real ServiceNow GSTIN shape
    expect(panFromGstin("06bbbcs1234a1z5")).toBe("BBBCS1234A");   // lower-case + normalised
  });
  it("returns null when it is not a valid GSTIN/PAN shape", () => {
    expect(panFromGstin("")).toBeNull();
    expect(panFromGstin("29AAUCS0795")).toBeNull();               // too short
    expect(panFromGstin("2912345678901ZW")).toBeNull();          // middle isn't a PAN
    expect(panFromGstin(null)).toBeNull();
  });
});

describe("emailDomain", () => {
  it("returns the lower-cased domain", () => {
    expect(emailDomain("Ravi@ServiceNow.com")).toBe("servicenow.com");
  });
  it("returns null without a usable domain", () => {
    expect(emailDomain("not-an-email")).toBeNull();
    expect(emailDomain("a@localhost")).toBeNull();                // no dot → not a real domain
    expect(emailDomain("")).toBeNull();
    expect(emailDomain(undefined)).toBeNull();
  });
});

describe("legalNameStem", () => {
  it("drops the branch tail and corporate noise so sibling records share a stem", () => {
    const a = legalNameStem("ServiceNow Software Development India Pvt Ltd - FW");
    const b = legalNameStem("Servicenow Software Development India Private Limited / PV");
    expect(a).toBe("servicenow software development");
    expect(b).toBe(a);
  });
  it("is empty for blank", () => {
    expect(legalNameStem("")).toBe("");
    expect(legalNameStem(null)).toBe("");
  });
});

describe("groupingSignals", () => {
  const seed = { id: "s", name: "ServiceNow ... - FW", legal_name: "ServiceNow Software Development India Pvt Ltd - FW", gstin: "29AAUCS0795B1ZW", contact_email: "ops@servicenow.com", zoho_contact_id: "ZC1" };
  it("scores a sibling record highly on shared PAN + domain + stem", () => {
    const other = { id: "o", name: "ServiceNow ... - PV", legal_name: "ServiceNow Software Development India Pvt Ltd - PV", gstin: "29AAUCS0795B1ZW", contact_email: "ap@servicenow.com", zoho_contact_id: "ZC2" };
    const r = groupingSignals(seed, other);
    expect(r.signals).toEqual(expect.arrayContaining(["pan", "email_domain", "legal_name_stem"]));
    expect(r.score).toBeGreaterThanOrEqual(8);
  });
  it("returns no signals for an unrelated client (guards against mis-grouping lookalikes)", () => {
    const other = { id: "x", name: "Service Masters Ltd", legal_name: "Service Masters Ltd", gstin: "27ZZZZZ9999Z1Z0", contact_email: "hi@servicemasters.in", zoho_contact_id: "ZCX" };
    const r = groupingSignals(seed, other);
    expect(r.signals).toEqual([]);
    expect(r.score).toBe(0);
  });
});

describe("proposeBillingMode", () => {
  it("same GSTIN + same Zoho customer → one central billing entity", () => {
    const r = proposeBillingMode([
      { id: "a", gstin: "29AAUCS0795B1ZW", zoho_contact_id: "Z1" },
      { id: "b", gstin: "29AAUCS0795B1ZW", zoho_contact_id: "Z1" },
    ]);
    expect(r.entities).toBe(1);
    expect(r.mode).toBe("central");
    expect(r.byRecord.a).toBe(r.byRecord.b);
  });
  it("different GSTINs → separate billing entities", () => {
    const r = proposeBillingMode([
      { id: "a", gstin: "29AAUCS0795B1ZW", zoho_contact_id: "Z1" },
      { id: "b", gstin: "27BBBCS1234A1Z5", zoho_contact_id: "Z2" },
    ]);
    expect(r.entities).toBe(2);
    expect(r.mode).toBe("separate");
    expect(r.byRecord.a).not.toBe(r.byRecord.b);
  });
  it("same GSTIN but different Zoho customers are NOT auto-merged (mixed)", () => {
    const r = proposeBillingMode([
      { id: "a", gstin: "29AAUCS0795B1ZW", zoho_contact_id: "Z1" },
      { id: "b", gstin: "29AAUCS0795B1ZW", zoho_contact_id: "Z2" },
      { id: "c", gstin: "29AAUCS0795B1ZW", zoho_contact_id: "Z2" },
    ]);
    expect(r.entities).toBe(2);
    expect(r.mode).toBe("mixed");
  });
});

describe("multisiteGroupingEnabled", () => {
  it("is on only for the exact string '1'", () => {
    expect(multisiteGroupingEnabled("1")).toBe(true);
    expect(multisiteGroupingEnabled("")).toBe(false);
    expect(multisiteGroupingEnabled("0")).toBe(false);
    expect(multisiteGroupingEnabled(null)).toBe(false);
  });
});

describe("canApproveGrouping (maker ≠ checker)", () => {
  it("rejects the preparer approving their own grouping", () => {
    expect(canApproveGrouping("u1", "u1")).toBe(false);
  });
  it("allows a different super admin", () => {
    expect(canApproveGrouping("u1", "u2")).toBe(true);
  });
  it("rejects a blank approver", () => {
    expect(canApproveGrouping("u1", "")).toBe(false);
    expect(canApproveGrouping("u1", null)).toBe(false);
  });
  it("single-admin override lets the preparer approve, but still never a blank approver", () => {
    expect(canApproveGrouping("u1", "u1", true)).toBe(true);   // self-approve allowed when override on
    expect(canApproveGrouping("u1", "u2", true)).toBe(true);
    expect(canApproveGrouping("u1", "", true)).toBe(false);    // no identity → still rejected
  });
});

describe("groupingStateCanTransition", () => {
  it("permits only the linear path + undo-from-executed", () => {
    expect(groupingStateCanTransition("proposed", "approved")).toBe(true);
    expect(groupingStateCanTransition("approved", "executed")).toBe(true);
    expect(groupingStateCanTransition("executed", "undone")).toBe(true);
  });
  it("rejects skips, repeats and dead-ends", () => {
    expect(groupingStateCanTransition("proposed", "executed")).toBe(false);  // can't skip approval
    expect(groupingStateCanTransition("approved", "approved")).toBe(false);  // no double-approve
    expect(groupingStateCanTransition("executed", "executed")).toBe(false);  // no double-execute
    expect(groupingStateCanTransition("undone", "approved")).toBe(false);    // terminal
    expect(groupingStateCanTransition(null, "approved")).toBe(false);
  });
});

describe("reconcileSnapshots", () => {
  it("matches when every counted figure is identical (grouping changed nothing)", () => {
    const b = { a: { users: 3, total_orders: 10, open_orders: 2 }, c: { users: 1, total_orders: 4, open_orders: 0 } };
    const r = reconcileSnapshots(b, JSON.parse(JSON.stringify(b)));
    expect(r.matched).toBe(true);
    expect(r.diffs).toEqual([]);
  });
  it("reports the exact field that drifted", () => {
    const b = { a: { users: 3, total_orders: 10 } };
    const a = { a: { users: 3, total_orders: 9 } };
    const r = reconcileSnapshots(b, a);
    expect(r.matched).toBe(false);
    expect(r.diffs).toEqual([{ client_id: "a", field: "total_orders", before: 10, after: 9 }]);
  });
});
