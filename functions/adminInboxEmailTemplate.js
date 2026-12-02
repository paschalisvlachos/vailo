/**
 * Branded wrapper for Admin Mailbox outbound emails.
 * Palette matches admin shell: teal #0B4F5C, dark #17293C, gold #C5A059, surface #F5F6F8.
 */

const { getGuestPortalPublicOrigin } = require("./guestInviteEmail");

function escapeHtml(text) {
  return String(text || "")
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

/** Strip accidental full-document wrappers from rich-text HTML. */
function normalizeBodyHtml(html) {
  let body = String(html || "").trim();
  if (!body) return "";
  const fullDoc = body.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  if (fullDoc) body = fullDoc[1].trim();
  return body
    .replace(/<\/?(html|head|meta|title)[^>]*>/gi, "")
    .trim();
}

function textFallbackFromHtml(html) {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * @param {{
 *   bodyHtml?: string,
 *   bodyText?: string,
 *   subject?: string,
 *   senderName?: string,
 *   logoUrl?: string,
 * }} opts
 */
function wrapAdminInboxEmailHtml(opts = {}) {
  const subject = escapeHtml(String(opts.subject || "Message from Vailo").trim() || "Message from Vailo");
  const senderName = escapeHtml(
    String(opts.senderName || "").trim() || "Vailo"
  );
  const logoUrl = escapeHtml(resolveLogoUrl(opts.logoUrl));

  let inner = normalizeBodyHtml(opts.bodyHtml);
  if (!inner) {
    const plain = String(opts.bodyText || "").trim();
    if (plain) {
      inner = `<p style="margin:0 0 16px;">${escapeHtml(plain).replace(/\n/g, "<br />")}</p>`;
    } else {
      inner = "<p style=\"margin:0;\"> </p>";
    }
  }

  // Soft typography for rich-text fragments inside the card.
  const styledInner = `
    <div style="font-family:Figtree,Tahoma,system-ui,-apple-system,sans-serif;font-size:15px;line-height:1.65;color:#17293C;">
      <style type="text/css">
        .vailo-mail-body a { color:#0B4F5C !important; text-decoration:underline; }
        .vailo-mail-body p { margin:0 0 14px; }
        .vailo-mail-body h1,.vailo-mail-body h2,.vailo-mail-body h3 { color:#17293C; font-weight:600; line-height:1.3; margin:0 0 12px; }
        .vailo-mail-body ul,.vailo-mail-body ol { margin:0 0 14px; padding-left:1.25em; }
        .vailo-mail-body img { max-width:100% !important; height:auto !important; border-radius:10px; }
        .vailo-mail-body blockquote { margin:0 0 14px; padding:10px 14px; border-left:3px solid #C5A059; background:#F5F6F8; color:#475569; }
      </style>
      <div class="vailo-mail-body">${inner}</div>
    </div>`;

  // senderName reserved for future personalization in the footer line.
  void senderName;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#F5F6F8;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F5F6F8;padding:36px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background-color:#ffffff;border-radius:18px;overflow:hidden;border:1px solid rgba(23,41,60,0.08);">
          <tr>
            <td align="center" style="padding:28px 32px 16px;background-color:#ffffff;">
              <img src="${logoUrl}" alt="Vailo" width="132" style="display:block;border:0;height:auto;max-width:132px;margin:0 auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px 4px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="height:2px;line-height:2px;font-size:0;background:linear-gradient(90deg,#C5A059 0%,#0B4F5C 100%);border-radius:2px;">&nbsp;</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px 32px;font-family:Figtree,Tahoma,system-ui,-apple-system,sans-serif;">
              ${styledInner}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px 26px;border-top:1px solid #EEF1F4;background-color:#FAFBFC;font-family:Figtree,Tahoma,system-ui,-apple-system,sans-serif;">
              <p style="margin:0;font-size:11px;line-height:1.5;color:#94A3B8;">
                Sent from <a href="https://www.vailo.app" style="color:#0B4F5C;text-decoration:none;font-weight:600;">Vailo</a>
                · <a href="mailto:info@vailo.app" style="color:#0B4F5C;text-decoration:none;">info@vailo.app</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

module.exports = {
  wrapAdminInboxEmailHtml,
  normalizeBodyHtml,
  textFallbackFromHtml,
  escapeHtml,
};
