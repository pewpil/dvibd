import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import { config } from "./config.ts";
import routes from "./routes/routes.ts";

const app: Hono = new Hono();

app.use(logger());
app.use(
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
    xContentTypeOptions: "nosniff",
    xFrameOptions: "DENY",
    referrerPolicy: "strict-origin-when-cross-origin",
    permissionsPolicy: {
      accelerometer: false,
      camera: false,
      geolocation: false,
      gyroscope: false,
      magnetometer: false,
      microphone: false,
      payment: false,
      usb: false,
    },
    strictTransportSecurity: "max-age=31536000; includeSubDomains",
  }),
);
app.use("/*", cors({ origin: config.corsOrigin, credentials: true }));
app.route("/", routes);

// GET /health
app.get("/health", (c) =>
  c.json({
    name: "dvibd api",
    version: "0.0.1",
  }));

export default app;
