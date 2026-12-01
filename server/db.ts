import type pg from "pg";

export type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

export type Database = {
  query: Query;
  transaction: <T>(fn: (query: Query) => Promise<T>) => Promise<T>;
};

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
let pool: pg.Pool | undefined;

type LocalDb = {
  exec: (script: string) => Promise<unknown>;
  query: <T>(text: string, params?: unknown[]) => Promise<{ rows: T[] }>;
};

let local: Promise<LocalDb> | undefined;
let pgClient: Promise<typeof import("pg").default> | undefined;

function guardRuntime() {
  const nav = globalThis.navigator as { userAgent?: string } | undefined;
  if (nav && typeof nav.userAgent === "string") return;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "Node" } });
}

function loadPg() {
  guardRuntime();
  pgClient ??= import("pg").then((mod) => mod.default);
  return pgClient;
}

function poolOptions(connectionString: string): pg.PoolConfig {
  const options: pg.PoolConfig = { connectionString, max: 5 };
  try {
    const host = new URL(connectionString).hostname;
    // The pooler certificate chain is not in Node's public trust store.
    if (host.endsWith(".supabase.co") || host.endsWith(".supabase.com")) options.ssl = { rejectUnauthorized: false };
  } catch {
    return options;
  }
  return options;
}

async function postgresPool() {
  if (!pool) {
    const pg = await loadPg();
    pool = new pg.Pool(poolOptions(databaseUrl));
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
    return (await (await postgresPool()).query(text, params)).rows as T[];
  }
  const db = await localDatabase();
  return (await db.query<T>(text, params)).rows;
}

async function transactionShared<T>(fn: (query: Query) => Promise<T>): Promise<T> {
  if (databaseUrl !== "") {
    const client = await (await postgresPool()).connect();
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
  const query: Query = async <T>(text: string, params: unknown[] = []) => (await db.query<T>(text, params)).rows as T[];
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

async function openLocal(): Promise<LocalDb> {
  const { createRequire } = await import("node:module");
  const { join } = await import("node:path");
  const require = createRequire(join(process.cwd(), "package.json"));
  const loaded = require(["@electric-sql", "pglite"].join("/")) as { PGlite: new () => LocalDb };
  return new loaded.PGlite();
}

async function migrationsDir() {
  const { join } = await import("node:path");
  return join(process.cwd(), "migrations");
}

async function startLocal() {
  const db = await openLocal();
  await applyMigrations(async (script) => {
    await db.exec(script);
  });
  return db;
}

async function applyMigrations(run: (script: string) => Promise<void>) {
  const { readdir, readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const dir = await migrationsDir();
  const files = (await readdir(dir).catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
  for (const file of files) {
    await run(await readFile(join(dir, file), "utf8"));
  }
}

export async function createTestDatabase(): Promise<Database> {
  const db = await openLocal();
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
