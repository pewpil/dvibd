import { z } from "zod";

export default {
  // The menu app has no server-side state yet. Session and database values
  // arrive with persistence; do not add them speculatively.
  server: {},
  client: {
    VITE_APP_NAME: z.string().min(1).default("diagram"),
  },
};
