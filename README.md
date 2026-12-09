# dvibd apps

Three fullstack apps built on Solid 2.0 Start mode:

| App | Role | Dev port | Directory |
| --- | --- | --- | --- |
| `dvibd` | Marketing and account surface | `3000` | `dvibd/` |
| `social` | Social feed | `3002` | `social/` |
| `message` | Messaging | `3003` | `message/` |

## Local services

| Service | Port | Start command |
| --- | --- | --- |
| `dvibd` | `3000` | `cd dvibd && npm run dev` |
| PostgreSQL | `3001` | `cd db && docker compose up -d` |
| `social` | `3002` | `cd social && npm run dev` |
| `message` | `3003` | `cd message && npm run dev` |
| Diagrams | `3004` | `node scripts/serve-diagrams.mjs` |

Control all services with `./exec`:

```bash
./exec on
./exec off
./exec check
./exec on --db --diagrams
./exec off --message
```

With no project flags, `on` and `off` apply to every service. Logs and PID
files live in `.exec/`.

Each app uses `@solidjs/vite-plugin` with `start: true` and `ssr: true`,
TypeScript 7, file-system routing through `filesystem-routing`, Solid server
functions, API routes, Zod validation, and signed cookie sessions. Netlify
serves `dist/client` and runs one streaming function around
`dist/server/server.js`.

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

## Verification

```bash
cd dvibd && npm run typecheck && npm run lint && npm test && npm run build
cd social && npm run typecheck && npm run lint && npm test && npm run build
cd message && npm run typecheck && npm run lint && npm test && npm run build
```

## Diagrams

Architecture and flow diagrams are local-only under `docs/diagrams/` and are
gitignored. The starter is
[apps-architecture.html](docs/diagrams/apps-architecture.html) locally, with
source in `docs/diagrams/src/apps-architecture.architecture.json`.

Serve the diagrams on `http://127.0.0.1:3004/`:

```bash
node scripts/serve-diagrams.mjs
```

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
`docs/diagrams/README.md` and `AGENTS.md > Diagram lockstep`.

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

The FigCraft MCP is configured as a local headless server in
`.opencode/opencode.json`. It reads the project and writes only inside
`.superdesign/`. It does not open a desktop window or use port `7980`.
