// Public records only. The provider dashboard remains authoritative for the
// expected region, return-path host and DKIM key. Never print key material.
import { resolveMx, resolveTxt, resolveCname } from 'node:dns/promises';

async function lookup<T>(query: Promise<T[]>) {
  try {
    return await query;
  } catch (error) {
    if (['ENODATA', 'ENOTFOUND'].includes((error as NodeJS.ErrnoException).code ?? '')) return [];
    throw error;
  }
}
const txt = async (name: string) => (await lookup(resolveTxt(name))).map((record) => record.join(''));
const domain = 'violetteer.com';
const host = 'send.' + domain;
const spf = (await txt(host)).filter((r) => /^v=spf1\b/i.test(r));
const checks: Record<string, boolean> = {
  'Return path has no conflicting CNAME': !(await lookup(resolveCname(host))).length,
  'Return path MX': (await lookup(resolveMx(host))).some(
    (r) => r.priority === 10 && /^feedback-smtp\.[a-z0-9-]+\.amazonses\.com\.?$/i.test(r.exchange),
  ),
  'Return path SPF': spf.length === 1 && spf[0].split(/\s+/).includes('include:amazonses.com'),
  'Resend DKIM present': (await txt('resend._domainkey.' + domain)).some((r) => /\bp=[a-z0-9+/]+/i.test(r)),
  'DMARC present': (await txt('_dmarc.' + domain)).some((r) => /^v=DMARC1;/i.test(r)),
  'Inbound mail MX present': (await lookup(resolveMx(domain))).length > 0,
};
for (const [name, ok] of Object.entries(checks)) console.log(ok ? 'PASS' : 'CHECK', name);
if (Object.values(checks).includes(false)) process.exitCode = 1;
