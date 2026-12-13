// Unit tests for the Multi-Site R1 site_code derivation. Kept as a pure unit test on
// purpose: the derivation is the logic that can actually be wrong, and the full HTTP
// round-trip through the add-location handler pushes the shared Workers test pool toward
// a known workerd marshalling-crash threshold. The handler/column round-trip is covered
// by a single light case in client_locations.int.test.ts.
import { describe, it, expect } from "vitest";
import { deriveSiteCode, normalizeSiteCode, deriveCity } from "../src/index";

describe("deriveSiteCode", () => {
  it("a single word → its first three letters, upper-cased", () => {
    expect(deriveSiteCode("Hyderabad")).toBe("HYD");
    expect(deriveSiteCode("chennai")).toBe("CHE");
  });

  it("uses the DISTINCTIVE last segment so shared prefixes don't collide", () => {
    expect(deriveSiteCode("ServiceNow-PV")).toBe("PV");
    expect(deriveSiteCode("ServiceNow-FW")).toBe("FW");
    expect(deriveSiteCode("Servicenow-MoveWorks")).toBe("MW"); // CamelCase initials of the last segment
    expect(deriveSiteCode("Manyata EGL")).toBe("EGL");          // last word wins
  });

  it("short names keep whatever letters exist", () => {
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

describe("normalizeSiteCode (M1: server-side cap on an explicit code)", () => {
  it("trims and upper-cases", () => {
    expect(normalizeSiteCode("  hyd ")).toBe("HYD");
  });
  it("caps length at 16 characters", () => {
    expect(normalizeSiteCode("A".repeat(50))).toBe("A".repeat(16));
    expect(normalizeSiteCode("A".repeat(50))!.length).toBe(16);
  });
  it("returns null for blank/empty", () => {
    expect(normalizeSiteCode("")).toBeNull();
    expect(normalizeSiteCode("   ")).toBeNull();
    expect(normalizeSiteCode(null)).toBeNull();
    expect(normalizeSiteCode(undefined)).toBeNull();
  });
});

describe("deriveCity (auto-fill a site's city from its shipping address)", () => {
  it("recognizes a known city anywhere in the address", () => {
    expect(deriveCity("Embassy Golf Links Business Park, Bengaluru, Karnataka 560071")).toBe("Bengaluru");
    expect(deriveCity("Plot 5, HITEC City, Hyderabad 500081")).toBe("Hyderabad");
  });
  it("canonicalizes common spelling variants", () => {
    expect(deriveCity("MG Road, Bangalore 560001")).toBe("Bengaluru");
    expect(deriveCity("DLF Cyber City, Gurgaon, Haryana")).toBe("Gurugram");
  });
  it("prefers the more specific multi-word city over its substring", () => {
    expect(deriveCity("Sector 15, Navi Mumbai 400703")).toBe("Navi Mumbai");
    expect(deriveCity("Connaught Place, New Delhi 110001")).toBe("New Delhi");
  });
  it("is case-insensitive", () => {
    expect(deriveCity("some road, PUNE 411001")).toBe("Pune");
  });
  it("returns null when no known city is present", () => {
    expect(deriveCity("123 Main Street")).toBeNull();
    expect(deriveCity("")).toBeNull();
    expect(deriveCity(null)).toBeNull();
    expect(deriveCity(undefined)).toBeNull();
  });
});
