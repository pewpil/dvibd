import { env } from "virtual:solid-env/server";

export const LOCAL_DATABASE_URL: string =
  "postgresql://dvibd:dvibd@127.0.0.1:3001/dvibd";

export function resolveDatabaseUrl(): string {
  if (process.env.LOCAL_ENV === "1") {
    return LOCAL_DATABASE_URL;
  }
  return env.DATABASE_URL ?? LOCAL_DATABASE_URL;
}
