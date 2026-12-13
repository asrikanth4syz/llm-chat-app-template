// Unit test for the email transport selection. The Gmail service account (the proven
// finance transport) wins when fully configured; MailChannels is the fallback; otherwise
// nothing is configured and sendEmail logs in dev.
import { describe, it, expect } from "vitest";
import { emailProvider } from "../src/index";

describe("emailProvider", () => {
  it("picks gmail when the service account is fully configured", () => {
    expect(emailProvider({ GOOGLE_SA_EMAIL: "sa@x.iam", GOOGLE_SA_PRIVATE_KEY: "-----KEY-----", GMAIL_SENDER: "ops@4syz.com" })).toBe("gmail");
  });
  it("needs all three Gmail fields, else falls through", () => {
    expect(emailProvider({ GOOGLE_SA_EMAIL: "sa@x.iam", GMAIL_SENDER: "ops@4syz.com" })).toBe("none");
    expect(emailProvider({ GOOGLE_SA_EMAIL: "sa@x.iam", GOOGLE_SA_PRIVATE_KEY: "k", GMAIL_SENDER: "ops@4syz.com", MAILCHANNELS_ENABLED: "true" })).toBe("gmail");
  });
  it("uses mailchannels only when enabled and gmail absent", () => {
    expect(emailProvider({ MAILCHANNELS_ENABLED: "true" })).toBe("mailchannels");
  });
  it("is 'none' when nothing is configured", () => {
    expect(emailProvider({})).toBe("none");
    expect(emailProvider({ MAILCHANNELS_ENABLED: "false" })).toBe("none");
  });
});
