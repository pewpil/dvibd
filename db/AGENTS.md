# `db` Rules & Guidelines

Repository-wide standards and instructions live in the repository root `AGENTS.md`.

## Scope
This is a Docker Compose service running `postgres:18-alpine`. It is not a web application and has no Node dependency, no build step, and no front-end framework: no React, Next.js, SolidJS, or Tailwind. UI skills such as `web-design-guidelines` do not apply. Only the database service commands below and the Prisma skills are relevant.

## Database Service
- The local test PostgreSQL database is managed via Docker Compose in `db/docker-compose.yml`.
- Database version: `postgres:18-alpine`.
- Container name: `dvibd-db`.

## Configuration & Connection
- Network: host networking (`network_mode: host`), with PostgreSQL started as `postgres -p ${PORT:-3001} -c listen_addresses=127.0.0.1`. The database listens on host port 3001 and only on the host loopback. This deliberately avoids Docker bridge networking and its `veth` requirement, and the explicit `listen_addresses=127.0.0.1` keeps the database unreachable from other machines. Do not remove that setting or switch to an all-interfaces listen address.
- Default credentials are local-only development placeholders:
  - User: `${DB_USER:-dvibd}`
  - Password: `${DB_PASSWORD:-dvibd}`
  - Database: `${DB_NAME:-dvibd}`
- `POSTGRES_PASSWORD` defaults to `dvibd` because the existing `dvibd_pg_data` volume and every local app config already use it. It is acceptable only because the port is loopback-only; never reuse these values for a hosted database. Changing the password requires a coordinated volume reset and local app config change, so it is not done here.
- Initialization scripts in `db/init/` are mounted read-only to `/docker-entrypoint-initdb.d:ro`.

## Commands
- Start database:
  ```bash
  cd db && docker compose up -d
  ```
- Stop database:
  ```bash
  cd db && docker compose down
  ```
- Stop and remove data volumes:
  ```bash
  cd db && docker compose down -v
  ```
- Check health:
  ```bash
  cd db && docker compose ps
  ```
- Follow logs:
  ```bash
  cd db && docker compose logs -f
  ```