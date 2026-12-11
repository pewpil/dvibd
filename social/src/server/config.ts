import "server-only";
import { env } from "virtual:solid-env/server";

export const LOCAL_DATABASE_URL: string =
  "postgresql://dvibd:dvibd@127.0.0.1:3001/dvibd";

export function resolveDatabaseUrl(): string {
  if (process.env.LOCAL_ENV === "1") {
    // LOCAL_ENV is a local-development switch. On a hosted platform it would
    // silently point the app at the localhost database, so refuse it instead.
    const hosted: boolean =
      process.env.NETLIFY === "true" ||
      process.env.AWS_LAMBDA_FUNCTION_NAME !== undefined;
    if (hosted) {
      throw new Error(
        "LOCAL_ENV=1 is not allowed on a hosted deployment (Netlify/Lambda) " +
          "because it selects the localhost database. Unset LOCAL_ENV and " +
          "configure DATABASE_URL in the app's environment settings.",
      );
    }
    return LOCAL_DATABASE_URL;
  }
  const databaseUrl: string | undefined = env.DATABASE_URL;
  if (databaseUrl === undefined || databaseUrl.trim() === "") {
    throw new Error(
      "DATABASE_URL is required for this deployment (Netlify production) " +
        "and was not set. Configure it in the app's environment settings; " +
        "local runs use LOCAL_ENV=1 and the built-in localhost default.",
    );
  }
  return databaseUrl;
}
