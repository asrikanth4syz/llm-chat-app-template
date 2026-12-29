// ── Password & one-time-code hashing (Cloudflare Workers / Web Crypto) ──
// PBKDF2-HMAC-SHA256 is the right primitive on Workers: Argon2id has no native
// runtime support, and a WASM build fights the per-request CPU/memory budget.
//
// Password hashes are stored as  v2:<iters>:<saltHex>:<hashHex>.
// Legacy hashes (pre-v2) were a bare  <saltHex>:<hashHex>  at 100k iterations;
// they still verify, and callers can upgrade them to the current parameters on
// the next successful sign-in (see needsRehash).

// Cloudflare Workers HARD-CAPS PBKDF2 at 100,000 iterations: crypto.subtle.deriveBits
// throws "Pbkdf2 failed: iteration counts above 100000 are not supported" for anything
// higher (the local test workerd does not enforce this, so it only bites in production).
// 100k is therefore the platform ceiling — OWASP would prefer 600k, but that is not
// achievable here without a WASM KDF, which the per-request CPU budget rules out.
export const PBKDF2_MAX_ITERS = 100000;     // Cloudflare Workers runtime limit — never exceed
export const PBKDF2_DEFAULT_ITERS = 100000; // active cost for new hashes (== the platform max)
export const PBKDF2_LEGACY = 100000;        // cost used by pre-v2 hashes
const OTP_ITERS = 100000;                   // one-time codes: short-lived + attempt-capped, so a lighter cost is fine

// Active cost for NEW password hashes. Defaults to the production value; a test/dev
// environment can lower it (configurePbkdf2 from env.PBKDF2_ITERS) so the suite's
// many logins don't each pay the full cost. Never affects verification of existing
// hashes — those carry their own iteration count.
let PW_ITERS = PBKDF2_DEFAULT_ITERS;
export function configurePbkdf2(iters?: number | string | null): void {
  const n = typeof iters === "string" ? parseInt(iters, 10) : iters;
  // Clamp to the Workers ceiling: a configured value above it (e.g. the old 600000)
  // would make crypto.subtle.deriveBits throw at hash time in production.
  if (n && n >= 1000) PW_ITERS = Math.min(n, PBKDF2_MAX_ITERS);
}
export function activePbkdf2Iters(): number { return PW_ITERS; }

function hex(b: Uint8Array): string {
  return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function unhex(s: string): Uint8Array {
  const m = s.match(/.{2}/g);
  return new Uint8Array(m ? m.map((b) => parseInt(b, 16)) : []);
}

async function pbkdf2Hex(value: string, salt: Uint8Array, iters: number): Promise<string> {
  // NFKC so visually identical passwords hash the same; a no-op for ASCII, so
  // legacy ASCII passwords keep verifying.
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(value.normalize("NFKC")), "PBKDF2", false, ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: iters, hash: "SHA-256" }, key, 256,
  );
  return hex(new Uint8Array(bits));
}

/** Constant-time compare of two equal-length hex strings (length mismatch → false). */
export function ctEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `v2:${PW_ITERS}:${hex(salt)}:${await pbkdf2Hex(pw, salt, PW_ITERS)}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  let iters = PBKDF2_LEGACY, saltHex = "", hashHex = "";
  if (stored.startsWith("v2:")) {
    const p = stored.split(":");
    // Clamp to the Workers ceiling so a stored count above it fails auth cleanly
    // instead of throwing a 500 (such hashes can't have been created here anyway).
    iters = Math.min(parseInt(p[1], 10) || PBKDF2_DEFAULT_ITERS, PBKDF2_MAX_ITERS);
    saltHex = p[2] || "";
    hashHex = p[3] || "";
  } else {
    const p = stored.split(":");
    saltHex = p[0] || "";
    hashHex = p[1] || "";
  }
  if (!saltHex || !hashHex) return false;
  const got = await pbkdf2Hex(pw, unhex(saltHex), iters);
  return ctEq(got, hashHex);
}

/** True if a stored password hash isn't at the current parameters and should be
 *  re-hashed on next successful sign-in. */
export function needsRehash(stored: string): boolean {
  return !stored.startsWith(`v2:${PW_ITERS}:`);
}

/** Cryptographically secure, unbiased 6-digit numeric code. */
export function secureOtp(): string {
  const max = 1000000;
  const limit = Math.floor(0xffffffff / max) * max; // rejection sampling removes modulo bias
  const buf = new Uint32Array(1);
  let r = 0;
  do { crypto.getRandomValues(buf); r = buf[0]; } while (r >= limit);
  return String(r % max).padStart(6, "0");
}

/** Salted hash of a one-time code for storage (never store the code itself). */
export async function hashOtp(code: string, saltHex?: string): Promise<string> {
  const salt = saltHex ? unhex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  return `${hex(salt)}:${await pbkdf2Hex(code, salt, OTP_ITERS)}`;
}

/** Constant-time check of a presented code against a stored salted hash. */
export async function verifyOtp(code: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = String(stored).split(":");
  if (!saltHex || !hashHex) return false;
  const got = await pbkdf2Hex(code, unhex(saltHex), OTP_ITERS);
  return ctEq(got, hashHex);
}
