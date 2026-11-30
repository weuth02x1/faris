import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

export type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

export type Database = {
  query: Query;
  transaction: <T>(fn: (query: Query) => Promise<T>) => Promise<T>;
};

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
let pool: pg.Pool | undefined;
let local: Promise<PGlite> | undefined;

function migrationsDir() {
  // The published function is bundled as CommonJS, where import.meta.url is empty.
  // Reading it at load time crashed every API route before a JSON reply could be sent.
  let metaUrl = "";
  try {
    metaUrl = import.meta.url || "";
  } catch {
    metaUrl = "";
  }
  if (metaUrl) return path.join(path.dirname(fileURLToPath(metaUrl)), "../migrations");
  return path.join(process.cwd(), "migrations");
}

function postgresPool() {
  if (!pool) {
    pool = new pg.Pool({ connectionString: databaseUrl, max: 5 });
    pool.on("error", () => undefined);
  }
  return pool;
}

export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return shared().query<T>(text, params);
}

export function shared(): Database {
  return {
    query: queryShared,
    transaction: transactionShared,
  };
}

async function queryShared<T>(text: string, params: unknown[] = []): Promise<T[]> {
  if (databaseUrl !== "") {
    return (await postgresPool().query(text, params)).rows as T[];
  }
  const db = await localDatabase();
  return (await db.query<T>(text, params)).rows;
}

async function transactionShared<T>(fn: (query: Query) => Promise<T>): Promise<T> {
  if (databaseUrl !== "") {
    const client = await postgresPool().connect();
    const query: Query = async <T>(text: string, params: unknown[] = []) => (await client.query(text, params)).rows as T[];
    try {
      await client.query("begin");
      const result = await fn(query);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }
  const db = await localDatabase();
  const query: Query = async <T>(text: string, params: unknown[] = []) => (await db.query(text, params)).rows as T[];
  await db.exec("begin");
  try {
    const result = await fn(query);
    await db.exec("commit");
    return result;
  } catch (error) {
    await db.exec("rollback");
    throw error;
  }
}

async function localDatabase() {
  local ??= startLocal().catch((error: unknown) => {
    local = undefined;
    throw error;
  });
  return local;
}

async function startLocal() {
  const db = new PGlite();
  await applyMigrations(async (script) => {
    await db.exec(script);
  });
  return db;
}

async function applyMigrations(run: (script: string) => Promise<void>) {
  const files = (await readdir(migrationsDir()).catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) {
    await run(await readFile(path.join(migrationsDir(), file), "utf8"));
  }
}

export async function createTestDatabase(): Promise<Database> {
  const db = new PGlite();
  await applyMigrations(async (script) => {
    await db.exec(script);
  });
  const query: Query = async <T>(text: string, params: unknown[] = []) => (await db.query(text, params)).rows as T[];
  return {
    query,
    transaction: async (fn) => {
      await db.exec("begin");
      try {
        const result = await fn(query);
        await db.exec("commit");
        return result;
      } catch (error) {
        await db.exec("rollback");
        throw error;
      }
    },
  };
}
