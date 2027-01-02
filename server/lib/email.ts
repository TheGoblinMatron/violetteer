/**
 * Email sender — thin wrapper around Resend.
 *
 * Both auth emails return a promise that resolves on success. On failure they log
 * the error but do NOT throw — we don't want a transient email outage
 * to break a signup or reset request from the user's perspective.
 *
 * Dev convenience: if RESEND_API_KEY is missing, emails are logged to
 * the console with the action URL instead of being sent. This lets
 * fresh-cloned dev environments work without needing email config.
 */

import { readFile } from 'node:fs/promises';
import { sendAzureEmail } from './azureEmail.ts';
import { Resend } from 'resend';

const FROM_ADDRESS = 'Violetteer <noreply@violetteer.com>';
const REPLY_TO = 'hello@violetteer.com';

const azureMail = Boolean(process.env.AZURE_MAIL_HOST);
const apiKey = azureMail ? undefined : process.env.RESEND_API_KEY;
const resend = apiKey ? new Resend(apiKey) : null;

if (!resend && process.env.NODE_ENV !== 'production' && !azureMail) {
  console.warn(
    '[email] RESEND_API_KEY not set — emails will be logged to console instead of sent. ' +
      'Set RESEND_API_KEY in .env to enable real email delivery.',
  );
}

/**
 * Display name to use in email greeting. Better-auth passes either a
 * user record or just an email; handle both shapes gracefully.
 */
type Recipient = { name?: string | null; email: string };
function greetingName(userOrEmail: Recipient | string) {
  if (typeof userOrEmail === 'string') return userOrEmail;
  return userOrEmail?.name || userOrEmail?.email || 'there';
}

const templates = {
  verified: {
    subject: 'Verify your Violetteer email',
    heading: 'Welcome to',
    emphasis: 'Violetteer',
    message: 'Verify your email address to finish setting up your Violetteer account.',
    action: 'Verify email',
    notice: 'If you didn’t sign up for Violetteer, you can ignore this email.',
  },
  reset: {
    subject: 'Reset your Violetteer password',
    heading: 'Reset your',
    emphasis: 'password',
    message: 'We received a request to reset your Violetteer password. You can now choose a new password.',
    action: 'Reset password',
    notice: 'If you didn’t request this, you can ignore this email. Your password won’t change.',
  },
};

type Kind = keyof typeof templates;

async function artwork(kind: Kind) {
  try {
    const content = await readFile(new URL(`../email-assets/${kind}.jpg`, import.meta.url));
    return {
      filename: `${kind}-violets.jpg`,
      content,
      contentType: 'image/jpeg',
      contentId: `${kind}-violets`,
    };
  } catch {
    // A missing illustration should never prevent account recovery.
    console.warn(`[email] Sending ${kind} email without artwork`);
    return undefined;
  }
}

function renderEmail(kind: Kind, name: string, url: string, contentId?: string) {
  const { subject, heading, emphasis, message, action, notice } = templates[kind];
  const href = escapeHtml(url);
  const expires = 'This link expires in one hour.';
  const text = [`Hi ${name},`, message, `${action}: ${url}`, expires, notice, '— Violetteer'].join('\n\n');

  // Use inline styles and presentation tables for email clients without app CSS.
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f2f8">
  <div style="display:none;max-height:0;overflow:hidden">${message} ${expires}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f5f2f8">
    <tr><td align="center" style="padding:20px 10px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#ffffff" style="max-width:540px;table-layout:fixed;border:1px solid #e5e0ea;border-radius:18px">
        <tr><td align="center" style="padding:28px 6%;font:16px/1.5 Arial,sans-serif;color:#30293b">
          ${contentId ? `<img src="cid:${contentId}" width="270" alt="" style="display:block;width:100%;max-width:270px;height:auto;border:0">` : ''}
          <h1 style="margin:20px 0 16px;font:bold 34px/1.15 Georgia,serif;letter-spacing:-1px;color:#46275f">${heading} <em style="color:#643c89">${emphasis}</em></h1>
          <p style="margin:0 0 6px;overflow-wrap:anywhere">Hi ${escapeHtml(name)},</p>
          <p style="margin:0 0 20px">${message}</p>
          <table role="presentation" align="center" cellspacing="0" cellpadding="0" border="0" style="margin:0 auto">
            <tr><td align="center" bgcolor="#643c89" style="border-radius:10px;mso-padding-alt:14px 36px">
              <a href="${href}" style="display:inline-block;padding:14px 36px;font:bold 16px/20px Arial,sans-serif;color:#ffffff;text-decoration:none">${action}</a>
            </td></tr>
          </table>
          <p style="margin:12px 0 22px;font-size:14px;color:#655e6e">${expires}</p>
          <div style="border-top:1px solid #e5e0ea;padding-top:18px;text-align:left;font-size:14px;color:#655e6e">
            <p style="margin:0 0 14px">${notice}</p>
            <p style="margin:0 0 4px">If the button doesn’t work, copy this link into your browser.</p>
            <a href="${href}" style="color:#643c89;word-break:break-all;overflow-wrap:anywhere;font-size:13px">${href}</a>
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  return { subject, html, text };
}

async function send(kind: Kind, to: string, user: Recipient, url: string) {
  if (azureMail) {
    const { subject, html, text } = renderEmail(kind, greetingName(user || to), url);
    try {
      return await sendAzureEmail(to, subject, html, text);
    } catch {
      console.error('[email] Azure delivery request failed');
      return { ok: false, error: 'Email delivery failed' };
    }
  }
  if (!resend && process.env.NODE_ENV === 'production') return { ok: false, error: 'Email not configured' };
  const image = resend ? await artwork(kind) : undefined;
  const { subject, html, text } = renderEmail(kind, greetingName(user || to), url, image?.contentId);
  // Dev fallback: no API key configured
  if (!resend) {
    console.log(`\n=== [email-dev-stub] to=${to} subject=${subject} ===\n${text}\n=== end ===\n`);
    return { ok: true, devStub: true };
  }

  try {
    const result = await resend.emails.send({
      attachments: image ? [image] : undefined,
      from: FROM_ADDRESS,
      to,
      subject,
      html,
      text,
      replyTo: REPLY_TO,
    });
    if (result.error) {
      console.error('[email] Resend returned error:', result.error);
      return { ok: false, error: result.error };
    }
    return { ok: true, id: result.data?.id };
  } catch (err) {
    console.error('[email] send failed:', err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ============================================================
// Password reset
// ============================================================

export async function sendPasswordReset({
  to,
  resetUrl,
  user,
}: {
  to: string;
  resetUrl: string;
  user: Recipient;
}) {
  return send('reset', to, user, resetUrl);
}

// ============================================================
// Email verification
// ============================================================

export async function sendVerificationEmail({
  to,
  verifyUrl,
  user,
}: {
  to: string;
  verifyUrl: string;
  user: Recipient;
}) {
  return send('verified', to, user, verifyUrl);
}

// ============================================================
// Helpers
// ============================================================

function escapeHtml(s: string) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
