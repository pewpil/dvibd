import { z } from "zod";

export default {
  server: {
    // Optional override for the local-only diagram source reader's root
    // directory (default: ../docs/diagrams, relative to this app directory).
    // Server-only: it never enters the client bundle. Session and database
    // values arrive with persistence; do not add them speculatively.
    DIAGRAM_DOCS_DIR: z.string().min(1).optional(),
  },
  client: {
    VITE_APP_NAME: z.string().min(1).default("diagram"),
  },
};
