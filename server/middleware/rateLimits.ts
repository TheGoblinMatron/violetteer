import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { minutesLabel, rateLimits } from '../../shared/limits.ts';
import { authenticatedUser } from '../lib/auth-helpers.ts';

type Rule = { limit: number; windowMs: number };
const standardHeaders = { standardHeaders: true, legacyHeaders: false } as const;

function byAddress(rule: Rule) {
  return rateLimit({
    ...rule,
    keyGenerator: (req) => {
      const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
      return ipKeyGenerator(
        ip.replace(/^\[([^\]]+)\]:\d+$/, '$1').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1'),
      );
    },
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
    hosted: byTester(rateLimits.hosted),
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
