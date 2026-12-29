import { describe, it, expect } from "vitest";
import {
  hashPassword, verifyPassword, needsRehash,
  secureOtp, hashOtp, verifyOtp, ctEq,
  configurePbkdf2, activePbkdf2Iters, PBKDF2_MAX_ITERS, PBKDF2_DEFAULT_ITERS,
} from "../src/auth_crypto";

describe("PBKDF2 iteration clamp (Cloudflare Workers caps at 100k)", () => {
  it("never configures an active cost above the Workers ceiling", () => {
    expect(PBKDF2_MAX_ITERS).toBe(100000);
    expect(PBKDF2_DEFAULT_ITERS).toBeLessThanOrEqual(PBKDF2_MAX_ITERS);
    configurePbkdf2("600000"); // the old prod value that threw "iteration counts above 100000…"
    expect(activePbkdf2Iters()).toBe(100000);
    configurePbkdf2(100000);
    expect(activePbkdf2Iters()).toBe(100000);
  });
  it("new hashes carry an iteration count within the ceiling", async () => {
    configurePbkdf2("600000");
    const h = await hashPassword("a-sufficiently-long-password");
    const iters = Number(h.split(":")[1]);
    expect(iters).toBeLessThanOrEqual(100000);
    expect(await verifyPassword("a-sufficiently-long-password", h)).toBe(true);
  });
});

describe("password hashing", () => {
  it("round-trips a password in the v2 format", async () => {
    const h = await hashPassword("correct horse battery staple");
    expect(h).toMatch(/^v2:\d+:[0-9a-f]+:[0-9a-f]+$/); // v2:<iters>:<salt>:<hash>
    expect(await verifyPassword("correct horse battery staple", h)).toBe(true);
    expect(await verifyPassword("wrong password entirely", h)).toBe(false);
  });

  it("uses a random salt (two hashes of the same password differ, both verify)", async () => {
    const a = await hashPassword("same-password-value-123");
    const b = await hashPassword("same-password-value-123");
    expect(a).not.toBe(b);
    expect(await verifyPassword("same-password-value-123", a)).toBe(true);
    expect(await verifyPassword("same-password-value-123", b)).toBe(true);
  });

  it("verifies a legacy (non-v2, 100k) hash and flags it for rehash", async () => {
    const enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey("raw", enc.encode("legacyPass12345"), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256);
    const hex = (b: Uint8Array) => Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
    const legacy = `${hex(salt)}:${hex(new Uint8Array(bits))}`;

    expect(await verifyPassword("legacyPass12345", legacy)).toBe(true);
    expect(await verifyPassword("nope", legacy)).toBe(false);
    expect(needsRehash(legacy)).toBe(true);
    expect(needsRehash(await hashPassword("anything"))).toBe(false);
  });
});

describe("one-time codes", () => {
  it("secureOtp is always 6 digits", () => {
    for (let i = 0; i < 100; i++) expect(secureOtp()).toMatch(/^\d{6}$/);
  });

  it("stores a salted hash, never the code, and verifies in constant time", async () => {
    const stored = await hashOtp("123456");
    expect(stored.includes("123456")).toBe(false);
    expect(await verifyOtp("123456", stored)).toBe(true);
    expect(await verifyOtp("654321", stored)).toBe(false);
  });

  it("a fresh salt makes two hashes of the same code differ", async () => {
    const a = await hashOtp("424242");
    const b = await hashOtp("424242");
    expect(a).not.toBe(b);
    expect(await verifyOtp("424242", a)).toBe(true);
    expect(await verifyOtp("424242", b)).toBe(true);
  });
});

describe("ctEq", () => {
  it("is true only for equal strings", () => {
    expect(ctEq("abcd", "abcd")).toBe(true);
    expect(ctEq("abcd", "abce")).toBe(false);
    expect(ctEq("abc", "abcd")).toBe(false);
    expect(ctEq("", "")).toBe(true);
  });
});
