/**
 * Server-project setup: point every test at the disposable
 * `dvibd_message_test` database and at a unique local upload directory, then
 * empty the database before each test.
 *
 * The environment is written BEFORE the app modules are imported: `db.ts`
 * resolves the URL and builds the Prisma client at module init, and
 * `storage.ts` resolves the upload root through the live env stub. Tests
 * create their own fixtures; the truncate only clears what the previous test
 * left behind.
 *
 * The database is disposable, but the guard is deliberately strict: the
 * truncate refuses to run unless `DATABASE_URL` is exactly the dedicated
 * test URL (which ends in `/dvibd_message_test`), so a stray environment can
 * never empty `dvibd` or `dvibd_test`.
 *
 * `fileParallelism: false` serializes test files inside one Vitest process.
 * A filesystem lock serializes separate test processes too (two `npm test`
 * runs would otherwise truncate each other's fixtures mid-test).
 */
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach } from "vitest";

const TEST_DATABASE_URL: string =
  "postgresql://dvibd:dvibd@127.0.0.1:3001/dvibd_message_test";
const LOCK_PATH: string = join(tmpdir(), "dvibd-message-test-db.lock");
const LOCK_WAIT_MS: number = 120_000;
const LOCK_STALE_MS: number = 90_000;
const LOCK_RETRY_MS: number = 50;
const TEST_UPLOAD_DIR: string = mkdtempSync(
  join(tmpdir(), "dvibd-message-uploads-"),
);

process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.SESSION_SECRET = "message-test-secret-message-test-secret-mess";
process.env.STORAGE_DRIVER = "local";
process.env.UPLOAD_DIR = TEST_UPLOAD_DIR;
delete process.env.LOCAL_ENV;
delete process.env.NETLIFY;
delete process.env.AWS_LAMBDA_FUNCTION_NAME;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.SUPABASE_STORAGE_BUCKET;

interface PrismaLike {
  $executeRawUnsafe(query: string): Promise<number>;
  $queryRawUnsafe<T = unknown>(query: string): Promise<T>;
  $disconnect(): Promise<void>;
}

interface TableRow {
  tablename: string;
}

const prismaReady: Promise<PrismaLike> = import("./db").then(
  (module): PrismaLike => module.prisma,
);

function assertTestDatabase(url: string | undefined): void {
  if (url === undefined || !url.endsWith("/dvibd_message_test")) {
    throw new Error(
      "Refusing to truncate: DATABASE_URL must end in /dvibd_message_test. " +
        `Got ${url ?? "undefined"}.`,
    );
  }
  if (url !== TEST_DATABASE_URL) {
    throw new Error(
      "Refusing to truncate: DATABASE_URL is not the dedicated test database.",
    );
  }
}

async function truncatePublicTables(prisma: PrismaLike): Promise<void> {
  assertTestDatabase(process.env.DATABASE_URL);
  const rows: TableRow[] = await prisma.$queryRawUnsafe<TableRow[]>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' " +
      "AND tablename <> '_prisma_migrations' ORDER BY tablename",
  );
  if (rows.length === 0) {
    throw new Error("The test database has no public tables; run migrate deploy.");
  }
  const names: string = rows
    .map((row: TableRow): string => `"${row.tablename.replaceAll('"', '""')}"`)
    .join(", ");
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${names} RESTART IDENTITY CASCADE`,
  );
}

function isErrno(error: unknown, code: string): boolean {
  return (
    error instanceof Error &&
    (error as NodeJS.ErrnoException).code === code
  );
}

async function acquireDatabaseLock(): Promise<void> {
  const startedAt: number = Date.now();
  for (;;) {
    try {
      mkdirSync(LOCK_PATH);
      return;
    } catch (error: unknown) {
      if (!isErrno(error, "EEXIST")) {
        throw error;
      }
      try {
        const ageMs: number = Date.now() - statSync(LOCK_PATH).mtimeMs;
        if (ageMs > LOCK_STALE_MS) {
          rmSync(LOCK_PATH, { recursive: true, force: true });
          continue;
        }
      } catch {
        // The owner released it between the mkdir and the stat; retry.
        continue;
      }
      if (Date.now() - startedAt >= LOCK_WAIT_MS) {
        throw new Error(
          "Timed out waiting for the shared dvibd_message_test lock. " +
            `Another test run is using the database. Remove ${LOCK_PATH} ` +
            "if it is stale.",
        );
      }
      await new Promise<void>((resolve): void => {
        setTimeout(resolve, LOCK_RETRY_MS);
      });
    }
  }
}

function releaseDatabaseLock(): void {
  rmSync(LOCK_PATH, { recursive: true, force: true });
}

beforeAll(async (): Promise<void> => {
  await acquireDatabaseLock();
});

beforeEach(async (): Promise<void> => {
  const prisma: PrismaLike = await prismaReady;
  await truncatePublicTables(prisma);
});

afterAll(async (): Promise<void> => {
  const prisma: PrismaLike = await prismaReady;
  try {
    await prisma.$disconnect();
  } finally {
    releaseDatabaseLock();
    rmSync(TEST_UPLOAD_DIR, { recursive: true, force: true });
  }
});
