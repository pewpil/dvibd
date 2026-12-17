import { z } from "zod";

const MIN_SECRET_LENGTH: number = 32;

/**
 * SESSION_SECRET is a comma-separated rotation list, newest first. The first
 * entry signs, every entry verifies, so each entry must be strong on its own.
 * The error names the position only; it never echoes the secret.
 */
const sessionSecretSchema = z.string().superRefine((value, ctx) => {
  const entries: string[] = value
    .split(",")
    .map((entry: string) => entry.trim())
    .filter((entry: string) => entry.length > 0);
  if (entries.length === 0) {
    ctx.addIssue({
      code: "custom",
      message:
        "SESSION_SECRET is not set; provide at least one 32+ character secret",
    });
    return;
  }
  entries.forEach((entry: string, index: number) => {
    if (entry.length < MIN_SECRET_LENGTH) {
      ctx.addIssue({
        code: "custom",
        message: `SESSION_SECRET entry ${index + 1} must be at least ${MIN_SECRET_LENGTH} characters`,
      });
    }
  });
});

export default {
  server: {
    SESSION_SECRET: sessionSecretSchema,
    DATABASE_URL: z.url().optional(),
  },
  client: {
    VITE_APP_NAME: z.string().min(1).default("dvibd"),
    VITE_SOCIAL_URL: z.url().default("http://localhost:3002"),
    VITE_MESSAGE_URL: z.url().default("http://localhost:3003"),
  },
};
