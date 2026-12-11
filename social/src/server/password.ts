import "server-only";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { prisma } from "./db";

/**
 * Password hashing and verification.
 *
 * New hashes use `scrypt` through `node:crypto` and are stored as:
 *
 *     scrypt$N$r$p$<salt base64>$<hash base64>
 *
 * Existing bcrypt hashes (`$2a$`, `$2b$`, `$2y$`) are verified against
 * pgcrypto's `crypt()` with a parameterized query. PostgreSQL's pgcrypto
 * understands `$2a$` (and `$2x$`) but rejects the `$2b$`/`$2y$` markers, so
 * those markers are rewritten to `$2a$` for the check. The algorithms are
 * identical for ASCII passwords; a successful bcrypt check is reported by
 * `needsRehash` so the caller can upgrade the row to scrypt.
 */

const SCRYPT_N: number = 16384;
const SCRYPT_R: number = 8;
const SCRYPT_P: number = 1;
const SCRYPT_KEY_LENGTH: number = 64;
const SCRYPT_SALT_LENGTH: number = 16;
const SCRYPT_SCHEME: string = "scrypt";
const MAX_SCRYPT_MEMORY_BYTES: number = 256 * 1024 * 1024;
const BCRYPT_PREFIXES: readonly string[] = ["$2a$", "$2b$", "$2y$"];

interface ScryptHash {
  cost: number;
  blockSize: number;
  parallelism: number;
  salt: Buffer;
  hash: Buffer;
}

interface CryptResult {
  ok: boolean | null;
}

function deriveKey(
  password: string,
  salt: Buffer,
  cost: number,
  blockSize: number,
  parallelism: number,
  keyLength: number,
): Promise<Buffer> {
  const maxmem: number = Math.max(
    32 * 1024 * 1024,
    256 * cost * blockSize,
  );
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      salt,
      keyLength,
      { N: cost, r: blockSize, p: parallelism, maxmem },
      (error: Error | null, derivedKey: Buffer) => {
        if (error !== null) {
          reject(error);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

function isPowerOfTwo(value: number): boolean {
  return value >= 2 && (value & (value - 1)) === 0;
}

function parseScryptHash(stored: string): ScryptHash | null {
  const parts: string[] = stored.split("$");
  if (parts.length !== 6 || parts[0] !== SCRYPT_SCHEME) {
    return null;
  }
  const cost: number = Number(parts[1]);
  const blockSize: number = Number(parts[2]);
  const parallelism: number = Number(parts[3]);
  if (
    !isPowerOfTwo(cost) ||
    !Number.isInteger(blockSize) ||
    blockSize < 1 ||
    blockSize > 64 ||
    !Number.isInteger(parallelism) ||
    parallelism < 1 ||
    parallelism > 16
  ) {
    return null;
  }
  if (128 * cost * blockSize > MAX_SCRYPT_MEMORY_BYTES) {
    return null;
  }
  const salt: Buffer = Buffer.from(parts[4] ?? "", "base64");
  const hash: Buffer = Buffer.from(parts[5] ?? "", "base64");
  if (salt.length < 8 || hash.length < 16 || hash.length > 1024) {
    return null;
  }
  return { cost, blockSize, parallelism, salt, hash };
}

function isBcryptHash(stored: string): boolean {
  return BCRYPT_PREFIXES.some((prefix: string) => stored.startsWith(prefix));
}

/**
 * pgcrypto only accepts the `$2a$` and `$2x$` bcrypt markers. `$2b$` and
 * `$2y$` are the same bcrypt for ASCII passwords, so rewrite the marker.
 */
function toPgCryptHash(stored: string): string {
  if (stored.startsWith("$2b$") || stored.startsWith("$2y$")) {
    return `$2a$${stored.slice(4)}`;
  }
  return stored;
}

async function verifyBcrypt(
  password: string,
  stored: string,
): Promise<boolean> {
  const candidate: string = toPgCryptHash(stored);
  try {
    // Every value is a bound parameter: the password never reaches the SQL text.
    const rows: CryptResult[] = await prisma.$queryRaw<CryptResult[]>`
      SELECT crypt(${password}, ${candidate}) = ${candidate} AS ok
    `;
    return rows[0]?.ok === true;
  } catch {
    // A missing pgcrypto extension, an unsupported hash, or a connection
    // failure all mean the legacy hash cannot be verified.
    return false;
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt: Buffer = randomBytes(SCRYPT_SALT_LENGTH);
  const hash: Buffer = await deriveKey(
    password,
    salt,
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    SCRYPT_KEY_LENGTH,
  );
  return [
    SCRYPT_SCHEME,
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString("base64"),
    hash.toString("base64"),
  ].join("$");
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  if (stored.startsWith(`${SCRYPT_SCHEME}$`)) {
    const parsed: ScryptHash | null = parseScryptHash(stored);
    if (parsed === null) {
      return false;
    }
    try {
      const derived: Buffer = await deriveKey(
        password,
        parsed.salt,
        parsed.cost,
        parsed.blockSize,
        parsed.parallelism,
        parsed.hash.length,
      );
      if (derived.length !== parsed.hash.length) {
        return false;
      }
      return timingSafeEqual(derived, parsed.hash);
    } catch {
      return false;
    }
  }
  if (isBcryptHash(stored)) {
    return verifyBcrypt(password, stored);
  }
  return false;
}

/**
 * True when a verified hash should be upgraded to the current scrypt
 * parameters. The auth flow performs the update; verification itself never
 * writes to the database.
 */
export function needsRehash(stored: string): boolean {
  const parsed: ScryptHash | null = parseScryptHash(stored);
  if (parsed === null) {
    return true;
  }
  return (
    parsed.cost !== SCRYPT_N ||
    parsed.blockSize !== SCRYPT_R ||
    parsed.parallelism !== SCRYPT_P ||
    parsed.hash.length !== SCRYPT_KEY_LENGTH
  );
}
