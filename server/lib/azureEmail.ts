import { createHash, createHmac } from 'node:crypto';

export function validateMailSettings(env: NodeJS.ProcessEnv) {
  if (
    !/^[a-z0-9-]+(?:\.[a-z0-9-]+)?\.communication\.azure\.com$/.test(env.AZURE_MAIL_HOST ?? '') ||
    !/^DoNotReply@[a-z0-9-]+\.azurecomm\.net$/i.test(env.AZURE_MAIL_SENDER ?? '') ||
    !/^[A-Za-z0-9+/]{32,}={0,2}$/.test(env.AZURE_MAIL_KEY ?? '')
  ) {
    throw new Error('Invalid Azure email configuration');
  }
}

// Azure Communication Services REST signing. Never log request bodies or credentials.
export async function sendAzureEmail(to: string, subject: string, html: string, plainText: string) {
  validateMailSettings(process.env);
  const host = process.env.AZURE_MAIL_HOST!;
  const path = '/emails:send?api-version=2023-03-31';
  const body = JSON.stringify({
    senderAddress: process.env.AZURE_MAIL_SENDER,
    recipients: { to: [{ address: to }] },
    content: { subject, html, plainText },
    userEngagementTrackingDisabled: true,
  });
  const date = new Date().toUTCString();
  const hash = createHash('sha256').update(body).digest('base64');
  const signature = createHmac('sha256', Buffer.from(process.env.AZURE_MAIL_KEY!, 'base64'))
    .update(`POST\n${path}\n${date};${host};${hash}`)
    .digest('base64');
  const response = await fetch(`https://${host}${path}`, {
    method: 'POST',
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      'content-type': 'application/json',
      'x-ms-date': date,
      'x-ms-content-sha256': hash,
      Authorization: `HMAC-SHA256 SignedHeaders=x-ms-date;host;x-ms-content-sha256&Signature=${signature}`,
    },
  });
  if (response.status !== 202) throw new Error(`Azure email request failed (${response.status})`);
  const result = await response.json();
  return { ok: true, id: result.id as string };
}
