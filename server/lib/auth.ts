/**
 * Better Auth Configuration
 *
 * This file sets up Better Auth with the Prisma adapter to store
 * users and sessions in your PostgreSQL database.
 *
 * KEY CONCEPTS:
 *
 * 1. betterAuth() - The main configuration function that creates the auth instance
 *
 * 2. prismaAdapter - Connects Better Auth to your existing Prisma/PostgreSQL setup
 *    This means User and Session tables live alongside your Plant, List tables
 *
 * 3. emailAndPassword - Enables traditional email + password authentication
 *    Better Auth handles password hashing (bcrypt) automatically
 *
 * 4. trustedOrigins - CORS-like setting that specifies which frontend URLs
 *    are allowed to make authentication requests
 */

import { reserveMail } from './mailBudget.ts';
import { textLimits } from '../../shared/limits.ts';
import { getAuthenticatorName, passkey } from '@better-auth/passkey';
import { issueStagingGrant } from './staging-grant.ts';
import { customSession } from 'better-auth/plugins';
import { canResetPreviewAccounts, catalogAccess } from './auth-helpers.ts';
import { APIError } from 'better-auth/api';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { prisma } from './prisma.ts';
import { sendPasswordReset, sendVerificationEmail } from './email.ts';

// Vite and Azure App Service expose /api on the UI origin.
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
const BASE_URL = process.env.BETTER_AUTH_URL || FRONTEND_URL;

const userOptions = {
  // Include custom user fields in session
  // By default, Better Auth only returns: id, email, name, image, emailVerified
  // We need isAdmin to be available on the frontend for authorization checks
  user: {
    additionalFields: {
      isAdmin: {
        type: 'boolean',
        input: false,
        defaultValue: false,
      },
    },
  },
} as const;

// Profile images must go through the authenticated image processor.
async function validateAccountFields(user: { name?: string; image?: string | null }) {
  if (user.image != null || (user.name?.length ?? 0) > textLimits.short)
    throw new APIError('BAD_REQUEST', {
      message: `Use a name up to ${textLimits.short} characters and upload your avatar in Settings.`,
    });
}

export const auth = betterAuth({
  ...userOptions,
  // The canonical URL where this auth instance is reachable. Used to
  // build absolute reset/verify links in emails. Required for prod
  // deployments — better-auth warns if absent.
  baseURL: BASE_URL,
  ...(process.env.NODE_ENV !== 'production' &&
    process.env.DEV_COOKIE_PREFIX && {
      advanced: { cookiePrefix: process.env.DEV_COOKIE_PREFIX },
    }),

  // Database configuration - uses your existing Prisma setup
  database: prismaAdapter(prisma, {
    provider: 'postgresql',
  }),

  plugins: [
    passkey({
      rpName: 'Violetteer',
      registration: {
        afterVerification: ({ verification }) => ({
          name: getAuthenticatorName(verification.registrationInfo?.aaguid),
        }),
      },
      rpID: new URL(FRONTEND_URL).hostname,
      origin: new URL(FRONTEND_URL).origin,
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    }),
    customSession(
      async ({ user, session }) => ({
        user,
        session,
        catalog: await catalogAccess(prisma, user.id),
        canResetPreviewAccounts: canResetPreviewAccounts(user),
        firstClassClaimsEnabled: Boolean(process.env.FIRST_CLASS_POWER_FILE),
      }),
      userOptions,
    ),
  ],

  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          await validateAccountFields(user);
          if ((await prisma.registrationPolicy.findUniqueOrThrow({ where: { id: 1 } })).paused)
            throw new APIError('SERVICE_UNAVAILABLE', { message: 'Registration is temporarily paused.' });
        },
      },
      update: { before: validateAccountFields },
    },
    session: {
      create: {
        before: async (session) => {
          const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { suspendedAt: true },
          });
          if (!user || user.suspendedAt)
            throw new APIError('FORBIDDEN', {
              message: 'Sign-in is unavailable for this account. Contact support.',
            });
        },
        after: async (session) => issueStagingGrant(prisma, session.userId, process.env),
      },
    },
  },

  // Enable email/password authentication
  emailAndPassword: {
    enabled: true,
    // Users must verify their email before they can sign in.
    requireEmailVerification: true,
    // Wire up password reset — called when a user submits the
    // forgot-password form. The `url` is a one-time reset link
    // valid for ~1 hour (better-auth's default).
    sendResetPassword: async ({ user, url }) => {
      if (!(await reserveMail(prisma, user.email, 'reset'))) return;
      await sendPasswordReset({ to: user.email, resetUrl: url, user });
    },
  },

  // Always send verification back to the configured frontend. Carry only
  // the app's login destination through the provider's callback.
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    // PostgreSQL creates Wishlist immediately. Provision the removable collection
    // once, before verification succeeds, so a failed write can be retried.
    beforeEmailVerification: async ({ id }) => {
      await prisma.list.createMany({
        data: [
          {
            userId: id,
            name: 'My Collection',
            description: 'African violets I currently own',
            color: '#4CAF50',
          },
        ],
        skipDuplicates: true,
      });
    },
    sendVerificationEmail: async ({ user, url }) => {
      if (!(await reserveMail(prisma, user.email, 'verification'))) return;
      const verify = new URL(url);
      const callback = new URL('/email-verified', FRONTEND_URL);
      const requested = new URL(verify.searchParams.get('callbackURL') || '/', FRONTEND_URL);
      const login = requested.searchParams.get('login');
      if (requested.origin === callback.origin && requested.pathname === callback.pathname && login) {
        callback.searchParams.set('login', login);
      }
      verify.searchParams.set('callbackURL', callback.href);
      await sendVerificationEmail({ to: user.email, verifyUrl: verify.href, user });
    },
  },

  // Frontend URLs that are allowed to make auth requests.
  // Add prod frontend origin via FRONTEND_URL env var when deploying.
  trustedOrigins: [FRONTEND_URL],

  // Session configuration
  session: {
    // How long until the session expires (7 days)
    expiresIn: 60 * 60 * 24 * 7,
    // How often to refresh the session (1 day)
    updateAge: 60 * 60 * 24,
    // Revalidate revoked sessions and administrative privileges immediately.
    cookieCache: { enabled: false },
  },
});
