import type { StartMiddleware } from "@solidjs/vite-plugin";
import { createAPIHandler } from "filesystem-routing/api";
import routes from "virtual:file-routes";

import { securityHeaders } from "./server/securityHeaders";

export default [
  securityHeaders,
  createAPIHandler(routes),
] satisfies StartMiddleware[];
