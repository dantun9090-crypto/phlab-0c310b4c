import { describe, expect, it } from "vitest";
import { buildPasswordSetNotice, canAdminSetPassword } from "./password-set-notice";

describe("admin set-password safeguards", () => {
  it("allows an ordinary customer", () => {
    expect(canAdminSetPassword({}, "admin1", "cust1")).toBe(true);
  });
  it("refuses another admin", () => {
    expect(canAdminSetPassword({ isAdmin: true }, "admin1", "admin2")).toBe(false);
    expect(canAdminSetPassword({ role: "admin" }, "admin1", "admin2")).toBe(false);
  });
  it("refuses packing staff", () => {
    expect(canAdminSetPassword({ staffRole: "orders" }, "admin1", "staff1")).toBe(false);
  });
  it("lets an admin set their own password", () => {
    expect(canAdminSetPassword({ isAdmin: true }, "admin1", "admin1")).toBe(true);
  });
  it("tells the account owner without revealing the password", () => {
    const mail = buildPasswordSetNotice("c@example.com", "2026-12-24T23:50:11.000Z");
    expect(mail.to).toBe("c@example.com");
    expect(mail.message.text).toContain("2026-12-24 23:50 UTC");
    expect(mail.message.text).toContain("did NOT ask");
    expect(mail.message.text).not.toMatch(/password:\s*\S/i);
  });
});
