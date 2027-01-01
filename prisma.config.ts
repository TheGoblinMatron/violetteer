import { defineConfig } from 'prisma/config';
import { databaseUrl } from './prisma/database-url.ts';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node prisma/seed.ts',
  },
  // Allow client generation on a fresh checkout without database credentials.
  datasource: { url: databaseUrl },
});
