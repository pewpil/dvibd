import type { APIHandler } from "filesystem-routing/api";
import { getSessionUser } from "../../../server/auth";
import { noStoreJson } from "../../../server/http";
import type { AuthUser } from "../../../server/user";

// GET /api/auth/session
export const GET: APIHandler = async (): Promise<Response> => {
  const user: AuthUser | null = await getSessionUser();
  return noStoreJson({ user });
};
