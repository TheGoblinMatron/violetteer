import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { databaseUrl } from '../../prisma/database-url.js';

// Avoid falling back to the driver's local PostgreSQL defaults.
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const schema = new URL(databaseUrl).searchParams.get('schema') || 'public';
const adapter = new PrismaPg({ connectionString: databaseUrl, max: 5 }, { schema });

export const prisma = new PrismaClient({ adapter });
