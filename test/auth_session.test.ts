// Unit tests for the session-revocation decision (token_version). The end-to-end
// wiring (logout-all / disable / admin-revoke endpoints bump token_version; getUser
// enforces when auth_session_check=1) is a thin DB bump around this pure function —
// the logic that can actually be wrong is here. Kept as a unit test on purpose: a
// full HTTP integration file pushed the shared Workers test pool over a known
// workerd marshalling-crash threshold.
import { describe, it, expect } from "vitest";
import { isTokenRevoked } from "../src/index";

describe("isTokenRevoked", () => {
  it("valid while the token version matches the active user", () => {
    expect(isTokenRevoked(0, { active: 1, token_version: 0 })).toBe(false);
    expect(isTokenRevoked(3, { active: 1, token_version: 3 })).toBe(false);
  });

  it("revoked once the user's token_version is bumped (logout-all / disable / admin revoke)", () => {
    expect(isTokenRevoked(0, { active: 1, token_version: 1 })).toBe(true);
    expect(isTokenRevoked(2, { active: 1, token_version: 3 })).toBe(true);
  });

  it("revoked when the account is inactive or gone", () => {
    expect(isTokenRevoked(0, { active: 0, token_version: 0 })).toBe(true);
    expect(isTokenRevoked(1, null)).toBe(true);
  });

  it("grandfathers pre-feature tokens: a missing tv reads as 0 and matches the default row", () => {
    expect(isTokenRevoked(undefined, { active: 1, token_version: 0 })).toBe(false);
    expect(isTokenRevoked(undefined, { active: 1 })).toBe(false); // column absent → 0
    // ...but a bump still revokes even a grandfathered token
    expect(isTokenRevoked(undefined, { active: 1, token_version: 1 })).toBe(true);
  });
});
