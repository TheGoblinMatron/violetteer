import { existsSync } from 'node:fs';
import { env, loadEnvFile } from 'node:process';

// Prisma 7 no longer loads .env for the CLI or standalone scripts.
if (existsSync('.env')) loadEnvFile();

export const databaseUrl = env.DATABASE_URL;
