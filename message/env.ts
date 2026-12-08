import { z } from "zod";

export default {
  server: {
    SESSION_SECRET: z.string().min(32),
    DATABASE_URL: z.url().optional(),
  },
  client: {
    VITE_APP_NAME: z.string().min(1).default("message"),
  },
};
