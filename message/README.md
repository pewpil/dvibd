# message

The `message` app: Solid 2.0 Start mode with streaming SSR, file-system
routing, server functions, API routes, and a request handler.

## Requirements

- Node.js 26 LTS
- npm

## Setup

```bash
npm install
cp .env.example .env
# generate a session secret: openssl rand -base64 32
npm run dev
```

The dev server listens on port `3003`.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite with streaming SSR on port `3003`. |
| `npm run build` | Build `dist/client` and `dist/server`. |
| `npm start` | Run the emitted Node server from `dist/server/node.js`. |
| `npm run serve` | Preview the production artifact through Vite. |
| `npm run typecheck` | Run `tsc --noEmit`. |
| `npm run lint` | Run oxlint with the Solid 2.0 rules. |
| `npm test` | Run the client and server Vitest projects. |

## Stack

- Solid `2.0`, `@solidjs/web`, `@solidjs/router`, and
  `@solidjs/vite-plugin` Start mode.
- Vite `8`, TypeScript `7`, Zod `4`, and Prisma `7` through `../orm`.
- Signed HttpOnly cookie sessions with `@remix-run/cookie`.
- Netlify deployment through a thin streaming function wrapper around the
  emitted `dist/server/server.js` handler. `preferStatic: true` lets the CDN
  serve `dist/client` first.

## Read first

- `../AGENTS.md` for project-wide rules.
- `AGENTS.md` for the Solid 2.0 primer and this app's context.
- `../.superdesign/design-system.md` before any UI work.
