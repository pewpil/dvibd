import { z } from "zod";

const DEFAULTS = {
  DATABASE_URL: "postgresql://dvibd:dvibd@localhost:3001/dvibd",
  JWT_SECRET: "social-dev-secret-change-me",
} as const;

const MIN_PRODUCTION_JWT_SECRET_LENGTH: number = 32;

const envSchema = z.object({
  DATABASE_URL: z.url(),
  JWT_SECRET: z.string().min(16, "JWT_SECRET must be at least 16 characters"),
});

const isLocalRun: boolean = process.env.LOCAL_ENV === "1";
const isHostedRuntime: boolean =
  process.env.NETLIFY === "true" ||
  process.env.AWS_LAMBDA_FUNCTION_NAME !== undefined;

if (isLocalRun && isHostedRuntime) {
  throw new Error("LOCAL_ENV=1 must not be used in a hosted runtime");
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

const parsedEnv = envSchema.parse({
  DATABASE_URL: resolveEnv("DATABASE_URL"),
  JWT_SECRET: resolveEnv("JWT_SECRET"),
});

if (!isLocalRun) {
  if (parsedEnv.JWT_SECRET.length < MIN_PRODUCTION_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be at least ${MIN_PRODUCTION_JWT_SECRET_LENGTH} characters outside local mode`,
    );
  }
  if (parsedEnv.JWT_SECRET === DEFAULTS.JWT_SECRET) {
    throw new Error("JWT_SECRET must not be the committed dev default");
  }
}

export const config = {
  databaseUrl: parsedEnv.DATABASE_URL,
  jwtSecret: parsedEnv.JWT_SECRET,
};
