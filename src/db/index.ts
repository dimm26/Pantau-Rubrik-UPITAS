import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';

declare global {
  var _postgresPool: Pool | undefined;
  var _drizzleDb: NodePgDatabase<typeof schema> | undefined;
}

function shouldUseSsl(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return false;
  return true;
}

function normalizeDatabaseUrl(raw: string | undefined): {
  url: string | null;
  issue: string | null;
} {
  if (!raw || !raw.trim()) {
    return { url: null, issue: 'DATABASE_URL belum diatur di Environment Variables.' };
  }
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned) {
    return { url: null, issue: 'DATABASE_URL kosong.' };
  }
  if (
    cleaned.includes('USER:PASSWORD@HOST') ||
    cleaned.includes('[YOUR-PASSWORD]') ||
    cleaned.includes('MY_DATABASE_URL')
  ) {
    return {
      url: null,
      issue:
        'DATABASE_URL masih berisi teks placeholder (seperti [YOUR-PASSWORD]). Ganti dengan password database asli.',
    };
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      return {
        url: null,
        issue:
          'DATABASE_URL harus diawali postgresql:// (bukan https://). Gunakan link Session pooler dari Supabase.',
      };
    }
    if (!parsed.hostname) {
      return { url: null, issue: 'Host pada DATABASE_URL tidak valid.' };
    }
    return { url: cleaned, issue: null };
  } catch {
    return {
      url: null,
      issue:
        'Format DATABASE_URL tidak valid. Pastikan tidak ada spasi atau simbol khusus (@, #, %, /) tanpa URL-encoding pada password.',
    };
  }
}

export function getDbConfigStatus(): { ok: boolean; mode: 'cloudsql' | 'database_url' | 'missing'; issue: string | null } {
  const hasCloudSql = Boolean(
    process.env['SQL_HOST'] &&
      process.env['SQL_USER'] &&
      process.env['SQL_PASSWORD'] &&
      process.env['SQL_DB_NAME'],
  );

  if (!process.env['VERCEL'] && hasCloudSql) {
    return { ok: true, mode: 'cloudsql', issue: null };
  }

  const rawExternalUrl =
    process.env['DATABASE_URL'] ||
    process.env['POSTGRES_URL'] ||
    process.env['POSTGRES_PRISMA_URL'];
  const { url, issue } = normalizeDatabaseUrl(rawExternalUrl);
  if (url) {
    return { ok: true, mode: 'database_url', issue: null };
  }
  return { ok: false, mode: 'missing', issue: issue || 'DATABASE_URL tidak valid.' };
}

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    const hasCloudSql = Boolean(
      process.env['SQL_HOST'] &&
        process.env['SQL_USER'] &&
        process.env['SQL_PASSWORD'] &&
        process.env['SQL_DB_NAME'],
    );

    if (process.env['VERCEL'] || !hasCloudSql) {
      const rawExternalUrl =
        process.env['DATABASE_URL'] ||
        process.env['POSTGRES_URL'] ||
        process.env['POSTGRES_PRISMA_URL'];
      const { url, issue } = normalizeDatabaseUrl(rawExternalUrl);
      if (!url) {
        throw new Error(issue || 'DATABASE_URL tidak valid atau belum diatur.');
      }
      global._postgresPool = new Pool({
        connectionString: url,
        ssl: shouldUseSsl(url) ? { rejectUnauthorized: false } : false,
        max: process.env['VERCEL'] ? 5 : 10,
        connectionTimeoutMillis: 15000,
      });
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

function getDbInstance(): NodePgDatabase<typeof schema> {
  if (!global._drizzleDb) {
    global._drizzleDb = drizzle(createPool(), { schema });
  }
  return global._drizzleDb;
}

// Lazy proxy prevents serverless import-time crashes when DATABASE_URL is missing or malformed,
// allowing Express route handlers to return clear JSON errors instead of opaque 500 text pages.
export const db = new Proxy({} as NodePgDatabase<typeof schema>, {
  get(_target, prop, receiver) {
    const instance = getDbInstance();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});
