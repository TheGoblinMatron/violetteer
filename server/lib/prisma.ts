import { identityToken, postgresResource } from './identity.ts';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { databaseUrl } from '../../prisma/database-url.ts';

// Avoid falling back to the driver's local PostgreSQL defaults.
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const schema = new URL(databaseUrl).searchParams.get('schema') || 'public';
const target = new URL(databaseUrl);
// pg calls the password provider for each new connection, including after token expiry.
const config =
  target.hostname.endsWith('.postgres.database.azure.com') && process.env.NODE_ENV === 'production'
    ? {
        host: target.hostname,
        user: target.username,
        database: target.pathname.slice(1),
        ssl: { rejectUnauthorized: true },
        password: () => identityToken(postgresResource, process.env.MANAGED_IDENTITY_CLIENT_ID),
      }
    : { connectionString: databaseUrl };
const adapter = new PrismaPg({ ...config, max: 5, connectionTimeoutMillis: 8000 }, { schema });

export const prisma = new PrismaClient({ adapter });
