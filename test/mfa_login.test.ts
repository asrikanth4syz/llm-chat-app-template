// Unit test for the H2 login MFA decision. The end-to-end flow (login issues an OTP,
// step-up, the sensitive-action gate) is in mfa_stepup.int.test.ts; the branching logic
// that can be wrong lives here.
import { describe, it, expect } from "vitest";
import { loginNeedsMfa } from "../src/index";

describe("loginNeedsMfa", () => {
  it("always requires MFA when the global OTP toggle is on (legacy behaviour)", () => {
    expect(loginNeedsMfa(true, false, "client_user", 0)).toBe(true);
    expect(loginNeedsMfa(true, true, "super_admin", 1)).toBe(true);
  });

  it("requires nothing when neither the global toggle nor enforcement is on", () => {
    expect(loginNeedsMfa(false, false, "super_admin", 1)).toBe(false);
    expect(loginNeedsMfa(false, false, "client_admin", 0)).toBe(false);
  });

  it("when enforcement is on, mandates MFA for privileged roles", () => {
    expect(loginNeedsMfa(false, true, "super_admin", 0)).toBe(true);
    expect(loginNeedsMfa(false, true, "client_admin", 0)).toBe(true);
    expect(loginNeedsMfa(false, true, "site_admin", 0)).toBe(true);
  });

  it("when enforcement is on, a non-privileged user needs MFA only if opted in", () => {
    expect(loginNeedsMfa(false, true, "client_user", 0)).toBe(false);
    expect(loginNeedsMfa(false, true, "client_user", 1)).toBe(true);
    expect(loginNeedsMfa(false, true, "ops_admin", true)).toBe(true);
  });
});
