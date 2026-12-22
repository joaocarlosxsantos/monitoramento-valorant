import 'server-only';
import { neon } from '@neondatabase/serverless';
import { sql } from 'drizzle-orm';
import { drizzle, type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { getServerEnv, isDatabaseConfigured } from '@/lib/env';
import * as schema from './schema';

export type AppDatabase = NeonHttpDatabase<typeof schema>;

let cachedDb: AppDatabase | null = null;
let cachedUrl: string | null = null;

export function getDb(): AppDatabase | null {
  if (!isDatabaseConfigured()) {
    return null;
  }

  const { DATABASE_URL } = getServerEnv();
  if (cachedDb && cachedUrl === DATABASE_URL) {
    return cachedDb;
  }

  const client = neon(DATABASE_URL);
  cachedDb = drizzle(client, { schema });
  cachedUrl = DATABASE_URL;
  return cachedDb;
}

export async function checkDatabaseHealth(): Promise<'up' | 'down' | 'unconfigured'> {
  const db = getDb();
  if (!db) return 'unconfigured';

  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('DB health check timeout')), 2000),
    );
    await Promise.race([db.execute(sql`SELECT 1`), timeout]);
    return 'up';
  } catch {
    return 'down';
  }
}
