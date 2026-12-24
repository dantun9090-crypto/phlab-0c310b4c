/**
 * Safeguards for the admin "set a temporary password" tool.
 *
 * The tool exists for customers who cannot receive a reset email, so the
 * customer cannot prove control of the inbox first. Instead:
 *   - privileged accounts (admins, packing staff) can never be targeted, and
 *   - the account owner is always told by email that support set a password,
 *     so a change they did not ask for never goes unnoticed.
 */
import type { MailPayload } from "./enqueue-mail";

export interface PasswordSetTarget {
  isAdmin?: unknown;
  role?: unknown;
  staffRole?: unknown;
}

/** True when the target holds any privileged role (admin or staff). */
export function isPrivilegedAccount(target: PasswordSetTarget): boolean {
  if (target.isAdmin === true || target.role === "admin") return true;
  return typeof target.staffRole === "string" && target.staffRole.length > 0;
}

/**
 * An admin may set a password directly only for an ordinary customer, or for
 * their own account. Other privileged accounts must use the emailed link.
 */
export function canAdminSetPassword(
  target: PasswordSetTarget,
  adminUid: string,
  targetUid: string,
): boolean {
  return adminUid === targetUid || !isPrivilegedAccount(target);
}

/** Notice sent to the account owner. Never contains the password. */
export function buildPasswordSetNotice(to: string, whenIso: string): MailPayload {
  const when = `${whenIso.slice(0, 16).replace("T", " ")} UTC`;
  const subject = "Your PH Labs account password was changed by our support team";
  const text = [
    "Hello,",
    "",
    `Our support team set a new temporary password on your PH Labs account on ${when}, and signed the account out on all devices.`,
    "",
    "If you asked us for this, sign in with the password we gave you and choose your own under Account > Security.",
    "",
    "If you did NOT ask for this, reset your password straight away at https://phlabs.co.uk/login (\"Forgot password\") and reply to this email so we can investigate.",
    "",
    "PH Labs",
  ].join("\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#0f172a">
<p>Hello,</p>
<p>Our support team set a new temporary password on your PH Labs account on <strong>${when}</strong>, and signed the account out on all devices.</p>
<p>If you asked us for this, sign in with the password we gave you and choose your own under <strong>Account &gt; Security</strong>.</p>
<p><strong>If you did not ask for this</strong>, reset your password straight away at <a href="https://phlabs.co.uk/login">phlabs.co.uk/login</a> (&ldquo;Forgot password&rdquo;) and reply to this email so we can investigate.</p>
<p>PH Labs</p>
</div>`;
  return { to, message: { subject, html, text }, source: "admin:password-set-notice" };
}
