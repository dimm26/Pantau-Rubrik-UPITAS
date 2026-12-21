import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function shouldUseSsl(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return false;
  return true;
}

function normalizeDatabaseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned) return null;
  if (
    cleaned.includes('USER:PASSWORD@HOST') ||
    cleaned.includes('[YOUR-PASSWORD]') ||
    cleaned.includes('MY_DATABASE_URL')
  ) {
    return null;
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      return null;
    }
    if (!parsed.hostname) return null;
    return cleaned;
  } catch {
    return null;
  }
}

export const createPool = () => {
  if (!global._postgresPool) {
    const hasCloudSql = Boolean(
      process.env['SQL_HOST'] &&
        process.env['SQL_USER'] &&
        process.env['SQL_PASSWORD'] &&
        process.env['SQL_DB_NAME'],
    );

    const rawExternalUrl =
      process.env['DATABASE_URL'] ||
      process.env['POSTGRES_URL'] ||
      process.env['POSTGRES_PRISMA_URL'];
    const validExternalUrl = normalizeDatabaseUrl(rawExternalUrl);

    // On Vercel (or when Cloud SQL env vars are absent), use external PostgreSQL URL.
    // Inside AI Studio (where managed Cloud SQL vars are injected), keep using Cloud SQL
    // so placeholder/malformed DATABASE_URL secrets never break the preview app.
    if (process.env['VERCEL'] || !hasCloudSql) {
      if (validExternalUrl) {
        global._postgresPool = new Pool({
          connectionString: validExternalUrl,
          ssl: shouldUseSsl(validExternalUrl) ? { rejectUnauthorized: false } : false,
          max: process.env['VERCEL'] ? 5 : 10,
          connectionTimeoutMillis: 15000,
        });
      } else {
        throw new Error(
          'DATABASE_URL tidak valid atau belum diatur. Gunakan format postgresql://user:password@host:port/database (pastikan mengganti [YOUR-PASSWORD] dan encode karakter khusus).',
        );
      }
    } else {
      global._postgresPool = new Pool({
        host: process.env['SQL_HOST'],
        user: process.env['SQL_USER'],
        password: process.env['SQL_PASSWORD'],
        database: process.env['SQL_DB_NAME'],
        max: 10,
        connectionTimeoutMillis: 15000,
      });
    }

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
