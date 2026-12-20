# dvibd apps

Four apps built on Solid 2.0 Start mode:

| App | Role | Dev port | Directory |
| --- | --- | --- | --- |
| `dvibd` | Marketing and account surface | `3000` | `dvibd/` |
| `social` | Social feed | `3002` | `social/` |
| `message` | Messaging | `3003` | `message/` |
| `diagram` | Diagram library and reader | `3005` | `diagram/` |

## Local services

| Service | Port | Start command |
| --- | --- | --- |
| `dvibd` | `3000` | `cd dvibd && npm run dev` |
| PostgreSQL | `3001` | `cd db && docker compose up -d` |
| `social` | `3002` | `cd social && npm run dev` |
| `message` | `3003` | `cd message && npm run dev` |
| `diagrams` | `3004` | `node scripts/serve-diagrams.mjs` |
| `diagram` | `3005` | `cd diagram && npm run dev` |

`diagrams` on `3004` serves the generated docs; `diagram` on `3005` is the
Solid app.

Control all services with `./exec`:

```bash
./exec on
./exec off
./exec check
./exec on --db --diagrams
./exec on diagram
./exec off --message
./exec mcp check
./exec mcp on --figcraft
./exec mcp off --figcraft
```

With no project flags, `on` and `off` apply to every service. Logs and PID
files live in `.exec/`. `./exec mcp on --figcraft` enables the project MCP
entry and, when the configured mode is window and no window is running,
launches FigCraft with the sorted top-level `.superdesign/*.figcraft` files
as tabs; `off` disables the entry without closing the window. Changes apply
on the next OpenCode connection. `./exec mcp check` reports the config, the
expanded command path (`ok`, `missing`, or `not executable`), the mode, the
window, and whether it is accepting agents.

Each app uses `@solidjs/vite-plugin` with `start: true` and `ssr: true`,
TypeScript 7, and file-system routing through `filesystem-routing`. The product
apps add Solid server functions, API routes, Zod validation at their
boundaries, signed cookie sessions, and Prisma access; `diagram` is a menu and
flowchart reader with Start SSR, a typed env (`VITE_APP_NAME`, plus the optional
server-only `DIAGRAM_DOCS_DIR`), one local-source server query, and no API
routes, database, or session yet. Netlify serves `dist/client` and runs one
streaming function around `dist/server/server.js`.

## Requirements

- Node.js 26 LTS (`nvm use` reads the `.nvmrc`)
- npm
- Docker for the local PostgreSQL service

## Setup

Per app:

```bash
cd social
npm install
cp .env.example .env
# generate SESSION_SECRET with: openssl rand -base64 32
npm run dev
```

Local PostgreSQL:

```bash
cd db
docker compose up -d
```

Shared schema and clients:

```bash
cd orm
npm install
npm run generate
npm run migrate
```

## Production services

Production splits relational data from binary objects.

- Relational data lives in Prisma Postgres. `DATABASE_URL` is the pooled
  runtime URL the apps read at boot. `DIRECT_URL` is the direct connection used
  by `prisma migrate deploy` through `cd orm && npm run migrate:deploy`. Local
  development and tests keep the Docker PostgreSQL service on `127.0.0.1:3001`;
  `LOCAL_ENV=1` never reads a hosted URL.
- Binary objects live in a private Supabase Storage bucket. The `Upload` row
  stores only metadata: `storageKey`, `name`, `mimeType`, `sizeBytes`, and
  `extension`. The upload API authorizes the read and redirects to a
  short-lived signed URL. Local development uses the filesystem driver under
  `message/.data/uploads`.
- Storage environment values are server-only: `STORAGE_DRIVER` (`local` or
  `supabase`), `UPLOAD_DIR` (local driver only), `SUPABASE_URL`,
  `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET`. The service role
  key bypasses row-level security and must never be a `VITE_` value or enter
  the client bundle.
- `@prisma/adapter-pg` connects through `pg`, so use a normal `postgres://`
  Prisma Postgres URL. A `prisma+postgres://` Accelerate URL needs a deliberate
  adapter change; do not hand one to `PrismaPg`.

The `diagram` app has no relational or object storage in this pass. Its
flowchart reader reads local `.mmd` sources from `docs/diagrams` through a
server query; when that local tree is absent, as in a deployment, the reader
shows Source unavailable.

## Verification

```bash
cd dvibd && npm run typecheck && npm run lint && npm test && npm run build
cd social && npm run typecheck && npm run lint && npm test && npm run build
cd message && npm run typecheck && npm run lint && npm test && npm run build
cd diagram && npm run typecheck && npm run lint && npm test && npm run build
```

`diagram` runs client and server Vitest projects; the server suite covers the
local source reader.

## Diagrams

Architecture and flow diagrams are local-only under `docs/diagrams/` and are
gitignored. The starter is
[apps-architecture.html](docs/diagrams/archify/apps-architecture.html) locally,
with source in `docs/diagrams/archify/src/apps-architecture.architecture.json`.

Serve the diagrams on `http://127.0.0.1:3004/`:

```bash
node scripts/serve-diagrams.mjs
```

The `diagrams` server on `3004` is separate from the `diagram` app on `3005`.

Regenerate and verify one diagram:

```bash
node scripts/build-diagrams.mjs apps-architecture
```

Verify every delivered diagram without regenerating:

```bash
node scripts/build-diagrams.mjs --check
```

A change that creates or materially changes a use must update its local
diagram files in the same change. They are not committed. See
`docs/diagrams/archify/README.md` and `AGENTS.md > Diagram lockstep`.

## Agents and skills

Project instructions live in `AGENTS.md` and each app's `AGENTS.md`. Active
OpenCode agents live in `.opencode/agents/`. The official Solid 2.0,
Netlify, Prisma, Docker, and Microsoft TypeScript skills, the locally adapted
`git-commit` skill, and the third-party Archify diagram skills, are installed
under `.agents/skills/`.
`skills-lock.json` records each source, commit, license, and hash. Restore the
upstream skills after a dependency change with:

```bash
node scripts/install-skills.mjs
```

## Design

`.superdesign/design-system.md` is the canonical design contract. The
current home and 404 pages are temporary scaffold smoke surfaces, recorded
in `.superdesign/scaffold.md`.

The FigCraft MCP is configured in `.opencode/opencode.json` for window mode
(`--when-closed launch`, no `--headless`). It reads the project; every FigCraft
write must stay inside `.superdesign/`. The automation roots confine the
headless fallback; an open window follows FigCraft's own project access, so the
write rule is project policy.

FigCraft uses the open window only after the person turns on "Let AI agents use
Craft apps" in ArtCraft Launcher and "Allow Agent Control" in FigCraft. Until
then it serves a headless session even without `--headless`. Once agent control
is on, the MCP starts a window when none is open. `./exec mcp on --figcraft`
opens the window itself with the top-level `.superdesign/*.figcraft` files as
tabs and leaves it running; `off` only disables the entry. `./exec mcp check`
reports the expanded command path, the configured mode, the window, and whether
it is accepting agents.
