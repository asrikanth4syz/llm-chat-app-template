import { describe, it, expect } from "vitest";
import { validatePassword, PW_MIN, PW_MAX } from "../src/auth_policy";

describe("validatePassword — length", () => {
  it(`rejects ${PW_MIN - 1} chars, accepts ${PW_MIN}`, () => {
    expect(validatePassword("a".repeat(PW_MIN - 1)).ok).toBe(false);
    expect(validatePassword("abcdefghijklmno").ok).toBe(true); // 15 distinct chars
  });
  it("accepts a long passphrase with spaces", () => {
    expect(validatePassword("correct horse battery staple").ok).toBe(true);
  });
  it(`rejects over ${PW_MAX} chars`, () => {
    expect(validatePassword("a".repeat(PW_MAX + 1)).ok).toBe(false);
    expect(validatePassword("a".repeat(PW_MAX)).ok).toBe(true);
  });
  it("counts code points, not UTF-16 units (emoji)", () => {
    expect(validatePassword("\u{1F600}".repeat(15)).ok).toBe(true);
  });
  it("normalizes NFKC before measuring length", () => {
    // 15 fullwidth letters → 15 code points after NFKC
    expect(validatePassword("ａｂｃｄｅｆｇｈｉｊｋｌｍｎｏ").ok).toBe(true);
  });
});

describe("validatePassword — blocklist", () => {
  it("blocks obviously common passwords", () => {
    expect(validatePassword("admin@1234").ok).toBe(false);
    expect(validatePassword("password123").ok).toBe(false);
  });
  it("blocks the company name as a substring, even when long enough", () => {
    expect(validatePassword("my-vistarone-login-2026").ok).toBe(false);
    expect(validatePassword("smartpantry-is-great-2026").ok).toBe(false);
  });
  it("blocks the email local-part", () => {
    expect(validatePassword("asha-is-the-greatest-ever", { email: "asha@example.com" }).ok).toBe(false);
  });
  it("blocks words from the user's name", () => {
    expect(validatePassword("ramesh-strong-passphrase", { name: "Ramesh Kumar" }).ok).toBe(false);
  });
  it("accepts a strong passphrase unrelated to identity", () => {
    const r = validatePassword("violet-ladder-ocean-timber", { email: "asha@example.com", name: "Ramesh Kumar" });
    expect(r.ok).toBe(true);
    expect(r.errors).toEqual([]);
  });
});

describe("validatePassword — messages", () => {
  it("returns an actionable error", () => {
    const r = validatePassword("short");
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/at least 15/);
  });
});
