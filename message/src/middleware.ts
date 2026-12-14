import type { StartMiddleware } from "@solidjs/vite-plugin";
import { createAPIHandler } from "filesystem-routing/api";
import routes from "virtual:file-routes";

import { securityHeaders } from "./server/securityHeaders";

/**
 * The API routes live under the pathless `(api)` group, so the matcher strips
 * the group and serves them at the root paths (`/health`, `/auth/login`, …).
 * Pages get the same treatment from the `(gui)` group.
 */
export const apiHandler = createAPIHandler(routes);

export default [securityHeaders, apiHandler] satisfies StartMiddleware[];
