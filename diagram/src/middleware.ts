import type { StartMiddleware } from "@solidjs/vite-plugin";
import { createAPIHandler } from "filesystem-routing/api";
import routes from "virtual:file-routes";

// Menu-only pass: no API routes or sessions yet. Security headers and
// session/API middleware arrive with the first API route/server behavior.
export default [createAPIHandler(routes)] satisfies StartMiddleware[];
