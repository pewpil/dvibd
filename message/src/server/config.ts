import { z } from "zod";

const DEV_JWT_SECRET: string = "message-dev-secret-change-me";
const MIN_JWT_SECRET_LENGTH: number = 32;

const DEFAULTS = {
  DATABASE_URL: "postgresql://dvibd:dvibd@localhost:3001/dvibd",
  JWT_SECRET: DEV_JWT_SECRET,
} as const;

const envSchema = z.object({
  DATABASE_URL: z.url(),
  JWT_SECRET: z.string().min(1),
});

const isLocalRun: boolean = process.env.LOCAL_ENV === "1";
const isHostedRuntime: boolean =
  process.env.NETLIFY === "true" ||
  process.env.AWS_LAMBDA_FUNCTION_NAME !== undefined;

if (isLocalRun && isHostedRuntime) {
  throw new Error("LOCAL_ENV=1 cannot be used in a hosted runtime");
}

function warnAmbientOverride(name: keyof typeof DEFAULTS): void {
  const ambient: string | undefined = process.env[name];
  if (ambient === undefined || ambient === DEFAULTS[name]) {
    return;
  }
  console.warn(
    `LOCAL_ENV=1 locks this localhost run to the dev defaults and ignores ambient ${name}.`,
  );
}

function resolveEnv(name: keyof typeof DEFAULTS): string {
  if (isLocalRun) {
    warnAmbientOverride(name);
    return DEFAULTS[name];
  }
  const value: string | undefined = process.env[name];
  if (value === undefined) {
    throw new Error(`Environment variable ${name} is required when LOCAL_ENV is unset`);
  }
  return value;
}

function resolveJwtSecret(): string {
  const value: string = resolveEnv("JWT_SECRET");
  if (isLocalRun) {
    return value;
  }
  if (value === DEV_JWT_SECRET) {
    throw new Error("JWT_SECRET must not be the committed development default");
  }
  if (value.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error("JWT_SECRET must be at least 32 characters");
  }
  return value;
}

const parsedEnv = envSchema.parse({
  DATABASE_URL: resolveEnv("DATABASE_URL"),
  JWT_SECRET: resolveJwtSecret(),
});

export const config = {
  databaseUrl: parsedEnv.DATABASE_URL,
  jwtSecret: parsedEnv.JWT_SECRET,
};
