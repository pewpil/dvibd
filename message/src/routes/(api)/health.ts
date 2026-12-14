import type { APIHandler } from "filesystem-routing/api";

export const GET: APIHandler = () =>
  Response.json({ app: "message", status: "ok" });
