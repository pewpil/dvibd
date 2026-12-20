import type { StartMiddleware } from "@solidjs/vite-plugin";
import { createAPIHandler } from "filesystem-routing/api";
import routes from "virtual:file-routes";

// No API routes, sessions, or security-headers middleware yet; the flowchart
// reader uses a server query. Security headers and session/API middleware
// arrive with the first API route.
export default [createAPIHandler(routes)] satisfies StartMiddleware[];
