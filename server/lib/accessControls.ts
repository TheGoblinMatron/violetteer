import type { PrismaClient } from '@prisma/client';
import type { Express, RequestHandler } from 'express';
import { authenticatedUser, canManageAccess } from './auth-helpers.ts';
import { rateLimits } from '../../shared/limits.ts';

export function registerAccessControls(app: Express, db: PrismaClient, requireAdmin: RequestHandler[]) {
  const path = '/api/admin/access';
  const authorize: RequestHandler = (req, res, next) => {
    if (!canManageAccess(authenticatedUser(req))) return res.sendStatus(403);
    if (
      req.method !== 'GET' &&
      (!req.is('application/json') ||
        req.get('origin') !== (process.env.FRONTEND_URL || 'http://localhost:5173'))
    )
      return res.sendStatus(403);
    next();
  };
  const admin = [...requireAdmin, authorize];

  app.get(path, ...admin, async (_req, res) => {
    const [policy, mail] = await Promise.all([
      db.registrationPolicy.findUniqueOrThrow({ where: { id: 1 } }),
      db.mailAttempt.count({ where: { createdAt: { gt: new Date(Date.now() - rateLimits.mail.windowMs) } } }),
    ]);
    res.json({ paused: policy.paused, revision: policy.revision, mail });
  });
  app.post(path + '/registration', ...admin, async (req, res) => {
    const { paused, revision } = req.body ?? {};
    if (typeof paused !== 'boolean' || !Number.isSafeInteger(revision)) return res.sendStatus(400);
    const changed = await db.$transaction(async (tx) => {
      const result = await tx.registrationPolicy.updateMany({
        where: { id: 1, revision, paused: !paused },
        data: { paused, revision: { increment: 1 } },
      });
      if (!result.count) return false;
      await tx.accessChange.create({
        data: { actorId: authenticatedUser(req).id, action: paused ? 'pause' : 'resume' },
      });
      return true;
    });
    if (!changed) return res.sendStatus(412);
    res.json({ paused, revision: revision + 1 });
  });

  // Confirm the immutable ID and current state before changing access.
  app.post(path + '/inspect', ...admin, async (req, res) => {
    const { email } = req.body ?? {};
    if (typeof email !== 'string' || !email.trim()) return res.sendStatus(400);
    const account = await db.user.findUnique({
      where: { email: email.trim().toLowerCase(), isAdmin: false },
      select: { id: true, email: true, suspendedAt: true, updatedAt: true },
    });
    if (!account) return res.sendStatus(404);
    res.json({
      id: account.id,
      email: account.email,
      suspended: !!account.suspendedAt,
      updatedAt: account.updatedAt,
    });
  });
  app.post(path + '/suspension', ...admin, async (req, res) => {
    const { id, email, suspended, updatedAt } = req.body ?? {};
    const actorId = authenticatedUser(req).id;
    if (
      typeof id !== 'string' ||
      id === actorId ||
      typeof email !== 'string' ||
      typeof suspended !== 'boolean' ||
      typeof updatedAt !== 'string' ||
      !Number.isFinite(Date.parse(updatedAt))
    )
      return res.sendStatus(400);
    const changed = await db.$transaction(async (tx) => {
      const result = await tx.user.updateMany({
        where: {
          id,
          email,
          isAdmin: false,
          updatedAt: new Date(updatedAt),
          suspendedAt: suspended ? null : { not: null },
        },
        data: { suspendedAt: suspended ? new Date() : null },
      });
      if (!result.count) return false;
      if (suspended) await tx.session.deleteMany({ where: { userId: id } });
      await tx.accessChange.create({
        data: { actorId, targetId: id, action: suspended ? 'suspend' : 'restore' },
      });
      return true;
    });
    res.sendStatus(changed ? 204 : 412);
  });
}
