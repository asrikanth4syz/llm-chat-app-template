// ── Password policy (NIST SP 800-63B-aligned) ──
// Enforced server-side wherever a password is set: admin user creation and a
// user changing their own password. Pure and unit-tested. Length + blocklist
// only — no composition rules, no expiry. The online breach check (HIBP
// k-anonymity) layers on top at the call site when outbound access is available.
//
// Call sites are gated behind the "auth_enforce_policy" config flag so this ships
// inert and is switched on deliberately.

export const PW_MIN = 15;
export const PW_MAX = 128;

// Embedded floor of obviously weak / brand-specific passwords. Not a substitute
// for the breach check — just the cheap first gate.
const COMMON = new Set([
  "password", "password1", "password123", "passw0rd", "123456", "1234567",
  "12345678", "123456789", "1234567890", "12345678910", "qwerty", "qwerty123",
  "qwertyuiop", "111111", "000000", "123123", "abc123", "admin", "admin123",
  "admin@1234", "administrator", "welcome", "welcome1", "iloveyou", "letmein",
  "monkey", "dragon", "login", "changeme", "secret", "smartpantry", "vistarone",
]);

export interface PwContext {
  email?: string;
  name?: string;
  /** Extra tokens to forbid as substrings (e.g. username). */
  extra?: string[];
}

export function validatePassword(pw: string, ctx: PwContext = {}): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const norm = (pw || "").normalize("NFKC");
  const len = Array.from(norm).length; // code points, so emoji/combining count as one

  if (len < PW_MIN) errors.push(`Use at least ${PW_MIN} characters.`);
  if (len > PW_MAX) errors.push(`Use no more than ${PW_MAX} characters.`);

  const lower = norm.toLowerCase();
  if (len > 0 && COMMON.has(lower)) {
    errors.push("That password is too common — choose something less guessable.");
  }

  const banned: string[] = ["vistarone", "smartpantry"];
  for (const e of ctx.extra || []) if (e) banned.push(e.toLowerCase());
  const local = (ctx.email || "").split("@")[0].toLowerCase();
  if (local.length >= 3) banned.push(local);
  if (ctx.name) {
    for (const w of ctx.name.toLowerCase().split(/\s+/)) if (w.length >= 3) banned.push(w);
  }
  if (len > 0 && banned.some((b) => b && lower.includes(b))) {
    errors.push("Don’t include your name, email address, or the company name.");
  }

  return { ok: errors.length === 0, errors };
}
