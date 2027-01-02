import type { Request, Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { minutesLabel, rateLimits } from '../../shared/limits.ts';
import { authenticatedUser } from '../lib/auth-helpers.ts';

type Rule = { limit: number; windowMs: number };
const standardHeaders = { standardHeaders: true, legacyHeaders: false } as const;

function networkKey(req: Request) {
  const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
  return ipKeyGenerator(ip.replace(/^\[([^\]]+)\]:\d+$/, '$1').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1'));
}

// Only invalid credentials (401) spend a failed sign-in. Successful sign-ins,
// verification prompts and requests throttled by another rule are refunded.
const failedSignIn = {
  ...standardHeaders,
  windowMs: rateLimits.failedSignIns.windowMs,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req: Request, res: Response) => res.statusCode !== 401,
  message: { message: 'Too many sign-in attempts. Please try again later.' },
};

export const writeLimit = rateLimit({
  ...standardHeaders,
  windowMs: rateLimits.writes.windowMs,
  limit: (req) => (req.fullCatalog ? rateLimits.writes.full : rateLimits.writes.free),
  keyGenerator: (req) => authenticatedUser(req).id,
  message: { error: `Too many changes. Wait ${minutesLabel(rateLimits.writes.windowMs)} and try again.` },
});

function byAddress(rule: Rule) {
  return rateLimit({
    ...rule,
    keyGenerator: networkKey,
    message: { error: 'Too many requests from this network. Try again later.' },
  });
}

// Each rule gets its own counter. Reuse the same upload middleware on every
// matching endpoint so switching between photos and avatars cannot reset it.
export function createRateLimiters(hosted: boolean) {
  function byTester(rule: Rule) {
    return rateLimit({
      ...rule,
      ...standardHeaders,
      ...(hosted && { keyGenerator: (req) => req.tester! }),
      message: { error: 'Too many requests, please try again later.' },
    });
  }

  const attempts = rateLimits.uploadAttempts;
  return {
    failedByIp: rateLimit({ ...failedSignIn, limit: rateLimits.failedSignIns.ip, keyGenerator: networkKey }),
    failedByAccount: rateLimit({
      ...failedSignIn,
      limit: rateLimits.failedSignIns.account,
      keyGenerator: (req) =>
        typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'unknown',
    }),
    hosted: byTester(rateLimits.hosted),
    sessionChecks: byTester(rateLimits.sessionChecks),
    passkeyLogin: byTester(rateLimits.passkeyLogin),
    passkeyManagement: byTester(rateLimits.passkeyManagement),
    auth: byTester(rateLimits.auth),
    verificationEmail: byTester(rateLimits.verificationEmail),
    registrationsByIp: byAddress(rateLimits.registrationsByIp),
    uploadsByIp: byAddress(rateLimits.uploadsByIp),
    uploadAttempts: rateLimit({
      windowMs: attempts.windowMs,
      limit: (req) => (req.fullCatalog ? attempts.full : attempts.free),
      keyGenerator: (req) => authenticatedUser(req).id,
      message: { error: `Too many upload attempts. Wait ${minutesLabel(attempts.windowMs)} and try again.` },
    }),
    firstClassClaims: rateLimit({
      ...rateLimits.firstClassClaims,
      ...standardHeaders,
      keyGenerator: (req) => authenticatedUser(req).id,
      message: { error: 'Too many attempts. Please try again later.' },
    }),
  };
}
