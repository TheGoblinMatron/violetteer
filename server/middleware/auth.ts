import { writeLimit } from './rateLimits.ts';
import { fromNodeHeaders } from 'better-auth/node';
import type { RequestHandler } from 'express';

type AuthSession = typeof auth.$Infer.Session;
declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthSession['user'];
    session?: AuthSession['session'];
    fullCatalog?: boolean;
  }
}

/**
 * Authentication Middleware
 *
 * This middleware checks if a user is logged in by verifying their session
 * with Better Auth. It's used to protect routes that require authentication.
 *
 * HOW IT WORKS:
 * 1. Browser sends session cookie with the request
 * 2. We pass request headers to Better Auth
 * 3. Better Auth looks up the session in the database
 * 4. If valid, we get back the user data and attach it to req.user
 * 5. If invalid/expired, we return 401 Unauthorized
 */

import { auth } from '../lib/auth.ts';
import { canCurateArchive, canEditCatalogPlant } from '../lib/auth-helpers.ts';

/**
 * requireAuth - Middleware that blocks unauthenticated requests
 *
 * Use this for routes that MUST have a logged-in user:
 *   app.get('/api/lists', requireAuth, async (req, res) => { ... })
 *
 * After this middleware runs, you can access:
 *   req.user - The authenticated user object
 *   req.session - The session object
 */
export const requireAuth: RequestHandler = async (req, res, next) => {
  try {
    // Get session from Better Auth using the request headers (which include cookies)
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session?.user?.id) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Attach user and session to request for use in route handlers
    req.user = session.user;
    req.session = session.session;

    req.fullCatalog = session.catalog.full;

    // Optional client precondition. A stale tab cannot apply a response (or
    // write) under the wrong session. Never use this header to grant access.
    const scope = req.get('X-Catalog-Scope');
    if (scope && scope !== `${req.session.id}/${req.fullCatalog}`) {
      return res.status(409).json({ error: 'Session or catalog access changed' });
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return writeLimit(req, res, next);
    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    return res.status(401).json({ error: 'Authentication failed' });
  }
};

/**
 * optionalAuth - Middleware that populates req.user if logged in, but doesn't block
 */
export const optionalAuth: RequestHandler = async (req, res, next) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (session) {
      req.user = session.user;
      req.session = session.session;
    }

    next();
  } catch {
    // Don't fail on auth errors - just continue without user
    next();
  }
};

function requirePermission(allowed: (user: AuthSession['user']) => boolean): RequestHandler[] {
  return [
    requireAuth,
    (req, res, next) => {
      if (!req.user || !allowed(req.user)) return res.status(403).json({ error: 'Forbidden' });
      next();
    },
  ];
}

export const requireAdmin = requirePermission(canCurateArchive);
export const requireCatalogEditor = requirePermission(canEditCatalogPlant);
