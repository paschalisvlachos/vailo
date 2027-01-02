/** Admin password-reset emails (Resend). Uses the Vailo branded card layout. */

const {GUEST_INVITE_FROM, getGuestPortalPublicOrigin} = require("./guestInviteEmail");

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function resolveLogoUrl(override) {
  const trimmed = String(override || "").trim();
  if (trimmed) return trimmed;
  return `${getGuestPortalPublicOrigin()}/vailoLogo.png`;
}

function buildPasswordResetEmailSubject() {
  return "Reset your Vailo admin password";
}

function buildPasswordResetEmailText(payload) {
  const resetUrl = String(payload.resetUrl || "").trim();
  return [
    "Hello,",
    "",
    "We received a request to reset the password for your Vailo admin account.",
    "",
    "Open this link to choose a new password:",
    resetUrl,
    "",
    "This link expires after a short time. If you did not ask to reset your password, you can ignore this email.",
    "",
    "Kind regards,",
    "The Vailo Team",
  ].join("\n");
}

function buildPasswordResetEmailHtml(payload) {
  const resetUrl = escapeHtml(String(payload.resetUrl || "").trim());
  const logoUrl = escapeHtml(resolveLogoUrl(payload.logoUrl));
  const subject = escapeHtml(buildPasswordResetEmailSubject());

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#EAF2F2;font-family:Georgia,'Times New Roman',serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Choose a new password for your Vailo admin account</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#EAF2F2;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#ffffff;border-radius:20px;overflow:hidden;border:1px solid rgba(11,79,92,0.08);">
          <tr>
            <td align="center" style="padding:26px 32px 20px;">
              <img src="${logoUrl}" alt="Vailo" width="140" style="display:block;border:0;height:auto;max-width:140px;margin:0 auto;" />
            </td>
          </tr>
          <tr>
            <td style="background:linear-gradient(135deg,#0B4F5C 0%,#083A43 100%);padding:24px 32px;">
              <p style="margin:0 0 8px;font-family:system-ui,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:rgba(197,160,89,0.95);">Admin access</p>
              <h1 style="margin:0;font-size:26px;line-height:1.25;font-weight:500;color:#ffffff;">Reset your password</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;font-family:system-ui,sans-serif;color:#051F26;">
              <p style="margin:0 0 16px;font-size:16px;line-height:1.6;">Hello,</p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.65;color:#334155;">We received a request to reset the password for your Vailo admin account. Use the button below to choose a new password.</p>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 28px;">
                <tr>
                  <td style="border-radius:999px;background-color:#0B4F5C;">
                    <a href="${resetUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;font-size:14px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;text-decoration:none;color:#ffffff;font-family:system-ui,sans-serif;">Reset password</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 16px;font-size:13px;line-height:1.65;color:#64748B;">This link expires after a short time. If you did not ask to reset your password, you can ignore this email.</p>
              <p style="margin:0;font-size:15px;line-height:1.6;">Kind regards,<br /><span style="color:#0B4F5C;font-weight:600;">The Vailo Team</span></p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px 28px;border-top:1px solid #EEF2F4;font-family:system-ui,sans-serif;">
              <p style="margin:0 0 6px;font-size:11px;line-height:1.5;color:#94A3B8;">Password reset link:</p>
              <p style="margin:0 0 16px;font-size:11px;line-height:1.5;word-break:break-all;"><a href="${resetUrl}" style="color:#0B4F5C;">${resetUrl}</a></p>
              <p style="margin:0;font-size:11px;color:#94A3B8;">Powered by <a href="https://vailo.app" style="color:#0B4F5C;text-decoration:none;font-weight:600;">Vailo</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function deliverPasswordResetEmail(apiKey, toEmail, payload) {
  const to = String(toEmail || "").trim();
  if (!to || !to.includes("@")) {
    throw new Error("Invalid recipient email.");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: GUEST_INVITE_FROM,
      to: [to],
      subject: buildPasswordResetEmailSubject(),
      text: buildPasswordResetEmailText(payload),
      html: buildPasswordResetEmailHtml(payload),
    }),
  });

  const bodyText = await response.text();
  if (!response.ok) {
    throw new Error(`Resend ${response.status}: ${bodyText}`);
  }
  try {
    return bodyText ? JSON.parse(bodyText) : null;
  } catch {
    return null;
  }
}

module.exports = {
  buildPasswordResetEmailSubject,
  buildPasswordResetEmailText,
  buildPasswordResetEmailHtml,
  deliverPasswordResetEmail,
};
